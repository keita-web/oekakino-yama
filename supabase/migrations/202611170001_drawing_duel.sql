begin;
create table if not exists public.card_duel_settings(
 card_id uuid primary key references public.cards(id) on delete cascade,
 attack integer not null default 5 check(attack between 5 and 20),
 defense integer not null default 5 check(defense between 5 and 20),
 hp integer not null default 5 check(hp between 5 and 20),
 ability text check(ability is null or ability in ('加護','根性','反撃','貫通','魅了','祝福','追撃','吸血','祝詞','手品','いたずら','渾身の一撃','速攻','護衛','逆流','帰宅','総大将','毒','解毒')),
 description text not null default '',updated_at timestamptz not null default now()
);
alter table public.card_duel_settings enable row level security;
revoke all on public.card_duel_settings from public,anon,authenticated;
grant select on public.card_duel_settings to anon,authenticated;
grant all on public.card_duel_settings to service_role;
create policy duel_settings_read on public.card_duel_settings for select to anon,authenticated using(true);
create table public.duel_sessions(room_id uuid primary key references public.game_rooms(id) on delete cascade,state jsonb not null,revision integer not null default 1,updated_at timestamptz not null default now());
create table public.duel_requests(room_id uuid references public.game_rooms(id) on delete cascade,operation_id uuid not null,player_id uuid not null,created_at timestamptz not null default now(),primary key(room_id,operation_id));
alter table public.duel_sessions enable row level security;alter table public.duel_requests enable row level security;
revoke all on public.duel_sessions,public.duel_requests from public,anon,authenticated;
grant all on public.duel_sessions,public.duel_requests to service_role;
-- Preserve every existing room mode and add only the new mode.
do $$ declare c record; begin
 for c in select conname from pg_constraint where conrelid='public.game_rooms'::regclass and contype='c' and pg_get_constraintdef(oid) ~ '\mmode\M' loop execute format('alter table public.game_rooms drop constraint %I',c.conname);end loop;
end $$;
alter table public.game_rooms add constraint game_rooms_mode_check check(mode is null or mode in ('solo_poker','solo_hand_poker','hand_poker','table_poker','codenames','drawing_duel'));
create function public.duel_context(p_room_code text,p_token_hash text,p_operation_id uuid default null) returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.game_rooms%rowtype; p uuid; result jsonb;
begin
 select * into r from public.game_rooms where room_code=p_room_code;if not found then raise exception 'ROOM_NOT_FOUND';end if;
 select id into p from public.room_players where room_id=r.id and player_token_hash=p_token_hash and presence_status<>'left';if not found then raise exception 'INVALID_PLAYER_TOKEN';end if;
 return jsonb_build_object('room_id',r.id,'mode',r.mode,'status',r.status,'host',r.host_player_id,'my_id',p,
 'players',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'wins',wins,'presence_status',presence_status,'is_host',id=r.host_player_id) order by seat_order),'[]'::jsonb) from room_players where room_id=r.id and presence_status<>'left'),
 'roster',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'display_name',display_name,'wins',wins,'presence_status',presence_status,'is_host',id=r.host_player_id) order by seat_order),'[]'::jsonb) from room_players where room_id=r.id),
 'state',(select state from duel_sessions where room_id=r.id),'revision',coalesce((select revision from duel_sessions where room_id=r.id),0),
 'applied',exists(select 1 from duel_requests where room_id=r.id and operation_id=p_operation_id and player_id=p),
 'pool',(select coalesce(jsonb_agg(to_jsonb(c)||jsonb_build_object('duel_at',coalesce(d.attack,5),'duel_df',coalesce(d.defense,5),'duel_hp',coalesce(d.hp,5),'duel_ability',d.ability,'duel_description',coalesce(d.description,'')) order by c.id),'[]'::jsonb) from card_catalog c left join card_duel_settings d on d.card_id=c.id));
