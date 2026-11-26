-- 2026-11-12: apply once after all migrations through 202611110001.
-- Existing room tables/RPCs remain unchanged. Run between games.
begin;
alter table public.game_sessions drop constraint if exists game_sessions_mode_check;
alter table public.game_sessions add constraint game_sessions_mode_check check(mode in ('solo_poker','hand_poker','table_poker','codenames'));
-- Some existing installations constrain the room mode as well.
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid='public.game_rooms'::regclass and contype='c' and pg_get_constraintdef(oid) ~ '\mmode\M' loop
    execute format('alter table public.game_rooms drop constraint %I',c.conname);
  end loop;
end $$;
alter table public.game_rooms add constraint game_rooms_mode_check check(mode is null or mode in ('solo_poker','hand_poker','table_poker','codenames'));

create table if not exists public.card_groups (
 id text primary key, name text not null, points integer not null, sort_order integer not null unique,
 color text not null check(color ~ '^#[0-9a-fA-F]{6}$')
);
insert into public.card_groups values
 ('s_plus','S+',10,1,'#8d0000'),('s','S',9,2,'#ff0001'),('s_minus','S-',8,3,'#ff5758'),
 ('a_plus','A+',7,4,'#fe7900'),('a','A',6,5,'#ff9313'),('a_minus','A-',5,6,'#ffbe53'),
 ('b_plus','B+',4,7,'#f5ff2d'),('b','B',3,8,'#6eff28'),('b_minus','B-',2,9,'#06a900'),
 ('unclassified','未分類',1,10,'#757575') on conflict(id) do nothing;
create table if not exists public.card_attributes (
 id uuid primary key default gen_random_uuid(), name text not null unique check(length(trim(name)) between 1 and 40),
 color text not null check(color ~ '^#[0-9a-fA-F]{6}$')
);
create table if not exists public.card_genres (
 id uuid primary key default gen_random_uuid(), name text not null unique check(length(trim(name)) between 1 and 40),
 color text not null check(color ~ '^#[0-9a-fA-F]{6}$')
);
alter table public.cards add column if not exists group_id text references public.card_groups(id);
alter table public.cards add column if not exists attribute_id uuid references public.card_attributes(id);
alter table public.cards add column if not exists genre_id uuid references public.card_genres(id);
alter table public.card_groups enable row level security;
alter table public.card_attributes enable row level security;
alter table public.card_genres enable row level security;
drop policy if exists catalog_read on public.card_groups;
create policy catalog_read on public.card_groups for select to anon,authenticated using(true);
drop policy if exists catalog_read on public.card_attributes;
create policy catalog_read on public.card_attributes for select to anon,authenticated using(true);
drop policy if exists catalog_read on public.card_genres;
create policy catalog_read on public.card_genres for select to anon,authenticated using(true);
grant select on public.card_groups,public.card_attributes,public.card_genres,public.cards to anon,authenticated;
grant all on public.card_groups,public.card_attributes,public.card_genres,public.cards to service_role;
create or replace view public.card_catalog with (security_invoker=true) as
 select c.id,c.name,c.storage_path,c.created_at,c.group_id,c.attribute_id,c.genre_id,
 g.name group_name,g.points group_points,g.sort_order group_order,g.color group_color,
 a.name attribute_name,a.color attribute_color,j.name genre_name,j.color genre_color
 from public.cards c join public.card_groups g on g.id=coalesce(c.group_id,'unclassified')
 left join public.card_attributes a on a.id=c.attribute_id left join public.card_genres j on j.id=c.genre_id;
grant select on public.card_catalog to anon,authenticated,service_role;

create or replace function public.poker_score(p_cards jsonb) returns jsonb
language plpgsql immutable set search_path=public as $$
declare n integer; g integer; r numeric:=1; a numeric:=1; m numeric; ranks integer[]; counts jsonb;
begin
 n:=jsonb_array_length(p_cards);
 if n<1 or n>5 then raise exception 'SELECT_ONE_TO_FIVE_CARDS'; end if;
 select sum(coalesce((value->>'group_points')::integer,1)),array_agg(distinct coalesce((value->>'group_order')::integer,10) order by coalesce((value->>'group_order')::integer,10)) into g,ranks from jsonb_array_elements(p_cards);
 m:=case n when 1 then 1 when 2 then 1.5 when 3 then 2 when 4 then 3 else 5 end;
 if n=5 and cardinality(ranks)=5 then
  r:=case when ranks=array[1,2,3,4,5] then 10 when ranks[5]-ranks[1]=4 then 3 else 1.5 end;
 end if;
 select coalesce(jsonb_object_agg(attr,cnt),'{}'::jsonb) into counts from (
  select value->>'attribute_id' attr,count(*) cnt from jsonb_array_elements(p_cards)
  where nullif(value->>'attribute_id','') is not null group by value->>'attribute_id'
 ) x;
 for n in select value::integer from jsonb_each_text(counts) loop a:=a*n; end loop;
 return jsonb_build_object('group_total',g,'card_multiplier',m,'group_multiplier',r,'attribute_multiplier',a,'attribute_counts',counts,'total',floor(g*m*r*a));
end $$;
revoke all on function public.poker_score(jsonb) from public,anon,authenticated;
grant execute on function public.poker_score(jsonb) to service_role;

