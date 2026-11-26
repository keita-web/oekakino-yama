-- お絵描きの山: 固有能力4枠化 / アイドルマスター / 4枠プール公開
-- 既存の ability / ability2 はそのまま保持し、ability3 / ability4 を追加する。
begin;

alter table public.card_duel_settings
  add column if not exists ability3 text,
  add column if not exists ability4 text;

-- ability / ability2 の既存制約も含め、4枠すべてで同じ許可リストを使用する。
alter table public.card_duel_settings drop constraint if exists card_duel_settings_ability_check;
alter table public.card_duel_settings drop constraint if exists card_duel_settings_ability2_check;
alter table public.card_duel_settings drop constraint if exists card_duel_settings_ability3_check;
alter table public.card_duel_settings drop constraint if exists card_duel_settings_ability4_check;

alter table public.card_duel_settings add constraint card_duel_settings_ability_check check (
 ability is null or ability in (
 '加護','根性','反撃','貫通','魅了','祝福','追撃','吸血','祝詞','手品','いたずら','渾身の一撃','速攻','護衛','逆流','帰宅','総大将','毒','解毒','スレイヤー','崩壊','起死回生','ワイドレンジ','爆弾','猪突猛進','被虐','抹消','蘇生','バリア','同族嫌悪','下剋上','敵討ち','模倣','最終兵器','結界','挑発','呪子','超再生','回避','アイドルマスター'
  )
);
alter table public.card_duel_settings add constraint card_duel_settings_ability2_check check (
 ability2 is null or ability2 in (
 '加護','根性','反撃','貫通','魅了','祝福','追撃','吸血','祝詞','手品','いたずら','渾身の一撃','速攻','護衛','逆流','帰宅','総大将','毒','解毒','スレイヤー','崩壊','起死回生','ワイドレンジ','爆弾','猪突猛進','被虐','抹消','蘇生','バリア','同族嫌悪','下剋上','敵討ち','模倣','最終兵器','結界','挑発','呪子','超再生','回避','アイドルマスター'
  )
);
alter table public.card_duel_settings add constraint card_duel_settings_ability3_check check (
 ability3 is null or ability3 in (
 '加護','根性','反撃','貫通','魅了','祝福','追撃','吸血','祝詞','手品','いたずら','渾身の一撃','速攻','護衛','逆流','帰宅','総大将','毒','解毒','スレイヤー','崩壊','起死回生','ワイドレンジ','爆弾','猪突猛進','被虐','抹消','蘇生','バリア','同族嫌悪','下剋上','敵討ち','模倣','最終兵器','結界','挑発','呪子','超再生','回避','アイドルマスター'
  )
);
alter table public.card_duel_settings add constraint card_duel_settings_ability4_check check (
 ability4 is null or ability4 in (
 '加護','根性','反撃','貫通','魅了','祝福','追撃','吸血','祝詞','手品','いたずら','渾身の一撃','速攻','護衛','逆流','帰宅','総大将','毒','解毒','スレイヤー','崩壊','起死回生','ワイドレンジ','爆弾','猪突猛進','被虐','抹消','蘇生','バリア','同族嫌悪','下剋上','敵討ち','模倣','最終兵器','結界','挑発','呪子','超再生','回避','アイドルマスター'
  )
);

-- 最新カードの能力枠をすべて duel pool に含める。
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
    from card_catalog c left join card_duel_settings d on d.card_id=c.id)
 );
end $$;
revoke all on function public.duel_context(text,text,uuid) from public,anon,authenticated;
grant execute on function public.duel_context(text,text,uuid) to service_role;
notify pgrst,'reload schema';
commit;
