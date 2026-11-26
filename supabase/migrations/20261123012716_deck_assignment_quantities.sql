-- Add per-card copy counts to deck assignments and expand each copy in duel snapshots.
begin;

alter table public.card_deck_assignments
  add column if not exists quantity integer not null default 1;

alter table public.card_deck_assignments
  drop constraint if exists card_deck_assignments_quantity_check;
alter table public.card_deck_assignments
  add constraint card_deck_assignments_quantity_check check (quantity between 1 and 99);

create or replace function public.duel_context(p_room_code text,p_token_hash text,p_operation_id uuid default null) returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.game_rooms%rowtype; p uuid;
begin
 select * into r from public.game_rooms where room_code=p_room_code;
 if not found then raise exception 'ROOM_NOT_FOUND'; end if;
 select id into p from public.room_players where room_id=r.id and player_token_hash=p_token_hash and presence_status<>'left';
 if not found then raise exception 'INVALID_PLAYER_TOKEN'; end if;
 return jsonb_build_object(
  'room_id',r.id,'mode',r.mode,'status',r.status,'host',r.host_player_id,'my_id',p,
  'players',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'wins',wins,'duel_losses',duel_losses,'presence_status',presence_status,'is_host',id=r.host_player_id) order by seat_order),'[]'::jsonb) from room_players where room_id=r.id and presence_status<>'left'),
  'roster',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'wins',wins,'duel_losses',duel_losses,'presence_status',presence_status,'is_host',id=r.host_player_id) order by seat_order),'[]'::jsonb) from room_players where room_id=r.id),
  'state',(select state from duel_sessions where room_id=r.id),
  'revision',coalesce((select revision from duel_sessions where room_id=r.id),0),
  'applied',exists(select 1 from duel_requests where room_id=r.id and operation_id=p_operation_id and player_id=p),
  'pool',(select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object(
    'duel_at',coalesce(d.attack,5),'duel_df',coalesce(d.defense,5),'duel_hp',coalesce(d.hp,5),
    'duel_ability',d.ability,'duel_ability2',d.ability2,'duel_ability3',d.ability3,'duel_ability4',d.ability4,
    'duel_description',coalesce(d.description,'')) order by c.id),'[]'::jsonb)
    from card_catalog c left join card_duel_settings d on d.card_id=c.id),
  'decks',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',d.id,'name',d.name,
      'cards',(select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object(
        'duel_at',coalesce(s.attack,5),'duel_df',coalesce(s.defense,5),'duel_hp',coalesce(s.hp,5),
        'duel_ability',s.ability,'duel_ability2',s.ability2,'duel_ability3',s.ability3,'duel_ability4',s.ability4,
        'duel_description',coalesce(s.description,'')) order by c.id,copy_no),'[]'::jsonb)
        from card_deck_assignments a join card_catalog c on c.id=a.card_id
        cross join lateral generate_series(1,a.quantity) as copies(copy_no)
        left join card_duel_settings s on s.card_id=c.id where a.deck_id=d.id)
    ) order by d.name),'[]'::jsonb)
    from card_decks d
    where exists(select 1 from card_deck_assignments a join card_catalog c on c.id=a.card_id where a.deck_id=d.id)),
  'selections',(select coalesce(jsonb_object_agg(player_id::text,deck_id),'{}'::jsonb)
    from player_duel_deck_selections where room_id=r.id and deck_id is not null)
 );
end $$;
revoke all on function public.duel_context(text,text,uuid) from public,anon,authenticated;
grant execute on function public.duel_context(text,text,uuid) to service_role;
notify pgrst,'reload schema';
commit;
