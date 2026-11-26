begin;
update public.card_duel_settings set ability=null where ability='挑発';
alter table public.card_duel_settings drop constraint if exists card_duel_settings_ability_check;
alter table public.card_duel_settings add constraint card_duel_settings_ability_check check(ability is null or ability in ('加護','根性','反撃','貫通','魅了','祝福','追撃','吸血','祝詞','手品','いたずら','渾身の一撃','速攻','護衛','逆流','帰宅','総大将','毒','解毒','スレイヤー','崩壊','起死回生','ワイドレンジ','爆弾','猪突猛進','被虐','抹消','蘇生','バリア','同族嫌悪'));
create or replace view public.card_catalog with (security_invoker=true) as
select c.id,coalesce(c.display_name,'名前未設定') as name,c.storage_path,c.created_at,c.group_id,c.attribute_id,c.genre_id,
g.name group_name,g.points group_points,g.sort_order group_order,g.color group_color,
a.name attribute_name,a.color attribute_color,j.name genre_name,j.color genre_color,c.display_name,d.ability duel_ability
from public.cards c join public.card_groups g on g.id=coalesce(c.group_id,'unclassified')
left join public.card_attributes a on a.id=c.attribute_id left join public.card_genres j on j.id=c.genre_id
left join public.card_duel_settings d on d.card_id=c.id where c.deleted_at is null;
grant select on public.card_catalog to anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
