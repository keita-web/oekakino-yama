-- Player-selectable decks for Drawing Duel. Existing game modes and default draws are unchanged.
begin;

create table if not exists public.card_decks (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists card_decks_name_lower_uidx on public.card_decks (lower(name));

create table if not exists public.card_deck_assignments (
  card_id uuid not null references public.cards(id) on delete cascade,
  deck_id uuid not null references public.card_decks(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (card_id, deck_id)
);
create index if not exists card_deck_assignments_deck_idx on public.card_deck_assignments(deck_id);

alter table public.card_decks enable row level security;
alter table public.card_deck_assignments enable row level security;
drop policy if exists card_decks_public_read on public.card_decks;
create policy card_decks_public_read on public.card_decks for select to anon, authenticated using (true);
drop policy if exists card_deck_assignments_public_read on public.card_deck_assignments;
create policy card_deck_assignments_public_read on public.card_deck_assignments for select to anon, authenticated using (true);
grant select on public.card_decks, public.card_deck_assignments to anon, authenticated, service_role;
grant all on public.card_decks, public.card_deck_assignments to service_role;

-- Soft-deleting a card from the shared catalog also removes every deck assignment.
create or replace function public.remove_deleted_card_from_decks()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    delete from public.card_deck_assignments where card_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists cards_remove_deck_assignments_on_soft_delete on public.cards;
create trigger cards_remove_deck_assignments_on_soft_delete
after update of deleted_at on public.cards
for each row execute function public.remove_deleted_card_from_decks();

create table if not exists public.player_duel_deck_selections (
  room_id uuid not null references public.game_rooms(id) on delete cascade,
  player_id uuid not null references public.room_players(id) on delete cascade,
  deck_id uuid references public.card_decks(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (room_id, player_id)
);
alter table public.player_duel_deck_selections enable row level security;
revoke all on public.player_duel_deck_selections from anon, authenticated, public;
grant all on public.player_duel_deck_selections to service_role;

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
        'duel_description',coalesce(s.description,'')) order by c.id),'[]'::jsonb)
        from card_deck_assignments a join card_catalog c on c.id=a.card_id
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