end $$;
create function public.duel_commit(p_room_code text,p_token_hash text,p_revision integer,p_operation_id uuid,p_state jsonb,p_transition text default 'action') returns jsonb
language plpgsql security definer set search_path=public as $$
declare r public.game_rooms%rowtype; p uuid; d public.duel_sessions%rowtype; v integer; w uuid;
begin
 select * into r from game_rooms where room_code=p_room_code for update;if not found then raise exception 'ROOM_NOT_FOUND';end if;
 select id into p from room_players where room_id=r.id and player_token_hash=p_token_hash and presence_status<>'left';if not found then raise exception 'INVALID_PLAYER_TOKEN';end if;
 if exists(select 1 from duel_requests where room_id=r.id and operation_id=p_operation_id) then
  if not exists(select 1 from duel_requests where room_id=r.id and operation_id=p_operation_id and player_id=p) then raise exception 'INVALID_OPERATION';end if;return jsonb_build_object('replayed',true);end if;
 select * into d from duel_sessions where room_id=r.id for update;
 if coalesce(d.revision,0)<>p_revision then raise exception 'STALE_REVISION';end if;
 if p_transition in ('start','lobby') and r.host_player_id<>p then raise exception 'HOST_ONLY';end if;
 if p_transition='start' then
  if (select count(*) from room_players where room_id=r.id and presence_status<>'left')<>2 then raise exception 'DUEL_REQUIRES_TWO_PLAYERS';end if;
  if (d.state is not null and d.state->>'phase'<>'ended') or (d.state is null and r.status<>'lobby') then raise exception 'GAME_ALREADY_STARTED';end if;
  delete from game_sessions where room_id=r.id;
 elsif p_transition='lobby' then
  if d.state is null or d.state->>'phase'<>'ended' then raise exception 'ROUND_NOT_ENDED';end if;
  delete from duel_sessions where room_id=r.id;update game_rooms set mode=null,status='lobby',phase='lobby',revision=revision+1,updated_at=now() where id=r.id;
  insert into duel_requests values(r.id,p_operation_id,p,now());return jsonb_build_object('lobby',true);
 elsif p_transition<>'action' or d.state is null or d.state->>'phase'='ended' then raise exception 'DUEL_ENDED';end if;
 if jsonb_array_length(p_state->'players')<>2 then raise exception 'INVALID_STATE';end if;
 if p_state->>'phase'='ended' and (d.state is null or d.state->>'phase'<>'ended') then
  w:=(p_state->>'winner')::uuid;if not exists(select 1 from room_players where id=w and room_id=r.id) then raise exception 'INVALID_WINNER';end if;
  update room_players set wins=wins+1 where id=w and room_id=r.id;
 end if;
 v:=coalesce(d.revision,0)+1;
 insert into duel_sessions values(r.id,p_state,v,now()) on conflict(room_id) do update set state=excluded.state,revision=excluded.revision,updated_at=now();
 update game_rooms set mode='drawing_duel',status=case when p_state->>'phase'='ended' then 'finished' else 'playing' end,phase=case when p_state->>'phase'='ended' then 'round_end' else p_state->>'phase' end,revision=revision+1,updated_at=now(),end_reason=null where id=r.id;
 insert into duel_requests values(r.id,p_operation_id,p,now());return jsonb_build_object('revision',v);
end $$;
create function public.duel_mark_forfeit(p_room_code text,p_token_hash text) returns void
language plpgsql security definer set search_path=public as $$
declare r public.game_rooms%rowtype; p uuid; d public.duel_sessions%rowtype; w uuid; s jsonb; n text;
begin
 select * into r from game_rooms where room_code=p_room_code for update;if not found or r.mode is distinct from 'drawing_duel' then return;end if;
 select id into p from room_players where room_id=r.id and player_token_hash=p_token_hash and presence_status<>'left';if p is null then return;end if;
 select * into d from duel_sessions where room_id=r.id for update;if not found or d.state->>'phase'='ended' then return;end if;
 select (value->>'id')::uuid,value->>'name' into w,n from jsonb_array_elements(d.state->'players') where value->>'id'<>p::text limit 1;
 s:=d.state||jsonb_build_object('phase','ended','winner',w,'reason','相手の降参','pending',null);
 s:=jsonb_set(s,'{logs}',coalesce(s->'logs','[]'::jsonb)||jsonb_build_array(jsonb_build_object('turn',coalesce((s->>'turn')::int,0),'type','victory','message',n||'の勝利：相手が降参','winner',w,'reason','相手の降参')));
 update duel_sessions set state=s,revision=revision+1,updated_at=now() where room_id=r.id;
 update room_players set wins=wins+1 where id=w and room_id=r.id;
 update game_rooms set status='finished',phase='round_end',revision=revision+1,updated_at=now() where id=r.id;
