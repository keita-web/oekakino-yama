-- Keep original upload names as metadata; expose only user-assigned display names.
begin;
alter table public.cards add column if not exists display_name text;
alter table public.cards add constraint cards_display_name_length check(display_name is null or length(trim(display_name)) between 1 and 40);
create or replace view public.card_catalog with (security_invoker=true) as
 select c.id,coalesce(c.display_name,'名前未設定') as name,c.storage_path,c.created_at,c.group_id,c.attribute_id,c.genre_id,
 g.name group_name,g.points group_points,g.sort_order group_order,g.color group_color,
 a.name attribute_name,a.color attribute_color,j.name genre_name,j.color genre_color,c.display_name
 from public.cards c join public.card_groups g on g.id=coalesce(c.group_id,'unclassified')
 left join public.card_attributes a on a.id=c.attribute_id left join public.card_genres j on j.id=c.genre_id;
grant select on public.card_catalog to anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
