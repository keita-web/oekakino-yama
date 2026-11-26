begin;
create table if not exists public.card_races (
 id uuid primary key default gen_random_uuid(),
 name text not null unique check(length(trim(name)) between 1 and 40),
 color text not null default '#757575' check(color ~ '^#[0-9a-fA-F]{6}$'),
 sort_order integer not null default 0
);
create table if not exists public.card_race_assignments (
 card_id uuid not null references public.cards(id) on delete cascade,
 race_id uuid not null references public.card_races(id) on delete cascade,
 primary key(card_id,race_id)
);
alter table public.cards drop constraint if exists cards_attribute_id_fkey;
alter table public.cards add constraint cards_attribute_id_fkey foreign key(attribute_id) references public.card_attributes(id) on delete set null;
alter table public.cards drop constraint if exists cards_genre_id_fkey;
alter table public.cards add constraint cards_genre_id_fkey foreign key(genre_id) references public.card_genres(id) on delete set null;
alter table public.card_races enable row level security;
alter table public.card_race_assignments enable row level security;
drop policy if exists catalog_read on public.card_races;
create policy catalog_read on public.card_races for select to anon,authenticated using(true);
drop policy if exists catalog_read on public.card_race_assignments;
create policy catalog_read on public.card_race_assignments for select to anon,authenticated using(true);
grant select on public.card_races,public.card_race_assignments to anon,authenticated,service_role;
grant all on public.card_races,public.card_race_assignments to service_role;
create or replace view public.card_catalog with (security_invoker=true) as
select c.id,coalesce(c.display_name,'名前未設定') as name,c.storage_path,c.created_at,c.group_id,c.attribute_id,c.genre_id,
g.name group_name,g.points group_points,g.sort_order group_order,g.color group_color,
a.name attribute_name,a.color attribute_color,j.name genre_name,j.color genre_color,c.display_name,
d.ability duel_ability,d.ability2 duel_ability2,
coalesce((select array_agg(x.race_id order by r.sort_order,r.name) from public.card_race_assignments x join public.card_races r on r.id=x.race_id where x.card_id=c.id),'{}'::uuid[]) race_ids,
coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'sort_order',r.sort_order) order by r.sort_order,r.name) from public.card_race_assignments x join public.card_races r on r.id=x.race_id where x.card_id=c.id),'[]'::jsonb) race_names
from public.cards c join public.card_groups g on g.id=coalesce(c.group_id,'unclassified')
left join public.card_attributes a on a.id=c.attribute_id left join public.card_genres j on j.id=c.genre_id
left join public.card_duel_settings d on d.card_id=c.id where c.deleted_at is null;
grant select on public.card_catalog to anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
