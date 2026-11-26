begin;
-- Keep participants in the room when a duel is surrendered. Existing values stay intact.
alter table public.room_players add column if not exists duel_losses integer not null default 0 check(duel_losses>=0);
create or replace function public.duel_context(p_room_code text,p_token_hash text,p_operation_id uuid default null) returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.game_rooms%rowtype; p uuid; result jsonb;
begin
 select * into r from public.game_rooms where room_code=p_room_code;if not found then raise exception 'ROOM_NOT_FOUND';end if;
 select id into p from public.room_players where room_id=r.id and player_token_hash=p_token_hash and presence_status<>'left';if not found then raise exception 'INVALID_PLAYER_TOKEN';end if;
 return jsonb_build_object('room_id',r.id,'mode',r.mode,'status',r.status,'host',r.host_player_id,'my_id',p,
 'players',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'wins',wins,'duel_losses',duel_losses,'presence_status',presence_status,'is_host',id=r.host_player_id) order by seat_order),'[]'::jsonb) from room_players where room_id=r.id and presence_status<>'left'),
 'roster',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'wins',wins,'duel_losses',duel_losses,'presence_status',presence_status,'is_host',id=r.host_player_id) order by seat_order),'[]'::jsonb) from room_players where room_id=r.id),
 'state',(select state from duel_sessions where room_id=r.id),'revision',coalesce((select revision from duel_sessions where room_id=r.id),0),
 'applied',exists(select 1 from duel_requests where room_id=r.id and operation_id=p_operation_id and player_id=p),
 'pool',(select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('duel_at',coalesce(d.attack,5),'duel_df',coalesce(d.defense,5),'duel_hp',coalesce(d.hp,5),'duel_ability',d.ability,'duel_description',coalesce(d.description,'')) order by c.id),'[]'::jsonb) from card_catalog c left join card_duel_settings d on d.card_id=c.id));
end $$;
create or replace function public.duel_commit(p_room_code text,p_token_hash text,p_revision integer,p_operation_id uuid,p_state jsonb,p_transition text default 'action') returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.game_rooms%rowtype; p uuid; d public.duel_sessions%rowtype; v integer; w uuid;
begin
 select * into r from game_rooms where room_code=p_room_code for update;if not found then raise exception 'ROOM_NOT_FOUND';end if;
 select id into p from room_players where room_id=r.id and player_token_hash=p_token_hash and presence_status<>'left';if not found then raise exception 'INVALID_PLAYER_TOKEN';end if;
 if exists(select 1 from duel_requests where room_id=r.id and operation_id=p_operation_id) then
  if not exists(select 1 from duel_requests where room_id=r.id and operation_id=p_operation_id and player_id=p) then raise exception 'INVALID_OPERATION';end if;return jsonb_build_object('replayed',true);end if;
 select * into d from duel_sessions where room_id=r.id for update;
 if coalesce(d.revision,0)<>p_revision then raise exception 'STALE_REVISION';end if;
 if (p_transition='lobby' or (p_transition='start' and d.state is null)) and r.host_player_id<>p then raise exception 'HOST_ONLY';end if;
 if p_transition='start' then
  if (select count(*) from room_players where room_id=r.id and presence_status<>'left')<>2 then raise exception 'DUEL_REQUIRES_TWO_PLAYERS';end if;
  if (d.state is not null and d.state->>'phase'<>'ended') or (d.state is null and r.status<>'lobby') then raise exception 'GAME_ALREADY_STARTED';end if;
  delete from game_sessions where room_id=r.id;
 elsif p_transition='lobby' then
  if d.state is null or d.state->>'phase'<>'ended' then raise exception 'ROUND_NOT_ENDED';end if;
  delete from duel_sessions where room_id=r.id;update game_rooms set mode=null,status='lobby',phase='lobby',revision=revision+1,updated_at=now() where id=r.id;
  insert into duel_requests values(r.id,p_operation_id,p,now());return jsonb_build_object('lobby',true);
 elsif p_transition<>'action' or d.state is null or d.state->>'phase'='ended' then raise exception 'DUEL_ENDED';end if;
 if jsonb_array_length(p_state->'players')<>2 then raise exception 'INVALID_STATE';end if;
 if p_state->>'phase'='ended' and (d.state is null or d.state->>'phase'<>'ended') then
  w:=(p_state->>'winner')::uuid;if not exists(select 1 from room_players where id=w and room_id=r.id) then raise exception 'INVALID_WINNER';end if;
  update room_players set wins=wins+1 where id=w and room_id=r.id;
  update room_players set duel_losses=duel_losses+1 where room_id=r.id and id<>w and id in (select (value->>'id')::uuid from jsonb_array_elements(p_state->'players')); 
 end if;
 v:=coalesce(d.revision,0)+1;
 insert into duel_sessions values(r.id,p_state,v,now()) on conflict(room_id) do update set state=excluded.state,revision=excluded.revision,updated_at=now();
 update game_rooms set mode='drawing_duel',status=case when p_state->>'phase'='ended' then 'finished' else 'playing' end,phase=case when p_state->>'phase'='ended' then 'round_end' else p_state->>'phase' end,revision=revision+1,updated_at=now(),end_reason=null where id=r.id;
 insert into duel_requests values(r.id,p_operation_id,p,now());return jsonb_build_object('revision',v);
