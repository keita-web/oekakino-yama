begin;
-- A CPU participant belongs only to the duel state. CPU results do not affect room totals.
create or replace function public.duel_commit(p_room_code text,p_token_hash text,p_revision integer,p_operation_id uuid,p_state jsonb,p_transition text default 'action') returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.game_rooms%rowtype; p uuid; d public.duel_sessions%rowtype; v integer; w uuid; cpu uuid; participant_count integer;
begin
 select * into r from game_rooms where room_code=p_room_code for update;if not found then raise exception 'ROOM_NOT_FOUND';end if;
 select id into p from room_players where room_id=r.id and player_token_hash=p_token_hash and presence_status<>'left';if not found then raise exception 'INVALID_PLAYER_TOKEN';end if;
 if exists(select 1 from duel_requests where room_id=r.id and operation_id=p_operation_id) then
  if not exists(select 1 from duel_requests where room_id=r.id and operation_id=p_operation_id and player_id=p) then raise exception 'INVALID_OPERATION';end if;return jsonb_build_object('replayed',true);end if;
 select * into d from duel_sessions where room_id=r.id for update;
 if coalesce(d.revision,0)<>p_revision then raise exception 'STALE_REVISION';end if;
 if (p_transition='lobby' or (p_transition='start' and d.state is null)) and r.host_player_id<>p then raise exception 'HOST_ONLY';end if;
 cpu:=(p_state->>'cpu_id')::uuid;
 if p_transition='start' then
  select count(*) into participant_count from room_players where room_id=r.id and presence_status<>'left';
  if cpu is null and participant_count<>2 then raise exception 'DUEL_REQUIRES_TWO_PLAYERS';end if;
  if cpu is not null and participant_count<>1 then raise exception 'DUEL_CPU_REQUIRES_ONE_PLAYER';end if;
  if (d.state is not null and d.state->>'phase'<>'ended') or (d.state is null and r.status<>'lobby') then raise exception 'GAME_ALREADY_STARTED';end if;
  delete from game_sessions where room_id=r.id;
 elsif p_transition='lobby' then
  if d.state is null or d.state->>'phase'<>'ended' then raise exception 'ROUND_NOT_ENDED';end if;
  delete from duel_sessions where room_id=r.id;update game_rooms set mode=null,status='lobby',phase='lobby',revision=revision+1,updated_at=now() where id=r.id;
  insert into duel_requests values(r.id,p_operation_id,p,now());return jsonb_build_object('lobby',true);
 elsif p_transition<>'action' or d.state is null or d.state->>'phase'='ended' then raise exception 'DUEL_ENDED';end if;
 if jsonb_array_length(p_state->'players') is distinct from 2 then raise exception 'INVALID_STATE';end if;
 if p_transition='action' and p_state->>'cpu_id' is distinct from d.state->>'cpu_id' then raise exception 'INVALID_STATE';end if;
 if cpu is not null and (
  exists(select 1 from room_players where room_id=r.id and id=cpu)
  or not exists(select 1 from jsonb_array_elements(p_state->'players') participant where participant->>'id'=cpu::text)
  or not exists(select 1 from jsonb_array_elements(p_state->'players') participant where participant->>'id'=p::text)
 ) then raise exception 'INVALID_STATE';end if;
 if p_state->>'phase'='ended' and (d.state is null or d.state->>'phase'<>'ended') then
  -- A draw is a completed match with no winner: increment neither wins nor losses.
  if p_state->>'winner' is not null then
   w:=(p_state->>'winner')::uuid;
   if cpu is null then
    if not exists(select 1 from room_players where id=w and room_id=r.id) then raise exception 'INVALID_WINNER';end if;
    update room_players set wins=wins+1 where id=w and room_id=r.id;
    update room_players set duel_losses=duel_losses+1 where room_id=r.id and id<>w and id in (select (value->>'id')::uuid from jsonb_array_elements(p_state->'players'));
   elsif w<>p and w<>cpu then raise exception 'INVALID_WINNER';
   end if;
  elsif p_state->>'reason' is distinct from '双方のHPが10ターン連続で変動しなかったため引き分け' then
   raise exception 'INVALID_DRAW';
  end if;
 end if;
 v:=coalesce(d.revision,0)+1;
 insert into duel_sessions values(r.id,p_state,v,now()) on conflict(room_id) do update set state=excluded.state,revision=excluded.revision,updated_at=now();
 update game_rooms set mode='drawing_duel',status=case when p_state->>'phase'='ended' then 'finished' else 'playing' end,phase=case when p_state->>'phase'='ended' then 'round_end' else p_state->>'phase' end,revision=revision+1,updated_at=now(),end_reason=null where id=r.id;
 insert into duel_requests values(r.id,p_operation_id,p,now());return jsonb_build_object('revision',v);
end $$;
notify pgrst,'reload schema';
commit;