end $$;
revoke all on function public.duel_context(text,text,uuid),public.duel_commit(text,text,integer,uuid,jsonb,text),public.duel_mark_forfeit(text,text) from public,anon,authenticated;
grant execute on function public.duel_context(text,text,uuid),public.duel_commit(text,text,integer,uuid,jsonb,text),public.duel_mark_forfeit(text,text) to service_role;
CREATE OR REPLACE FUNCTION public.start_game(p_room_code text, p_token_hash text, p_mode text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  -- Dedicated duel mode guard: old modes keep their original code.
  if exists(select 1 from public.game_rooms where room_code=p_room_code and mode='drawing_duel') then raise exception 'DUEL_MODE_REQUIRED';end if;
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
$function$
;
CREATE OR REPLACE FUNCTION public.game_action(p_room_code text, p_token_hash text, p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  -- Dedicated duel mode guard: old modes keep their original code.
  if exists(select 1 from public.game_rooms where room_code=p_room_code and mode='drawing_duel') then raise exception 'DUEL_MODE_REQUIRED';end if;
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
$function$
;
CREATE OR REPLACE FUNCTION public.continue_game_round(p_room_code text, p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  -- Dedicated duel mode guard: old modes keep their original code.
  if exists(select 1 from public.game_rooms where room_code=p_room_code and mode='drawing_duel') then raise exception 'DUEL_MODE_REQUIRED';end if;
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
$function$
;
CREATE OR REPLACE FUNCTION public.finish_game_round(p_room_code text, p_token_hash text, p_winner_player_id uuid DEFAULT NULL::uuid, p_winner_team text DEFAULT NULL::text, p_end_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_room public.game_rooms%rowtype;
  v_host public.room_players%rowtype;
  v_session public.game_sessions%rowtype;
  v_winners uuid[] := '{}';
  v_winner_id uuid;
  v_team_count integer;
begin
  -- Dedicated duel mode guard: old modes keep their original code.
  if exists(select 1 from public.game_rooms where room_code=p_room_code and mode='drawing_duel') then raise exception 'DUEL_MODE_REQUIRED';end if;
  select * into v_room from public.game_rooms where room_code = p_room_code for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;

  select * into v_host from public.room_players
   where room_id = v_room.id and player_token_hash = p_token_hash and presence_status <> 'left';
  if not found then raise exception 'INVALID_PLAYER_TOKEN'; end if;
  if v_host.id <> v_room.host_player_id then raise exception 'HOST_ONLY'; end if;

  select * into v_session from public.game_sessions where room_id = v_room.id for update;
  if not found then raise exception 'GAME_NOT_STARTED'; end if;
  if v_session.phase = 'round_end' then raise exception 'ROUND_ALREADY_ENDED'; end if;

  if v_session.mode in ('hand_poker', 'table_poker') then
    if p_winner_player_id is null or p_winner_team is not null then
      raise exception 'INVALID_WINNER';
    end if;
    if not exists (
      select 1 from public.room_players
       where id = p_winner_player_id and room_id = v_room.id and presence_status <> 'left'
    ) then raise exception 'INVALID_WINNER'; end if;
    v_winners := array[p_winner_player_id];
  elsif v_session.mode = 'codenames' then
    if p_winner_team not in ('red', 'blue') or p_winner_player_id is not null then
      raise exception 'INVALID_WINNER_TEAM';
    end if;
    select count(*) into v_team_count
      from jsonb_each(coalesce(v_session.state->'roles', '{}'::jsonb)) r
     where r.value->>'team' = p_winner_team;
    if v_team_count < 2 then raise exception 'INVALID_WINNER_TEAM'; end if;
    select coalesce(array_agg(key::uuid), '{}') into v_winners
      from jsonb_each(coalesce(v_session.state->'roles', '{}'::jsonb)) r
     where r.value->>'team' = p_winner_team;
  else
    raise exception 'INVALID_GAME_MODE';
  end if;

  update public.room_players set wins = wins + 1 where id = any(v_winners);

  update public.game_sessions
     set phase = 'round_end',
         state = state || jsonb_build_object(
           'round_winner_ids', to_jsonb(v_winners),
           'round_winner_team', p_winner_team,
           'round_end_reason', coalesce(p_end_reason, 'victory'),
           'round_ended_at', now()
         ),
         revision = revision + 1,
         updated_at = now()
   where room_id = v_room.id;

  update public.game_rooms
     set phase = 'round_end', revision = revision + 1, updated_at = now()
   where id = v_room.id;

  return jsonb_build_object('success', true, 'winner_ids', to_jsonb(v_winners),
    'winner_team', p_winner_team, 'phase', 'round_end');
end;
$function$
;
CREATE OR REPLACE FUNCTION public.reset_game_rounds(p_room_code text, p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_room public.game_rooms%rowtype;
  v_host public.room_players%rowtype;
begin
  -- Dedicated duel mode guard: old modes keep their original code.
  if exists(select 1 from public.game_rooms where room_code=p_room_code and mode='drawing_duel') then raise exception 'DUEL_MODE_REQUIRED';end if;
  select * into v_room from public.game_rooms where room_code = p_room_code for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  select * into v_host from public.room_players
   where room_id = v_room.id and player_token_hash = p_token_hash and presence_status <> 'left';
  if not found then raise exception 'INVALID_PLAYER_TOKEN'; end if;
  if v_host.id <> v_room.host_player_id then raise exception 'HOST_ONLY'; end if;

  delete from public.game_sessions where room_id = v_room.id;
  update public.room_players set wins = 0 where room_id = v_room.id;
  update public.game_rooms set mode = null, status = 'lobby', phase = 'lobby',
    end_reason = null, revision = revision + 1, updated_at = now()
   where id = v_room.id;
  return jsonb_build_object('success', true, 'phase', 'lobby', 'wins_reset', true);
end;
$function$
;
CREATE OR REPLACE FUNCTION public.leave_game_room(p_room_code text, p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_room_id uuid;
    v_player_id uuid;
    v_host_id uuid;
    v_new_host_id uuid;
    v_remaining_count integer;
    v_deleted boolean := false;
begin
    perform public.duel_mark_forfeit(p_room_code,p_token_hash);
    -- 部屋をロックして、同時操作による競合を防ぐ
    select id, host_player_id
    into v_room_id, v_host_id
    from public.game_rooms
    where room_code = p_room_code
    for update;

    if v_room_id is null then
        raise exception 'ROOM_NOT_FOUND';
    end if;

    -- 退出するプレイヤーを特定
    select id
    into v_player_id
    from public.room_players
    where room_id = v_room_id
      and player_token_hash = p_token_hash
      and presence_status <> 'left'
    for update;

    if v_player_id is null then
        raise exception 'INVALID_PLAYER_TOKEN';
    end if;

    -- プレイヤーを即時退出扱いにする
    update public.room_players
    set presence_status = 'left',
        left_at = now()
    where id = v_player_id;

    -- ホストが退出した場合、現在いるプレイヤーから新ホストを選ぶ
    if v_host_id = v_player_id then
        select id
        into v_new_host_id
        from public.room_players
        where room_id = v_room_id
          and presence_status = 'active'
        order by random()
        limit 1;

        update public.game_rooms
        set host_player_id = v_new_host_id
        where id = v_room_id;
    end if;

    -- 退出していないプレイヤーが残っているか確認
    -- absent のプレイヤーは復帰できるように残す
    select count(*)
    into v_remaining_count
    from public.room_players
    where room_id = v_room_id
      and presence_status in ('active', 'absent');

    -- 全員が退出済みなら部屋を削除
    if v_remaining_count = 0 then
        delete from public.game_rooms
        where id = v_room_id;

        v_deleted := true;
    end if;

    return jsonb_build_object(
        'success', true,
        'player_id', v_player_id,
        'was_host', v_host_id = v_player_id,
        'new_host_id', v_new_host_id,
        'room_deleted', v_deleted,
        'remaining_players', v_remaining_count
    );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.process_inactive_game_players()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_room record;
    v_host_status text;
    v_new_host_id uuid;
    v_active_count integer;
    v_marked_count integer;
    v_total_marked integer := 0;
    v_transferred_count integer := 0;
    v_deleted_count integer := 0;
begin
    for v_room in
        select id, host_player_id, all_absent_since, mode
        from public.game_rooms
        for update skip locked
    loop

        -- 1分以上応答がないプレイヤーを不在にする
        update public.room_players
        set presence_status = 'absent'
        where room_id = v_room.id
          and presence_status = 'active'
          and last_seen_at < now() - interval '1 minute';

        get diagnostics v_marked_count = row_count;
        v_total_marked := v_total_marked + v_marked_count;

        -- 在席プレイヤー数を確認
        select count(*)
        into v_active_count
        from public.room_players
        where room_id = v_room.id
          and presence_status = 'active';

        if v_active_count = 0 then

            -- 全員不在になった時刻を記録
            if v_room.all_absent_since is null then

                update public.game_rooms
                set all_absent_since = now()
                where id = v_room.id;

            -- 全員不在になってからさらに1分経過したら削除
            elsif v_room.mode is distinct from 'drawing_duel' and v_room.all_absent_since <= now() - interval '1 minute' then

                delete from public.game_rooms
                where id = v_room.id;

                v_deleted_count := v_deleted_count + 1;
                continue;

            end if;

        else

            -- 誰かが戻ったら削除猶予を解除
            if v_room.all_absent_since is not null then
                update public.game_rooms
                set all_absent_since = null
                where id = v_room.id;
            end if;

            -- ホストの在席状態を確認
            select presence_status
            into v_host_status
            from public.room_players
            where id = v_room.host_player_id
              and room_id = v_room.id;

            -- ホストが不在なら在席プレイヤーへ引き継ぐ
            if v_host_status is distinct from 'active' then

                select id
                into v_new_host_id
                from public.room_players
                where room_id = v_room.id
                  and presence_status = 'active'
                order by random()
                limit 1;

                update public.game_rooms
                set host_player_id = v_new_host_id
                where id = v_room.id;

                v_transferred_count := v_transferred_count + 1;
            end if;

        end if;

    end loop;

    return jsonb_build_object(
        'success', true,
        'marked_absent', v_total_marked,
        'host_transfers', v_transferred_count,
        'deleted_rooms', v_deleted_count
    );
end;
$function$
;
notify pgrst,'reload schema';
commit;
