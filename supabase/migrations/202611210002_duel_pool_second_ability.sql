-- Recreate the context function so the duel pool exposes the second ability slot.
create or replace function public.duel_context(p_room_code text,p_token_hash text,p_operation_id uuid default null) returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.game_rooms%rowtype; p uuid;
begin
 select * into r from public.game_rooms where room_code=p_room_code;if not found then raise exception 'ROOM_NOT_FOUND';end if;
 select id into p from public.room_players where room_id=r.id and player_token_hash=p_token_hash and presence_status<>'left';if not found then raise exception 'INVALID_PLAYER_TOKEN';end if;
 return jsonb_build_object('room_id',r.id,'mode',r.mode,'status',r.status,'host',r.host_player_id,'my_id',p,
 'players',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'wins',wins,'presence_status',presence_status,'is_host',id=r.host_player_id) order by seat_order),'[]'::jsonb) from room_players where room_id=r.id and presence_status<>'left'),
 'roster',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'wins',wins,'presence_status',presence_status,'is_host',id=r.host_player_id) order by seat_order),'[]'::jsonb) from room_players where room_id=r.id),
 'state',(select state from duel_sessions where room_id=r.id),'revision',coalesce((select revision from duel_sessions where room_id=r.id),0),
 'applied',exists(select 1 from duel_requests where room_id=r.id and operation_id=p_operation_id and player_id=p),
 'pool',(select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('duel_at',coalesce(d.attack,5),'duel_df',coalesce(d.defense,5),'duel_hp',coalesce(d.hp,5),'duel_ability',d.ability,'duel_ability2',d.ability2,'duel_description',coalesce(d.description,'')) order by c.id),'[]'::jsonb) from card_catalog c left join card_duel_settings d on d.card_id=c.id));
end $$;
revoke all on function public.duel_context(text,text,uuid) from public,anon,authenticated;
grant execute on function public.duel_context(text,text,uuid) to service_role;
