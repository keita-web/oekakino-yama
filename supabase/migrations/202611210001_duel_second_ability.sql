begin;
alter table public.card_duel_settings add column if not exists ability2 text;
alter table public.card_duel_settings drop constraint if exists card_duel_settings_ability_check;
alter table public.card_duel_settings add constraint card_duel_settings_ability_check check(ability is null or ability in ('加護','根性','反撃','貫通','魅了','祝福','追撃','吸血','祝詞','手品','いたずら','渾身の一撃','速攻','護衛','逆流','帰宅','総大将','毒','解毒','スレイヤー','崩壊','起死回生','ワイドレンジ','爆弾','猪突猛進','被虐','抹消','蘇生','バリア','同族嫌悪','下剋上','敵討ち','模倣','最終兵器','結界','挑発','呪子','超再生','回避'));
alter table public.card_duel_settings drop constraint if exists card_duel_settings_ability2_check;
alter table public.card_duel_settings add constraint card_duel_settings_ability2_check check(ability2 is null or ability2 in ('加護','根性','反撃','貫通','魅了','祝福','追撃','吸血','祝詞','手品','いたずら','渾身の一撃','速攻','護衛','逆流','帰宅','総大将','毒','解毒','スレイヤー','崩壊','起死回生','ワイドレンジ','爆弾','猪突猛進','被虐','抹消','蘇生','バリア','同族嫌悪','下剋上','敵討ち','模倣','最終兵器','結界','挑発','呪子','超再生','回避'));
commit;
