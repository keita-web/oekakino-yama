begin;
alter table public.card_duel_settings drop constraint if exists card_duel_settings_ability_check;
alter table public.card_duel_settings add constraint card_duel_settings_ability_check check(ability is null or ability in ('加護','根性','反撃','貫通','魅了','祝福','追撃','吸血','祝詞','手品','いたずら','渾身の一撃','速攻','護衛','逆流','帰宅','総大将','毒','解毒','挑発','スレイヤー','崩壊','起死回生','ワイドレンジ'));
notify pgrst,'reload schema';
commit;
