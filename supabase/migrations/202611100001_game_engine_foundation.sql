
-- Shared game engine foundation.
-- Run this file in Supabase SQL Editor AFTER the existing room tables and six room RPCs exist.

create table if not exists public.game_sessions (
  room_id uuid primary key references public.game_rooms(id) on delete cascade,
  mode text not null check (mode in ('hand_poker', 'table_poker', 'codenames')),
  phase text not null,
  state jsonb not null default '{}'::jsonb,
  revision bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.game_sessions enable row level security;
-- No client policies: only the service-role Edge Function accesses this table.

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
  v_needed integer;
  v_index integer;
  v_team text;
  v_role text;
  v_phase text;
  v_first_team text;
begin
  if p_mode not in ('hand_poker', 'table_poker', 'codenames') then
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

  select array_agg(id order by random()), count(*)
  into v_players, v_count
  from public.room_players
  where room_id = v_room.id and presence_status = 'active';

  if p_mode = 'hand_poker' and v_count < 2 then raise exception 'NOT_ENOUGH_PLAYERS'; end if;
  if p_mode = 'table_poker' and v_count < 3 then raise exception 'NOT_ENOUGH_PLAYERS'; end if;
  if p_mode = 'codenames' and v_count < 4 then raise exception 'NOT_ENOUGH_PLAYERS'; end if;

  v_needed := case
    when p_mode = 'hand_poker' then v_count * 5
    when p_mode = 'table_poker' then v_count * 2 + 5
    else 25
  end;

  select jsonb_agg(to_jsonb(c) - 'created_at' order by random())
  into v_cards
  from public.cards c;

  if coalesce(jsonb_array_length(v_cards), 0) < v_needed then
    raise exception 'NOT_ENOUGH_CARDS';
  end if;

  if p_mode = 'hand_poker' then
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
    if v_first_team = 'red' then
      v_colors := array_fill('red'::text, array[9])
        || array_fill('blue'::text, array[8]);
    else
      v_colors := array_fill('blue'::text, array[9])
        || array_fill('red'::text, array[8]);
    end if;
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

create or replace function public.get_game_state(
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
  v_player public.room_players%rowtype;
  v_session public.game_sessions%rowtype;
  v_role jsonb;
  v_board jsonb := '[]'::jsonb;
  v_card jsonb;
  v_index integer;
  v_revealed_color text;
begin
  select * into v_room from public.game_rooms where room_code = p_room_code;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;

  select * into v_player
  from public.room_players
  where room_id = v_room.id and player_token_hash = p_token_hash
    and presence_status <> 'left';
  if not found then raise exception 'INVALID_PLAYER_TOKEN'; end if;

  select * into v_session from public.game_sessions where room_id = v_room.id;
  if not found then raise exception 'GAME_NOT_STARTED'; end if;

  v_role := v_session.state->'roles'->v_player.id::text;

  if v_session.mode = 'codenames' then
    for v_index in 0..24 loop
      v_card := v_session.state->'board'->v_index;
      v_revealed_color := v_session.state->'revealed'->>v_index::text;
      v_board := v_board || jsonb_build_array(
        v_card || jsonb_build_object('revealed_color', v_revealed_color)
      );
    end loop;
  end if;

  return jsonb_build_object(
    'success', true,
    'room_code', p_room_code,
    'mode', v_session.mode,
    'phase', v_session.phase,
    'revision', v_session.revision,
    'my_player_id', v_player.id,
    'my_role', v_role,
    'my_hand', coalesce(v_session.state->'hands'->v_player.id::text, '[]'::jsonb),
    'community', case when v_session.mode = 'table_poker'
      then coalesce(v_session.state->'community', '[]'::jsonb) else null end,
    'board', case when v_session.mode = 'codenames' then v_board else null end,
    'map', case when v_session.mode = 'codenames' and v_role->>'role' = 'spy_master'
      then v_session.state->'map' else null end,
    'turn_team', v_session.state->'turn_team',
    'first_team', v_session.state->'first_team',
    'clue', v_session.state->'clue',
    'clue_number', v_session.state->'clue_number',
    'exchange_status', coalesce(v_session.state->'exchange_status', '{}'::jsonb),
    'role_submissions', coalesce(v_session.state->'role_submissions', '{}'::jsonb),
    'players', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', rp.id, 'display_name', rp.display_name, 'wins', rp.wins,
        'presence_status', rp.presence_status, 'seat_order', rp.seat_order,
        'is_host', rp.id = v_room.host_player_id,
        'team', case when v_session.mode = 'codenames'
          then (v_session.state->'roles'->(rp.id::text))->>'team' else null end,
        'role', case when v_session.mode = 'codenames' and
          ((v_session.state->'roles'->(rp.id::text))->>'role') = 'spy_master'
          then 'spy_master' else null end
      ) order by rp.seat_order), '[]'::jsonb)
      from public.room_players rp
      where rp.room_id = v_room.id and rp.presence_status <> 'left'
    )
  );
end;
$$;

revoke all on function public.start_game(text, text, text) from public, anon, authenticated;
revoke all on function public.get_game_state(text, text) from public, anon, authenticated;
grant execute on function public.start_game(text, text, text) to service_role;
grant execute on function public.get_game_state(text, text) to service_role;