end $$;
CREATE OR REPLACE FUNCTION public.leave_game_room(p_room_code text, p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_room_id uuid;
    v_player_id uuid;
    v_host_id uuid;
    v_new_host_id uuid;
    v_remaining_count integer;
    v_deleted boolean := false;
begin
    -- 部屋をロックして、同時操作による競合を防ぐ
    select id, host_player_id
    into v_room_id, v_host_id
    from public.game_rooms
    where room_code = p_room_code
    for update;

    if v_room_id is null then
        raise exception 'ROOM_NOT_FOUND';
    end if;

    -- 退出するプレイヤーを特定
    select id
    into v_player_id
    from public.room_players
    where room_id = v_room_id
      and player_token_hash = p_token_hash
      and presence_status <> 'left'
    for update;

    if v_player_id is null then
        raise exception 'INVALID_PLAYER_TOKEN';
    end if;

    if exists(select 1 from public.game_rooms r join public.duel_sessions d on d.room_id=r.id where r.id=v_room_id and r.mode='drawing_duel' and d.state->>'phase'<>'ended') then
        raise exception 'DUEL_SURRENDER_FIRST';
    end if;

    -- プレイヤーを即時退出扱いにする
    update public.room_players
    set presence_status = 'left',
        left_at = now()
    where id = v_player_id;

    -- ホストが退出した場合、現在いるプレイヤーから新ホストを選ぶ
    if v_host_id = v_player_id then
        select id
        into v_new_host_id
        from public.room_players
        where room_id = v_room_id
          and presence_status = 'active'
        order by random()
        limit 1;

        update public.game_rooms
        set host_player_id = v_new_host_id
        where id = v_room_id;
    end if;

    -- 退出していないプレイヤーが残っているか確認
    -- absent のプレイヤーは復帰できるように残す
    select count(*)
    into v_remaining_count
    from public.room_players
    where room_id = v_room_id
      and presence_status in ('active', 'absent');

    -- 全員が退出済みなら部屋を削除
    if v_remaining_count = 0 then
        delete from public.game_rooms
        where id = v_room_id;

        v_deleted := true;
    end if;

    return jsonb_build_object(
        'success', true,
        'player_id', v_player_id,
        'was_host', v_host_id = v_player_id,
        'new_host_id', v_new_host_id,
        'room_deleted', v_deleted,
        'remaining_players', v_remaining_count
    );
end;
$function$
;

notify pgrst,'reload schema';
commit;