create or replace function public.next_round_availability(p_room uuid,p_mode text,p_state jsonb) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare n integer; needed integer:=0; available integer; used jsonb; player record; hand jsonb; kept integer;
begin
 select count(*) into n from public.room_players where room_id=p_room and (case when p_mode='codenames' then presence_status='active' else presence_status<>'left' end);
 if (p_mode='solo_poker' and n<>1) or (p_mode='hand_poker' and n<2) or (p_mode='table_poker' and n<3) or (p_mode='codenames' and n<4) then
  return jsonb_build_object('can_continue',false,'reason','NOT_ENOUGH_PLAYERS');
 end if;
 select coalesce(jsonb_agg(distinct c.value),'[]'::jsonb) into used from jsonb_each(coalesce(p_state->'role_submissions','{}'::jsonb)) s cross join lateral jsonb_array_elements(s.value->'cards') c(value);
 available:=jsonb_array_length(coalesce(p_state->'deck','[]'::jsonb));
 if p_mode in ('solo_poker','hand_poker') then
  for player in select id from public.room_players where room_id=p_room and presence_status<>'left' loop
   hand:=coalesce(p_state->'hands'->player.id::text,'[]'::jsonb);
   select count(*) into kept from jsonb_array_elements(hand) c where not exists(select 1 from jsonb_array_elements(used) u where u->>'id'=c->>'id');
   needed:=needed+5-kept;
  end loop;
 elsif p_mode='table_poker' then
  needed:=n*2+5;
  select count(*) into available from (
   select value from jsonb_array_elements(coalesce(p_state->'deck','[]'::jsonb))
   union all select h.value from jsonb_each(coalesce(p_state->'hands','{}'::jsonb)) p cross join lateral jsonb_array_elements(p.value) h
   union all select value from jsonb_array_elements(coalesce(p_state->'community','[]'::jsonb))
  ) c where not exists(select 1 from jsonb_array_elements(used) u where u->>'id'=c.value->>'id');
 else needed:=25;
 end if;
 return jsonb_build_object('can_continue',available>=needed,'reason',case when available<needed then 'NOT_ENOUGH_CARDS' else null end);
