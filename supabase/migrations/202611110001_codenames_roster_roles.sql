-- Expose each Codenames player's actual role to the team roster.
-- The private map remains visible only to Spy Masters.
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
  select * into v_player from public.room_players
   where room_id = v_room.id and player_token_hash = p_token_hash and presence_status <> 'left';
  if not found then raise exception 'INVALID_PLAYER_TOKEN'; end if;
  select * into v_session from public.game_sessions where room_id = v_room.id;
  if not found then raise exception 'GAME_NOT_STARTED'; end if;
  v_role := v_session.state->'roles'->v_player.id::text;

  if v_session.mode = 'codenames' then
    for v_index in 0..24 loop
      v_card := v_session.state->'board'->v_index;
      v_revealed_color := v_session.state->'revealed'->>v_index::text;
      v_board := v_board || jsonb_build_array(v_card || jsonb_build_object('revealed_color', v_revealed_color));
    end loop;
  end if;

  return jsonb_build_object(
    'success', true, 'room_code', p_room_code, 'mode', v_session.mode,
    'phase', v_session.phase, 'revision', v_session.revision,
    'my_player_id', v_player.id, 'my_role', v_role,
    'my_hand', coalesce(v_session.state->'hands'->v_player.id::text, '[]'::jsonb),
    'community', case when v_session.mode = 'table_poker' then coalesce(v_session.state->'community', '[]'::jsonb) else null end,
    'board', case when v_session.mode = 'codenames' then v_board else null end,
    'map', case when v_session.mode = 'codenames' and v_role->>'role' = 'spy_master' then v_session.state->'map' else null end,
    'turn_team', v_session.state->'turn_team', 'first_team', v_session.state->'first_team',
    'clue', v_session.state->'clue', 'clue_number', v_session.state->'clue_number',
    'exchange_status', coalesce(v_session.state->'exchange_status', '{}'::jsonb),
    'role_submissions', coalesce(v_session.state->'role_submissions', '{}'::jsonb),
    'round_winner_ids', coalesce(v_session.state->'round_winner_ids', '[]'::jsonb),
    'round_winner_team', v_session.state->'round_winner_team',
    'round_end_reason', v_session.state->'round_end_reason',
    'players', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', rp.id, 'display_name', rp.display_name, 'wins', rp.wins,
      'presence_status', rp.presence_status, 'seat_order', rp.seat_order,
      'is_host', rp.id = v_room.host_player_id,
      'team', case when v_session.mode = 'codenames' then (v_session.state->'roles'->rp.id::text)->>'team' else null end,
      'role', case when v_session.mode = 'codenames' then (v_session.state->'roles'->rp.id::text)->>'role' else null end
    ) order by rp.seat_order), '[]'::jsonb)
    from public.room_players rp where rp.room_id = v_room.id and rp.presence_status <> 'left')
  );
end;
$$;


revoke all on function public.get_game_state(text, text) from public, anon, authenticated;
grant execute on function public.get_game_state(text, text) to service_role;
