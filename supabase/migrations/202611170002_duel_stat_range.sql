-- Lower the duel base-stat minimum without changing existing values or defaults.
begin;
alter table public.card_duel_settings
 drop constraint if exists card_duel_settings_attack_check,
 drop constraint if exists card_duel_settings_defense_check,
 drop constraint if exists card_duel_settings_hp_check;
alter table public.card_duel_settings
 add constraint card_duel_settings_attack_check check(attack between 1 and 20),
 add constraint card_duel_settings_defense_check check(defense between 1 and 20),
 add constraint card_duel_settings_hp_check check(hp between 1 and 20);
notify pgrst,'reload schema';
commit;