end $$;
revoke all on function public.next_round_availability(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.next_round_availability(uuid,text,jsonb) to service_role;

-- Deal private poker cards to temporarily absent players as well.
-- Active players still determine the minimum player requirement. Codenames
-- continues to assign teams only to active players.
create or replace function public.start_game(
  p_room_code text,
  p_token_hash text,
  p_mode text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  v_player public.room_players%rowtype;
  v_players uuid[];
  v_player_id uuid;
  v_cards jsonb;
  v_hands jsonb := '{}'::jsonb;
  v_roles jsonb := '{}'::jsonb;
  v_map jsonb := '[]'::jsonb;
  v_colors text[];
  v_color text;
  v_community jsonb := '[]'::jsonb;
  v_board jsonb := '[]'::jsonb;
  v_state jsonb;
  v_count integer;
  v_active_count integer;
  v_needed integer;
  v_index integer;
  v_team text;
  v_role text;
  v_phase text;
  v_first_team text;
begin
  if p_mode not in ('solo_poker', 'hand_poker', 'table_poker', 'codenames') then
    raise exception 'INVALID_GAME_MODE';
  end if;

  select * into v_room
  from public.game_rooms
  where room_code = p_room_code
  for update;

  if not found then raise exception 'ROOM_NOT_FOUND'; end if;

  select * into v_player
  from public.room_players
  where room_id = v_room.id
    and player_token_hash = p_token_hash
    and presence_status <> 'left';

  if not found then raise exception 'INVALID_PLAYER_TOKEN'; end if;
  if v_room.host_player_id <> v_player.id then raise exception 'HOST_ONLY'; end if;
  if v_room.status <> 'lobby' then raise exception 'GAME_ALREADY_STARTED'; end if;

  -- Minimum-player checks use active players. Poker hands, however, are
  -- dealt to every player who has not left, including temporarily absent players.
  select count(*) into v_active_count
  from public.room_players
  where room_id = v_room.id and presence_status = 'active';

  if p_mode='solo_poker' and (select count(*) from public.room_players where room_id=v_room.id and presence_status<>'left')<>1 then raise exception 'SOLO_REQUIRES_ONE_PLAYER'; end if;
  if p_mode = 'hand_poker' and v_active_count < 2 then raise exception 'NOT_ENOUGH_PLAYERS'; end if;
  if p_mode = 'table_poker' and v_active_count < 3 then raise exception 'NOT_ENOUGH_PLAYERS'; end if;
  if p_mode = 'codenames' and v_active_count < 4 then raise exception 'NOT_ENOUGH_PLAYERS'; end if;

  if p_mode in ('solo_poker', 'hand_poker', 'table_poker') then
    select array_agg(id order by random()), count(*)
      into v_players, v_count
      from public.room_players
     where room_id = v_room.id and presence_status <> 'left';
  else
    select array_agg(id order by random()), count(*)
      into v_players, v_count
      from public.room_players
     where room_id = v_room.id and presence_status = 'active';
  end if;

  v_needed := case
    when p_mode in ('solo_poker','hand_poker') then v_count * 5
    when p_mode = 'table_poker' then v_count * 2 + 5
    else 25
  end;

  select jsonb_agg(to_jsonb(c) - 'created_at' order by random())
  into v_cards
  from public.card_catalog c;

  if coalesce(jsonb_array_length(v_cards), 0) < v_needed then
    raise exception 'NOT_ENOUGH_CARDS';
  end if;

  if p_mode in ('solo_poker','hand_poker') then
    v_index := 0;
    foreach v_player_id in array v_players loop
      v_hands := jsonb_set(
        v_hands,
        array[v_player_id::text],
        (select jsonb_agg(v_cards->(v_index + n)) from generate_series(0, 4) n),
        true
      );
      v_index := v_index + 5;
    end loop;
    v_state := jsonb_build_object(
      'hands', v_hands,
      'deck', (select coalesce(jsonb_agg(value), '[]'::jsonb)
               from jsonb_array_elements(v_cards) with ordinality e(value, ord)
               where ord > v_index),
      'discard', '[]'::jsonb,
      'exchange_status', '{}'::jsonb,
      'role_submissions', '{}'::jsonb
    );
    v_phase := 'exchange';

  elsif p_mode = 'table_poker' then
    v_index := 0;
    foreach v_player_id in array v_players loop
      v_hands := jsonb_set(
        v_hands,
        array[v_player_id::text],
        (select jsonb_agg(v_cards->(v_index + n)) from generate_series(0, 1) n),
        true
      );
      v_index := v_index + 2;
    end loop;
    select coalesce(jsonb_agg(v_cards->(v_index + n)), '[]'::jsonb)
    into v_community
    from generate_series(0, 4) n;
    v_index := v_index + 5;
    v_state := jsonb_build_object(
      'hands', v_hands,
      'community', v_community,
      'deck', (select coalesce(jsonb_agg(value), '[]'::jsonb)
               from jsonb_array_elements(v_cards) with ordinality e(value, ord)
               where ord > v_index),
      'discard', '[]'::jsonb,
      'exchange_status', '{}'::jsonb,
      'role_submissions', '{}'::jsonb
    );
    v_phase := 'exchange';

  else
    v_first_team := case when random() < 0.5 then 'red' else 'blue' end;
    v_colors := array_fill('red'::text,array[9]) || array_fill('blue'::text,array[8]);
    v_colors := v_colors
      || array_fill('black'::text, array[1])
      || array_fill('yellow'::text, array[7]);

    select array_agg(color order by random()) into v_colors
    from unnest(v_colors) as u(color);

    for v_index in 1..25 loop
      v_board := v_board || jsonb_build_array(v_cards->(v_index - 1));
      v_map := v_map || jsonb_build_array(v_colors[v_index]);
    end loop;

    for v_index in 1..array_length(v_players, 1) loop
      v_player_id := v_players[v_index];
      v_team := case when v_index % 2 = 1 then 'red' else 'blue' end;
      v_role := case when v_index <= 2 then 'spy_master' else 'operative' end;
      v_roles := jsonb_set(
        v_roles,
        array[v_player_id::text],
        jsonb_build_object('team', v_team, 'role', v_role),
        true
      );
    end loop;

    v_state := jsonb_build_object(
      'board', v_board,
      'map', v_map,
      'roles', v_roles,
      'revealed', '{}'::jsonb,
      'deck', (select coalesce(jsonb_agg(value), '[]'::jsonb)
               from jsonb_array_elements(v_cards) with ordinality e(value, ord)
               where ord > 25),
      'turn_team', v_first_team,
      'first_team', v_first_team,
      'clue', null,
      'clue_number', null,
      'bonus_available', false
    );
    v_phase := 'clue';
  end if;

  insert into public.game_sessions(room_id, mode, phase, state, revision)
  values (v_room.id, p_mode, v_phase, v_state, 1)
  on conflict (room_id) do update
    set mode = excluded.mode,
        phase = excluded.phase,
        state = excluded.state,
        revision = public.game_sessions.revision + 1,
        updated_at = now();

  update public.game_rooms
  set mode = p_mode, status = 'playing', phase = v_phase,
      revision = revision + 1, end_reason = null, updated_at = now()
  where id = v_room.id;

  return jsonb_build_object(
    'success', true,
    'mode', p_mode,
    'phase', v_phase,
    'player_count', v_count,
    'card_count', v_needed
  );
end;
$$;

create or replace function public.continue_game_round(
  p_room_code text,
  p_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  v_host public.room_players%rowtype;
  v_session public.game_sessions%rowtype;
  v_state jsonb;
  v_players uuid[];
  v_player_id uuid;
  v_count integer;
  v_deck jsonb;
  v_pool jsonb;
  v_hand jsonb;
  v_new_hand jsonb;
  v_community jsonb := '[]'::jsonb;
  v_hands jsonb := '{}'::jsonb;
  v_discard jsonb;
  v_submissions jsonb;
  v_used jsonb := '[]'::jsonb;
  v_card jsonb;
  v_color text;
  v_colors text[];
  v_board jsonb := '[]'::jsonb;
  v_map jsonb := '[]'::jsonb;
  v_roles jsonb := '{}'::jsonb;
  v_first_team text;
  v_team text;
  v_role text;
  v_needed integer;
  v_index integer;
  v_i integer;
begin
  select * into v_room from public.game_rooms where room_code = p_room_code for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  select * into v_host from public.room_players
   where room_id = v_room.id and player_token_hash = p_token_hash and presence_status <> 'left';
  if not found then raise exception 'INVALID_PLAYER_TOKEN'; end if;
  if v_host.id <> v_room.host_player_id then raise exception 'HOST_ONLY'; end if;
  select * into v_session from public.game_sessions where room_id = v_room.id for update;
  if not found then raise exception 'GAME_NOT_STARTED'; end if;
  if v_session.phase <> 'round_end' then raise exception 'ROUND_NOT_ENDED'; end if;

  select array_agg(id order by random()), count(*) into v_players, v_count
    from public.room_players where room_id = v_room.id and presence_status <> 'left';
  v_state := v_session.state;
  v_deck := coalesce(v_state->'deck', '[]'::jsonb);
  v_discard := coalesce(v_state->'discard', '[]'::jsonb);
  v_submissions := coalesce(v_state->'role_submissions', '{}'::jsonb);

  if v_session.mode='solo_poker' and v_count<>1 then raise exception 'SOLO_REQUIRES_ONE_PLAYER'; end if;
  if v_session.mode = 'hand_poker' and v_count < 2 then raise exception 'NOT_ENOUGH_PLAYERS'; end if;
  if v_session.mode = 'table_poker' and v_count < 3 then raise exception 'NOT_ENOUGH_PLAYERS'; end if;
  if v_session.mode = 'codenames' and v_count < 4 then raise exception 'NOT_ENOUGH_PLAYERS'; end if;

  if v_session.mode in ('solo_poker','hand_poker') then
    -- Cards used in submitted roles go to discard. All other cards stay in each hand.
    select coalesce(jsonb_agg(card), '[]'::jsonb) into v_used
      from jsonb_each(v_submissions) s
      cross join lateral jsonb_array_elements(coalesce(s.value->'cards', '[]'::jsonb)) card;
    for v_i in 1..coalesce(array_length(v_players, 1), 0) loop
      v_player_id := v_players[v_i];
      v_hand := coalesce(v_state->'hands'->v_player_id::text, '[]'::jsonb);
      select coalesce(jsonb_agg(c.value), '[]'::jsonb) into v_new_hand
        from jsonb_array_elements(v_hand) c(value)
       where not exists (
         select 1 from jsonb_array_elements(v_used) u(value)
          where u.value->>'id' = c.value->>'id'
       );
      while jsonb_array_length(v_new_hand) < 5 and jsonb_array_length(v_deck) > 0 loop
        v_new_hand := v_new_hand || jsonb_build_array(v_deck->0);
        v_deck := v_deck - 0;
      end loop;
      if jsonb_array_length(v_new_hand) < 5 then raise exception 'NOT_ENOUGH_CARDS'; end if;
      v_hands := jsonb_set(v_hands, array[v_player_id::text], v_new_hand, true);
    end loop;
    v_state := v_state || jsonb_build_object(
      'hands', v_hands, 'deck', v_deck,
      'discard', v_discard || v_used,
      'exchange_status', '{}'::jsonb, 'role_submissions', '{}'::jsonb
    );
    v_session.phase := 'exchange';

  elsif v_session.mode = 'table_poker' then
    select coalesce(jsonb_agg(distinct_card), '[]'::jsonb) into v_used
      from (
        select distinct on (c.value->>'id') c.value as distinct_card
          from jsonb_each(v_submissions) s
          cross join lateral jsonb_array_elements(coalesce(s.value->'cards', '[]'::jsonb)) c(value)
         order by c.value->>'id'
      ) used_cards;

    -- Return all unused private and community cards to the available pool.
    select coalesce(jsonb_agg(c.value), '[]'::jsonb) into v_pool
      from (
        select value from jsonb_array_elements(v_deck)
        union all
        select h.value from jsonb_each(coalesce(v_state->'hands', '{}'::jsonb)) p
          cross join lateral jsonb_array_elements(p.value) h(value)
        union all
        select value from jsonb_array_elements(coalesce(v_state->'community', '[]'::jsonb))
      ) c(value)
     where not exists (
       select 1 from jsonb_array_elements(v_used) u(value)
        where u.value->>'id' = c.value->>'id'
     );
    select coalesce(jsonb_agg(value order by random()), '[]'::jsonb) into v_pool
      from jsonb_array_elements(v_pool);
    v_needed := v_count * 2 + 5;
    if jsonb_array_length(v_pool) < v_needed then raise exception 'NOT_ENOUGH_CARDS'; end if;
    v_deck := v_pool;
    for v_i in 1..coalesce(array_length(v_players, 1), 0) loop
      v_player_id := v_players[v_i];
      v_new_hand := jsonb_build_array(v_deck->0, v_deck->1);
      v_deck := (v_deck - 0) - 0;
      v_hands := jsonb_set(v_hands, array[v_player_id::text], v_new_hand, true);
    end loop;
    for v_i in 1..5 loop
      v_community := v_community || jsonb_build_array(v_deck->0);
      v_deck := v_deck - 0;
    end loop;
    v_state := v_state || jsonb_build_object(
      'hands', v_hands, 'community', v_community, 'deck', v_deck,
      'discard', v_discard || v_used,
      'exchange_status', '{}'::jsonb, 'role_submissions', '{}'::jsonb
    );
    v_session.phase := 'exchange';

  elsif v_session.mode = 'codenames' then
    select array_agg(id order by random()), count(*) into v_players,v_count from public.room_players where room_id=v_room.id and presence_status='active';
    if v_count < 4 then raise exception 'NOT_ENOUGH_PLAYERS'; end if;
    if jsonb_array_length(v_deck) < 25 then raise exception 'NOT_ENOUGH_CARDS'; end if;
    v_first_team := case when random() < 0.5 then 'red' else 'blue' end;
    v_colors := array_fill('red'::text,array[9]) || array_fill('blue'::text,array[8]);
    v_colors := v_colors || array_fill('black'::text, array[1]) || array_fill('yellow'::text, array[7]);
    select array_agg(color order by random()) into v_colors from unnest(v_colors) u(color);
    for v_i in 1..25 loop
      v_board := v_board || jsonb_build_array(v_deck->0);
      v_deck := v_deck - 0;
      v_map := v_map || jsonb_build_array(v_colors[v_i]);
    end loop;
    for v_i in 1..array_length(v_players, 1) loop
      v_player_id := v_players[v_i];
      v_team := case when v_i % 2 = 1 then 'red' else 'blue' end;
      v_role := case when v_i <= 2 then 'spy_master' else 'operative' end;
      v_roles := jsonb_set(v_roles, array[v_player_id::text],
        jsonb_build_object('team', v_team, 'role', v_role), true);
    end loop;
    v_state := jsonb_build_object(
      'board', v_board, 'map', v_map, 'roles', v_roles,
      'revealed', '{}'::jsonb, 'deck', v_deck,
      'turn_team', v_first_team, 'first_team', v_first_team,
      'clue', null, 'clue_number', null, 'bonus_available', false
    );
    v_session.phase := 'clue';
  else
    raise exception 'INVALID_GAME_MODE';
  end if;

  v_state := v_state - 'round_winner_ids' - 'round_winner_team' - 'round_end_reason' - 'round_ended_at';
  update public.game_sessions set phase = v_session.phase, state = v_state,
    revision = revision + 1, updated_at = now() where room_id = v_room.id;
  update public.game_rooms set phase = v_session.phase, revision = revision + 1,
    updated_at = now() where id = v_room.id;
  return jsonb_build_object('success', true, 'phase', v_session.phase,
    'mode', v_session.mode, 'remaining_cards', jsonb_array_length(coalesce(v_state->'deck', '[]'::jsonb)));
end;
$$;

-- Gameplay actions: exchanges, role submissions, Codenames turns and automatic victory.
-- Apply after 202611100001_game_engine_foundation.sql and 202611100002_round_lifecycle.sql.

create or replace function public.game_action(
  p_room_code text,
  p_token_hash text,
  p_action text,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  v_player public.room_players%rowtype;
  v_session public.game_sessions%rowtype;
  v_state jsonb;
  v_roles jsonb;
  v_role jsonb;
  v_hand jsonb;
  v_community jsonb;
  v_deck jsonb;
  v_discard jsonb;
  v_status jsonb;
  v_submissions jsonb;
  v_cards jsonb;
  v_card jsonb;
  v_selected jsonb := '[]'::jsonb;
  v_new_hand jsonb := '[]'::jsonb;
  v_map jsonb;
  v_revealed jsonb;
  v_index integer;
  v_i integer;
  v_count integer;
  v_active_count integer;
  v_number integer;
  v_guess_count integer;
  v_color text;
  v_team text;
  v_winner_team text;
  v_winner_id uuid;
  v_winner_ids uuid[] := '{}';
  v_is_bonus boolean;
  v_turn_end boolean := false;
  v_wins_needed integer;
  v_role_name text;
  v_clue text;
  v_entry record;
  v_phase text;
begin
  select * into v_room from public.game_rooms where room_code = p_room_code for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  select * into v_player from public.room_players
   where room_id = v_room.id and player_token_hash = p_token_hash and presence_status <> 'left';
  if not found then raise exception 'INVALID_PLAYER_TOKEN'; end if;
  select * into v_session from public.game_sessions where room_id = v_room.id for update;
  if not found then raise exception 'GAME_NOT_STARTED'; end if;
  if v_session.phase = 'round_end' then raise exception 'ROUND_ALREADY_ENDED'; end if;
  v_state := v_session.state;

  if p_action in ('exchange', 'no_exchange') then
    if v_session.mode not in ('solo_poker', 'hand_poker', 'table_poker') or v_session.phase <> 'exchange' then
      raise exception 'INVALID_GAME_PHASE';
    end if;
    v_status := coalesce(v_state->'exchange_status', '{}'::jsonb);
    if v_status ? v_player.id::text then raise exception 'ALREADY_CONFIRMED'; end if;
    v_hand := coalesce(v_state->'hands'->v_player.id::text, '[]'::jsonb);
    if p_action = 'exchange' then
      if jsonb_typeof(p_payload->'card_ids') is distinct from 'array' then
        raise exception 'SELECT_EXACTLY_ONE_CARD';
      end if;
      if jsonb_array_length(p_payload->'card_ids') <> 1 then
        raise exception 'SELECT_EXACTLY_ONE_CARD';
      end if;
      if jsonb_array_length(coalesce(v_state->'deck', '[]'::jsonb)) < 1 then
        raise exception 'NOT_ENOUGH_CARDS';
      end if;
      v_card := null;
      for v_i in 0..jsonb_array_length(v_hand)-1 loop
        if v_hand->v_i->>'id' = p_payload->'card_ids'->>0 then
          v_card := v_hand->v_i;
        else
          v_new_hand := v_new_hand || jsonb_build_array(v_hand->v_i);
        end if;
      end loop;
      if v_card is null then raise exception 'CARD_NOT_IN_HAND'; end if;
      v_deck := coalesce(v_state->'deck', '[]'::jsonb);
      v_new_hand := v_new_hand || jsonb_build_array(v_deck->0);
      v_deck := v_deck - 0;
      v_discard := coalesce(v_state->'discard', '[]'::jsonb) || jsonb_build_array(v_card);
      v_state := v_state || jsonb_build_object('hands', jsonb_set(coalesce(v_state->'hands','{}'::jsonb), array[v_player.id::text], v_new_hand, true), 'deck', v_deck, 'discard', v_discard);
      v_status := jsonb_set(v_status, array[v_player.id::text], jsonb_build_object('choice','exchanged'), true);
    else
      v_status := jsonb_set(v_status, array[v_player.id::text], jsonb_build_object('choice','kept'), true);
    end if;
    select count(*) into v_active_count from public.room_players where room_id=v_room.id and presence_status='active';
    select count(*) into v_count from public.room_players rp where rp.room_id=v_room.id and rp.presence_status='active' and v_status ? rp.id::text;
    v_phase := case when v_count >= v_active_count and v_active_count > 0 then 'role_creation' else 'exchange' end;
    v_state := v_state || jsonb_build_object('exchange_status',v_status);

  elsif p_action = 'submit_role' then
    if v_session.mode not in ('solo_poker','hand_poker','table_poker') or v_session.phase <> 'role_creation' then
      raise exception 'INVALID_GAME_PHASE';
    end if;
    v_submissions := coalesce(v_state->'role_submissions','{}'::jsonb);
    if v_submissions ? v_player.id::text then raise exception 'ROLE_ALREADY_SUBMITTED'; end if;
    v_role_name := nullif(trim(p_payload->>'role_name'),'');
    if v_role_name is null or length(v_role_name)>40 then raise exception 'INVALID_ROLE_NAME'; end if;
    v_cards := p_payload->'card_ids';
    if jsonb_typeof(v_cards) is distinct from 'array' then
      raise exception 'SELECT_ONE_TO_FIVE_CARDS';
    end if;
    if jsonb_array_length(v_cards)<1 or jsonb_array_length(v_cards)>5 then
      raise exception 'SELECT_ONE_TO_FIVE_CARDS';
    end if;
    v_hand := coalesce(v_state->'hands'->v_player.id::text,'[]'::jsonb);
    v_community := case when v_session.mode='table_poker' then coalesce(v_state->'community','[]'::jsonb) else '[]'::jsonb end;
    for v_i in 0..jsonb_array_length(v_cards)-1 loop
      if exists (select 1 from jsonb_array_elements(v_selected) as x(value) where x.value->>'id'=v_cards->>v_i) then
        raise exception 'DUPLICATE_CARD';
      end if;
      select x.value into v_card from jsonb_array_elements(v_hand || v_community) as x(value) where x.value->>'id'=v_cards->>v_i limit 1;
      if v_card is null then raise exception 'CARD_NOT_AVAILABLE'; end if;
      v_selected := v_selected || jsonb_build_array(v_card);
      v_card := null;
    end loop;
    v_submissions := jsonb_set(v_submissions,array[v_player.id::text],jsonb_build_object('role_name',v_role_name,'cards',v_selected),true);
    select count(*) into v_active_count from public.room_players where room_id=v_room.id and presence_status='active';
    select count(*) into v_count from public.room_players rp where rp.room_id=v_room.id and rp.presence_status='active' and v_submissions ? rp.id::text;
    v_phase := case when v_count >= v_active_count and v_active_count > 0 then 'reveal_ready' else 'role_creation' end;
    v_state := v_state || jsonb_build_object('role_submissions',v_submissions);

  elsif p_action = 'reveal_roles' then
    if v_player.id <> v_room.host_player_id then raise exception 'HOST_ONLY'; end if;
    if v_session.mode not in ('solo_poker','hand_poker','table_poker') or v_session.phase <> 'reveal_ready' then raise exception 'INVALID_GAME_PHASE'; end if;
    for v_entry in select key,value from jsonb_each(coalesce(v_state->'role_submissions','{}'::jsonb)) loop
      v_state := jsonb_set(v_state,array['role_submissions',v_entry.key],v_entry.value || jsonb_build_object('score',public.poker_score(v_entry.value->'cards')),true);
    end loop;
    if v_session.mode='solo_poker' then
      v_state := v_state || jsonb_build_object('round_winner_ids','[]'::jsonb,'round_end_reason','solo_complete','round_ended_at',now());
      v_phase := 'round_end';
    else
      v_phase := 'reveal';
    end if;

  elsif p_action = 'choose_winner' then
    if v_player.id <> v_room.host_player_id then raise exception 'HOST_ONLY'; end if;
    if v_session.mode not in ('hand_poker','table_poker') or v_session.phase <> 'reveal' then raise exception 'INVALID_GAME_PHASE'; end if;
    begin v_winner_id := (p_payload->>'winner_player_id')::uuid; exception when others then raise exception 'INVALID_WINNER'; end;
    if not (coalesce(v_state->'role_submissions','{}'::jsonb) ? v_winner_id::text) then raise exception 'INVALID_WINNER'; end if;
    v_winner_ids := array[v_winner_id];

  elsif p_action = 'set_clue' then
    if v_session.mode <> 'codenames' or v_session.phase <> 'clue' then raise exception 'INVALID_GAME_PHASE'; end if;
    v_role := v_state->'roles'->v_player.id::text;
    if v_role->>'role' is distinct from 'spy_master' or v_role->>'team' is distinct from v_state->>'turn_team' then raise exception 'NOT_YOUR_TURN'; end if;
    v_clue := nullif(trim(p_payload->>'clue'),'');
    if v_clue is null or length(v_clue)>80 then raise exception 'INVALID_CLUE'; end if;
    if p_payload->>'number' = '∞' then
      v_number := -1;
    else
      begin v_number := (p_payload->>'number')::integer; exception when others then raise exception 'INVALID_CLUE_NUMBER'; end;
      if v_number is null or v_number < 0 or v_number > (case when v_state->>'turn_team'='red' then 9 else 8 end) then raise exception 'INVALID_CLUE_NUMBER'; end if;
    end if;
    v_state := v_state || jsonb_build_object('clue',v_clue,'clue_number',case when v_number=-1 then '"∞"'::jsonb else to_jsonb(v_number) end,'guess_count',0,'bonus_available',v_number=0,'phase_started_at',now());
    v_phase := 'guess';

  elsif p_action in ('guess','pass') then
    if v_session.mode <> 'codenames' or v_session.phase <> 'guess' then raise exception 'INVALID_GAME_PHASE'; end if;
    v_role := v_state->'roles'->v_player.id::text;
    v_team := v_state->>'turn_team';
    if v_role->>'role' is distinct from 'operative' or v_role->>'team' is distinct from v_team then raise exception 'NOT_YOUR_TURN'; end if;
    if p_action='pass' then
      v_phase := 'clue';
      v_state := v_state || jsonb_build_object('turn_team',case when v_team='red' then 'blue' else 'red' end,'clue',null,'clue_number',null,'guess_count',0,'bonus_available',false);
    else
      begin v_index := (p_payload->>'board_index')::integer; exception when others then raise exception 'INVALID_BOARD_INDEX'; end;
      if v_index is null or v_index<0 or v_index>24 then raise exception 'INVALID_BOARD_INDEX'; end if;
      v_revealed := coalesce(v_state->'revealed','{}'::jsonb);
      if v_revealed ? v_index::text then raise exception 'CARD_ALREADY_REVEALED'; end if;
      v_map := v_state->'map';
      v_color := v_map->>v_index;
      v_is_bonus := coalesce((v_state->>'bonus_available')::boolean,false);
      v_guess_count := coalesce((v_state->>'guess_count')::integer,0);
      v_revealed := jsonb_set(v_revealed,array[v_index::text],to_jsonb(v_color),true);
      v_state := v_state || jsonb_build_object('revealed',v_revealed);
      if v_color='black' then
        v_winner_team := case when v_team='red' then 'blue' else 'red' end;
      elsif v_color=v_team then
        v_guess_count := v_guess_count+1;
        v_state := v_state || jsonb_build_object('guess_count',v_guess_count);
        select count(*) into v_count from jsonb_each_text(v_revealed) where value=v_team;
        v_wins_needed := case when v_team='red' then 9 else 8 end;
        if v_count>=v_wins_needed then
          v_winner_team := v_team;
        elsif v_is_bonus then
          v_turn_end := true;
        elsif coalesce(v_state->>'clue_number','') not in ('∞','-1') and v_guess_count >= (v_state->>'clue_number')::integer then
          v_state := v_state || jsonb_build_object('bonus_available',true);
        end if;
      else
        v_turn_end := true;
        if v_color in ('red','blue') then
          select count(*) into v_count from jsonb_each_text(v_revealed) where value=v_color;
          if v_count >= (case when v_color='red' then 9 else 8 end) then v_winner_team:=v_color; end if;
        end if;
      end if;
      if v_winner_team is not null then
        select coalesce(array_agg(key::uuid),'{}') into v_winner_ids from jsonb_each(coalesce(v_state->'roles','{}'::jsonb)) r where r.value->>'team'=v_winner_team;
      elsif v_turn_end then
        v_phase := 'clue';
        v_state := v_state || jsonb_build_object('turn_team',case when v_team='red' then 'blue' else 'red' end,'clue',null,'clue_number',null,'guess_count',0,'bonus_available',false);
      else
        v_phase := 'guess';
      end if;
    end if;
  else
    raise exception 'UNKNOWN_GAME_ACTION';
  end if;

  -- All victory paths are committed in this same transaction as the triggering action.
  if v_winner_team is not null or cardinality(v_winner_ids)>0 then
    if cardinality(v_winner_ids)=0 then
      select coalesce(array_agg(key::uuid),'{}') into v_winner_ids from jsonb_each(coalesce(v_state->'roles','{}'::jsonb)) r where r.value->>'team'=v_winner_team;
    end if;
    update public.room_players set wins=wins+1 where id=any(v_winner_ids);
    v_state := v_state || jsonb_build_object('round_winner_ids',to_jsonb(v_winner_ids),'round_winner_team',v_winner_team,'round_end_reason','victory','round_ended_at',now());
    v_phase := 'round_end';
  end if;

  update public.game_sessions set phase=coalesce(v_phase,v_session.phase), state=v_state,
    revision=revision+1, updated_at=now() where room_id=v_room.id;
  update public.game_rooms set phase=coalesce(v_phase,v_session.phase), revision=revision+1,
    updated_at=now() where id=v_room.id;
  return jsonb_build_object('success',true,'phase',coalesce(v_phase,v_session.phase),
    'round_ended',coalesce(v_phase,'')='round_end','winner_team',v_winner_team,
    'winner_ids',to_jsonb(v_winner_ids));
end;
$$;

create or replace function public.get_game_state(p_room_code text,p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.game_rooms%rowtype;
  v_player public.room_players%rowtype;
  v_session public.game_sessions%rowtype;
  v_role jsonb;
  v_board jsonb := '[]'::jsonb;
  v_card jsonb;
  v_index integer;
  v_revealed_color text;
  v_submissions jsonb := '{}'::jsonb;
begin
  select * into v_room from public.game_rooms where room_code=p_room_code;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  select * into v_player from public.room_players where room_id=v_room.id and player_token_hash=p_token_hash and presence_status<>'left';
  if not found then raise exception 'INVALID_PLAYER_TOKEN'; end if;
  select * into v_session from public.game_sessions where room_id=v_room.id;
  if not found then raise exception 'GAME_NOT_STARTED'; end if;
  v_role := v_session.state->'roles'->v_player.id::text;
  if v_session.mode='codenames' then
    for v_index in 0..24 loop
      v_card := v_session.state->'board'->v_index;
      v_revealed_color := v_session.state->'revealed'->>v_index::text;
      v_board := v_board || jsonb_build_array(v_card || jsonb_build_object('revealed_color',v_revealed_color));
    end loop;
  end if;
  if v_session.phase in ('reveal','round_end') then v_submissions:=coalesce(v_session.state->'role_submissions','{}'::jsonb); end if;
  return jsonb_build_object(
    'round_availability',public.next_round_availability(v_room.id,v_session.mode,v_session.state),
    'remaining_deck_count',jsonb_array_length(coalesce(v_session.state->'deck','[]'::jsonb)),
    'success',true,'room_code',p_room_code,'mode',v_session.mode,'phase',v_session.phase,'revision',v_session.revision,
    'my_player_id',v_player.id,'my_role',v_role,
    'my_hand',coalesce(v_session.state->'hands'->v_player.id::text,'[]'::jsonb),
    'community',case when v_session.mode='table_poker' then coalesce(v_session.state->'community','[]'::jsonb) else null end,
    'board',case when v_session.mode='codenames' then v_board else null end,
    'map',case when v_session.mode='codenames' and v_role->>'role'='spy_master' then v_session.state->'map' else null end,
    'turn_team',v_session.state->'turn_team','first_team',v_session.state->'first_team',
    'clue',case when v_role->>'team'=v_session.state->>'turn_team' then v_session.state->'clue' else 'null'::jsonb end,
    'clue_number',case when v_role->>'team'=v_session.state->>'turn_team' then v_session.state->'clue_number' else 'null'::jsonb end,
    'guess_count',coalesce(v_session.state->'guess_count',to_jsonb(0)),
    'bonus_available',coalesce(v_session.state->'bonus_available',to_jsonb(false)),
    'exchange_status',coalesce(v_session.state->'exchange_status','{}'::jsonb),
    'my_exchange_status',v_session.state->'exchange_status'->v_player.id::text,
    'my_role_submitted',coalesce((v_session.state->'role_submissions' ? v_player.id::text),false),
    'role_submission_ids',coalesce((select jsonb_agg(k.key) from jsonb_object_keys(coalesce(v_session.state->'role_submissions','{}'::jsonb)) as k(key)),'[]'::jsonb),
    'role_submissions',v_submissions,
    'round_winner_ids',coalesce(v_session.state->'round_winner_ids','[]'::jsonb),
    'round_winner_team',v_session.state->'round_winner_team','round_end_reason',v_session.state->'round_end_reason',
    'players',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',rp.id,'display_name',rp.display_name,'wins',rp.wins,'presence_status',rp.presence_status,
      'seat_order',rp.seat_order,'is_host',rp.id=v_room.host_player_id,
      'team',case when v_session.mode='codenames' then (v_session.state->'roles'->rp.id::text)->>'team' else null end,
      'role',case when v_session.mode='codenames' then (v_session.state->'roles'->rp.id::text)->>'role' else null end
    ) order by rp.seat_order),'[]'::jsonb) from public.room_players rp where rp.room_id=v_room.id and rp.presence_status<>'left')
  );
end;
$$;
revoke all on function public.get_game_state(text,text) from public,anon,authenticated;
grant execute on function public.get_game_state(text,text) to service_role;


create or replace function public.advance_poker_after_departure() returns trigger
language plpgsql security definer set search_path=public as $$
declare s public.game_sessions%rowtype; next_phase text;
begin
 if new.presence_status='active' or new.presence_status=old.presence_status then return new; end if;
 select * into s from public.game_sessions where room_id=new.room_id for update;
 if not found or s.mode='codenames' or s.phase not in ('exchange','role_creation') then return new; end if;
 if not exists(select 1 from public.room_players where room_id=new.room_id and presence_status='active') then return new; end if;
 if s.phase='exchange' and not exists(select 1 from public.room_players p where room_id=new.room_id and presence_status='active' and not(coalesce(s.state->'exchange_status','{}'::jsonb) ? p.id::text)) then next_phase:='role_creation'; end if;
 if s.phase='role_creation' and not exists(select 1 from public.room_players p where room_id=new.room_id and presence_status='active' and not(coalesce(s.state->'role_submissions','{}'::jsonb) ? p.id::text)) then next_phase:='reveal_ready'; end if;
 if next_phase is not null then
  update public.game_sessions set phase=next_phase,revision=revision+1,updated_at=now() where room_id=new.room_id;
  update public.game_rooms set phase=next_phase,revision=revision+1,updated_at=now() where id=new.room_id;
 end if;
 return new;
end $$;
drop trigger if exists trg_poker_departure on public.room_players;
create trigger trg_poker_departure after update of presence_status on public.room_players for each row execute function public.advance_poker_after_departure();
revoke all on function public.advance_poker_after_departure() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
