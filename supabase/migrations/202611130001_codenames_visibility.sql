-- Codenames: red always starts; submitted hints are visible to both teams.
-- Existing rounds retain their turn; new rounds start with red.
begin;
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
    v_first_team := 'red';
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
    v_first_team := 'red';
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
    'clue',v_session.state->'clue',
    'clue_number',v_session.state->'clue_number',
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
notify pgrst,'reload schema';
commit;
