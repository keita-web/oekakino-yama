const cfg = window.APP_CONFIG;
const $ = id => document.getElementById(id);
const STORAGE_KEY = "oekakino-yama-session";

let session = null;
let roomState = null;
let gameState = null;
let duelLobbyData = null;
let duelLobbyDataKey = '';
let lastHeartbeat = 0;
let pollBusy = false;
let gamePollBusy = false;
let gamePollPromise = null;
let gameEpoch = 0;
let deckItems = [];
let deckTaxonomy = {};
let sharedDeckDefinitions = [];
let sharedDeckAssignments = [];
const deckTools = DeckTools.mount($("deck-tools"), () => deckItems, () => deckTaxonomy, renderDeck);
let selectedCardIds = new Set();
let lastGamePhase = null;
let lastRenderedGame = '';
let selectedClueNumber = "0";

function checkConfig() {
  if (!cfg?.SUPABASE_URL || !cfg?.SUPABASE_ANON_KEY) {
    throw new Error("config.jsのSupabase設定を確認してください。");
  }
}

function isDuelRequest(action, body = {}) {
  const mode = roomState?.room ? roomState.room.mode : (roomState?.mode || gameState?.mode);
  if (['lobby-data', 'select-deck'].includes(action)) return true;
  return (action === 'start-game' && ['drawing_duel', 'drawing_duel_cpu'].includes(body.mode)) || (mode === 'drawing_duel' && ['get-game-state','game-action','continue-round','lobby'].includes(action));
}
function apiUrl(action, duel = false) {
  return `${cfg.SUPABASE_URL}/functions/v1/${duel ? 'duel-api' : 'game-api'}/${action}`;
}

async function api(action, body = {}, token = null) {
  const duel = isDuelRequest(action, body);
  if (duel && !['get-game-state', 'lobby-data'].includes(action)) body = { ...body, operation_id: body.operation_id || crypto.randomUUID() };
  const headers = {
    "Content-Type": "application/json",
    apikey: cfg.SUPABASE_ANON_KEY,
    Authorization: `Bearer ${cfg.SUPABASE_ANON_KEY}`
  };
  if (token) headers["x-player-token"] = token;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let response;
  try {
    response = await fetch(apiUrl(action, duel), { method: "POST", headers, body: JSON.stringify(body), signal: controller.signal });
  } catch (error) {
    if (error.name === "AbortError") throw new Error("通信がタイムアウトしました。再読み込みで進行中のゲームに戻れます。");
    throw error;
  } finally { clearTimeout(timeout); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(errorText(data.error));
  if (duel && action === 'start-game' && roomState) {
    if (roomState.room) roomState.room.mode = 'drawing_duel'; else roomState.mode = 'drawing_duel';
  }
  return data;
}

function errorText(code) {
  const messages = {
    DUEL_SURRENDER_FIRST: '対戦中は中央の降参ボタンで試合を終了してから退出してください。',
    ROOM_NOT_FOUND: "部屋が見つかりません。コードを確認してください。",
    ROOM_ALREADY_STARTED: "この部屋ではすでにゲームが始まっています。",
    INVALID_ROOM_CODE: "部屋コードは6桁の数字で入力してください。",
    INVALID_DISPLAY_NAME: "名前は1〜30文字で入力してください。",
    INVALID_PLAYER_TOKEN: "プレイヤー認証に失敗しました。部屋に入り直してください。",
    HOST_ONLY: "この操作ができるのはホストだけです。",
    SOLO_REQUIRES_ONE_PLAYER: "ソロモードは部屋に1人だけいるときに選べます。",
    NOT_ENOUGH_PLAYERS: "このモードを始めるにはプレイヤーが足りません。",
    NOT_ENOUGH_CARDS: "デッキの画像が足りません。",
    GAME_ALREADY_STARTED: "この部屋ではすでにゲームが始まっています。",
    GAME_NOT_STARTED: "まだゲームは始まっていません。",
    ROUND_NOT_ENDED: "現在のラウンドはまだ終了していません。",
    DUEL_DECK_EMPTY: "選択したデッキのカードがなくなりました。デッキの枚数を確認してください。",
    DECK_SELECTION_ONLY_FOR_DUEL: "デッキ選択はお絵描きデュエルでのみ使用できます。",
    DECK_SELECTION_LOCKED: "試合中はデッキを変更できません。",
    INVALID_DECK: "選択できないデッキです。",
    NO_CPU_DECKS: "CPU対戦に使用できるデッキがありません。先にカードが登録されたデッキを作成してください。",
    NOT_ENOUGH_PLAYERS: "次のラウンドに必要なプレイヤーが足りません。",
    INVALID_GAME_PHASE: "現在のゲーム段階では実行できません。",
    ALREADY_CONFIRMED: "すでに交換の選択を確定しています。",
    SELECT_EXACTLY_ONE_CARD: "交換するカードを1枚だけ選択してください。",
    CARD_NOT_IN_HAND: "そのカードは手札にありません。",
    ROLE_ALREADY_SUBMITTED: "役はすでに提出済みです。",
    INVALID_ROLE_NAME: "役名を入力してください（40文字以内）。",
    SELECT_ONE_TO_FIVE_CARDS: "役に使うカードを1〜5枚選択してください。",
    CARD_NOT_AVAILABLE: "選択したカードを使用できません。",
    INVALID_WINNER: "勝者の選択が正しくありません。",
    NOT_YOUR_TURN: "現在はあなたの手番ではありません。",
    INVALID_CLUE: "ヒントを入力してください。",
    INVALID_CLUE_NUMBER: "ヒントの数字が正しくありません。",
    CARD_ALREADY_REVEALED: "そのカードはすでに公開されています。",
    SELECT_EXACTLY_ONE_CARD: "交換するカードを1枚だけ選択してください。",
    CARD_NOT_AVAILABLE: "そのカードは選択できません。",
    SELECT_ONE_TO_FIVE_CARDS: "役に使うカードを1〜5枚選択してください。",
    INVALID_GAME_PHASE: "現在の段階ではその操作はできません。"
  };
  return messages[code] || code || "通信に失敗しました。";
}

function publicUrl(path) {
  return `${cfg.SUPABASE_URL}/storage/v1/object/public/deck-images/${path}`;
}

async function loadDeck() {
  const response = await fetch(
    `${cfg.SUPABASE_URL}/rest/v1/card_catalog?select=*&order=created_at.asc`,
    { headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: `Bearer ${cfg.SUPABASE_ANON_KEY}` } }
  );
  if (!response.ok) throw new Error("共有デッキを読み込めませんでした。");
  deckItems = await response.json();
  // card_catalog intentionally stays focused on catalog metadata. Load public duel
  // settings separately so card details outside a battle show the same AT/DF/HP
  // and all four ability slots that the battle engine uses.
  try {
    const settingsResponse = await fetch(`${cfg.SUPABASE_URL}/rest/v1/card_duel_settings?select=*`, { headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: `Bearer ${cfg.SUPABASE_ANON_KEY}` }, cache: 'no-store' });
    if (settingsResponse.ok) {
      const settings = new Map((await settingsResponse.json()).map(row => [row.card_id, row]));
      for (const card of deckItems) {
        const row = settings.get(card.id) || {};
        card.duel_at = row.attack ?? 5; card.duel_df = row.defense ?? 5; card.duel_hp = row.hp ?? 5;
        card.duel_ability = row.ability ?? card.duel_ability ?? null;
        card.duel_ability2 = row.ability2 ?? card.duel_ability2 ?? null;
        card.duel_ability3 = row.ability3 ?? null; card.duel_ability4 = row.ability4 ?? null;
        card.duel_description = row.description ?? '';
      }
    }
  } catch { /* Catalog browsing remains available if duel settings cannot be fetched. */ }
  const tables = [['group','card_groups','sort_order'],['attribute','card_attributes','name'],['genre','card_genres','name'],['race','card_races','sort_order']];
  await Promise.all(tables.map(async ([kind, table, order]) => {
    try {
      const r = await fetch(`${cfg.SUPABASE_URL}/rest/v1/${table}?select=*&order=${order}.asc`, { headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: `Bearer ${cfg.SUPABASE_ANON_KEY}` } });
      if (r.ok) deckTaxonomy[kind] = await r.json();
    } catch { /* Card-based counts remain available while taxonomy reloads. */ }
  }));
  const readPublic = async (table, order) => {
    try {
      const r = await fetch(`${cfg.SUPABASE_URL}/rest/v1/${table}?select=*&order=${order}.asc`, { headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: `Bearer ${cfg.SUPABASE_ANON_KEY}` } });
      return r.ok ? await r.json() : [];
    } catch { return []; }
  };
  [sharedDeckDefinitions, sharedDeckAssignments] = await Promise.all([readPublic('card_decks', 'name'), readPublic('card_deck_assignments', 'deck_id')]);
  renderSharedDecks();
  renderDeck(); deckTools.refresh();
}
function renderSharedDecks() {
  const root = $('shared-decks');
  if (!root) return;
  root.replaceChildren();
  if (!sharedDeckDefinitions.length) return;
  root.append(Object.assign(document.createElement('h3'), { textContent: '登録デッキ' }));
  const list = document.createElement('div'); list.className = 'shared-deck-buttons';
  for (const deck of sharedDeckDefinitions) {
    const quantities = new Map(sharedDeckAssignments.filter(row => row.deck_id === deck.id).map(row => [row.card_id, Number(row.quantity || 1)]));
    const total = [...quantities.values()].reduce((sum, value) => sum + value, 0);
    const button = document.createElement('button'); button.type = 'button'; button.className = 'secondary shared-deck-detail-button';
    button.textContent = `デッキ詳細：${deck.name}（${total}枚）`;
    button.onclick = () => {
      const cards = deckItems.filter(card => quantities.has(card.id));
      DeckView.showDeckDetail(deck, DeckTools.order(cards, deckTools.mode), quantities, publicUrl, deckTaxonomy.race || []);
    };
    list.append(button);
  }
  root.append(list);
}
function renderDeck() {
  const cards = DeckTools.order(deckItems, deckTools.mode);
  $("deck-count").textContent = `登録画像：${cards.length}枚`;
  $("deck").replaceChildren();
  cards.forEach(card => {
    const tile = document.createElement("article");
    tile.className = "tile";
    CardUI.decorate(tile, card);
    const image = CardUI.image(card, publicUrl(card.storage_path));
    const name = document.createElement("div");
    name.className = "tile-name";
    name.textContent = CardUI.name(card);
    const foot = document.createElement('div'); foot.className = 'tile-foot';
    foot.append(name);
    const detail = document.createElement('button'); detail.type = 'button'; detail.className = 'secondary card-detail-open'; detail.textContent = 'カード詳細';
    detail.onclick = () => DeckView.showCardDetail(card, publicUrl(card.storage_path), deckTaxonomy.race || []);
    foot.append(detail);
    tile.append(image, foot);
    $("deck").append(tile);
  });
  $("deck-empty").hidden = cards.length > 0;
}

function saveSession() {
  if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  else localStorage.removeItem(STORAGE_KEY);
}

function showRoom(show) {
  $("entry").hidden = show;
  $("room").hidden = !show;
}

function renderDuelDeckSelector() {
  const section = $('duel-deck-selector');
  if (!section) return;
  const isDuel = gameState?.mode === 'drawing_duel';
  if (gameState && !isDuel) { section.hidden = true; return; }
  section.hidden = false;
  const select = $('duel-deck-choice');
  const status = $('duel-deck-status');
  const data = duelLobbyData;
  select.replaceChildren();
  const defaultOption = document.createElement('option');
  defaultOption.value = ''; defaultOption.textContent = '未選択（全カード）'; select.append(defaultOption);
  for (const deck of (data?.decks || [])) {
    const option = document.createElement('option');
    option.value = deck.id; option.textContent = `${deck.name}（${deck.cards.length}枚）`;
    select.append(option);
  }
  select.value = data?.my_deck_id || '';
  const active = isDuel && gameState.phase !== 'ended';
  select.disabled = active || !data;
  status.textContent = !data
    ? 'デッキ情報を取得できません。必要なデータベース更新が適用されているか確認してください。'
    : active
      ? '試合中は変更できません。変更は次の試合から反映されます。'
      : data.decks.length
        ? '選択したデッキは自分専用の山札として扱われ、同じカードは試合中に重複して引きません。'
        : '選択できるデッキがありません。管理者がデッキを作成すると表示されます。';
  select.onchange = async () => {
    select.disabled = true;
    try {
      await api('select-deck', { room_code: session.room_code, deck_id: select.value || null }, session.player_token);
      duelLobbyData = null;
      await refreshRoom();
    } catch (error) {
      status.textContent = error.message;
      renderDuelDeckSelector();
    }
  };
}
function renderPlayers() {
  const activeDuel=gameState?.mode==='drawing_duel'&&gameState.phase!=='ended';
  $('leave-room').disabled=activeDuel;
  $('leave-room').title=activeDuel?'試合中は中央の降参ボタンで試合を終了してください。':'';
  const players = roomState?.players || [];
  $("players").replaceChildren();
  players.forEach(player => {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${player.display_name}　勝利数 ${player.wins ?? 0}`;
    const tags = [];
    if (player.is_host) tags.push("ホスト");
    if (player.presence_status === "absent") tags.push("離席中");
    const selectedDeckId = duelLobbyData?.selections?.[player.id];
    const selectedDeck = duelLobbyData?.decks?.find(deck => deck.id === selectedDeckId);
    if (selectedDeck) tags.push(`デッキ：${selectedDeck.name}`);
    if (roomState?.status === "playing" && gameState) {
      const gamePlayer = gameState.players?.find(p => p.id === player.id);
      if (["solo_poker", "hand_poker", "table_poker"].includes(gameState.mode)) {
        if (gameState.phase === "exchange") tags.push(gameState.exchange_status?.[player.id] ? "交換済み" : "未交換");
        if (["role_creation", "reveal_ready", "reveal", "round_end"].includes(gameState.phase)) {
          const submitted = (gameState.role_submission_ids || []).includes(player.id) || (gameState.phase === "role_creation" && player.id === gameState.my_player_id && gameState.my_role_submitted);
          tags.push(submitted ? "役決定済み" : "役未決定");
        }
      }
      if (gameState.mode === "codenames" && gamePlayer?.team) tags.push(`${gamePlayer.team === "red" ? "赤" : "青"}${gamePlayer.role === "spy_master" ? "・スパイマスター" : gamePlayer.role === "departed" ? "・参加対象外" : "・オペレーター"}`);
    }
    if (tags.length) {
      const small = document.createElement("small");
      small.textContent = tags.join(" / ");
      li.append(label, small);
    } else li.append(label);
    $("players").append(li);
  });
  if (gameState?.cpu_match && gameState.cpu_deck_name) {
    const cpu = document.createElement('li');
    const label = document.createElement('span'); label.textContent = 'CPU（ふつう）';
    const deck = document.createElement('small'); deck.textContent = `デッキ：${gameState.cpu_deck_name}`;
    cpu.append(label, deck); $('players').append(cpu);
  }

  const mine = players.find(p => p.id === roomState.my_player_id);
  if (document.activeElement !== $("rename-name")) $("rename-name").value = mine?.display_name || "";
  const isHost = !!mine?.is_host;
  updateDuelLimitVisibility();
  // Show host controls for the host whenever the room is not currently playing.
  // Some existing room deployments may return a waiting/open status instead of "lobby".
  $("host-controls").hidden = !isHost || !!gameState;
  const option = value => $("mode").querySelector(`[value="${value}"]`);
  option("solo_poker").disabled = players.length !== 1;
  option("drawing_duel").disabled = players.length !== 2;
  option("drawing_duel_cpu").disabled = players.length !== 1;
  const mode = $("mode").value;
  const exact = {drawing_duel:2, drawing_duel_cpu:1, solo_poker:1}[mode];
  const minimum = exact ?? (mode === "hand_poker" ? 2 : mode === "table_poker" ? 3 : 4);
  const count = mode === "drawing_duel" || mode === "drawing_duel_cpu"
    ? players.length : players.filter(p => p.presence_status === "active").length;
  $("start-game").disabled = !isHost || (exact !== undefined && players.length !== exact) || count < minimum;
  const notes = {
    drawing_duel:"デュエルは部屋にちょうど2人いるときに開始できます。",
    drawing_duel_cpu:"部屋に1人のとき、CPU（ふつう）と対戦できます。",
    solo_poker:"ソロは部屋に1人だけのときに開始できます。"
  };
  $("minimum-note").textContent = notes[mode] ?? `開始に必要な人数：${minimum}人`;
  $("room-message").textContent = gameState
    ? "ゲーム進行中です。"
    : roomState.end_reason === "team_insufficient_players"
      ? "コードネームはチームの人数が足りなくなったため終了しました。モード選択に戻りました。"
      : isHost ? "モードを選んでゲームを開始してください。" : "ホストがゲームを開始するまでお待ちください。";
  renderDuelDeckSelector();
}

function makeCard(card, className = "draw-card") {
  const el = document.createElement("article");
  el.className = className;
  CardUI.decorate(el, card);
  const image = CardUI.image(card, publicUrl(card.storage_path));
  const caption = document.createElement("div");
  caption.className = "caption";
  caption.textContent = CardUI.name(card);
  el.append(image, caption);
  return el;
}

function selectableCard(card, selected, onClick) {
  const el = makeCard(card, "draw-card card-selectable");
  el.tabIndex = 0; el.setAttribute("role", "button"); el.setAttribute("aria-pressed", String(selected));
  el.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } });
  if (selected) el.classList.add("is-selected");
  el.addEventListener("click", onClick);
  return el;
}

function updateSelectionNote() {
  const count = selectedCardIds.size;
  const phase = gameState?.phase;
  if (phase === "exchange") $("selection-note").textContent = `交換するカードを1枚選択（選択中：${count}枚）`;
  else if (phase === "role_creation") $("selection-note").textContent = `役に使うカードを1〜5枚選択（選択中：${count}枚）`;
}

async function sendGameAction(action, payload = {}) {
  await api("game-action", { room_code: session.room_code, game_action: action, payload }, session.player_token);
  selectedCardIds.clear();
  await refreshRoom();
}

function renderGame() {
  if (gameState?.mode === 'drawing_duel') {
    $("game").hidden = true;
    DuelUI.render(gameState, {
      action: async (action, payload) => { await api('game-action', {room_code:session.room_code, game_action:action, payload, revision:gameState.revision}, session.player_token); await refreshRoom(); },
      continue: async () => {
        try { await api('continue-round',{room_code:session.room_code},session.player_token); await refreshRoom(); }
        catch(e) {
          await refreshRoom().catch(()=>{});
          if (String(e.message).includes('STALE_REVISION') && gameState?.phase==='ended' && !(gameState.ready_players||[]).includes(gameState.my_player_id)) {
            try { await api('continue-round',{room_code:session.room_code},session.player_token); await refreshRoom(); }
            catch(retryError) { alert(retryError.message); }
          } else alert(e.message);
        }
      },
      lobby: async () => { if (!confirm('累計勝利数を保持してロビーに戻りますか？')) return; try { await api('lobby',{room_code:session.room_code},session.player_token); gameState=null; DuelUI.hide(); await refreshRoom(); } catch(e) { alert(e.message); } }
    });
    return;
  }
  DuelUI.hide();
  if (!gameState) { lastRenderedGame = ''; return; }
  const signature = JSON.stringify([gameState, roomState?.players, roomState?.my_player_id]);
  if (!$("game").hidden && signature === lastRenderedGame) return;
  lastRenderedGame = signature;
  const enteringGame = $("game").hidden;
  $("game").hidden = false;
  if (lastGamePhase !== gameState.phase) { selectedCardIds.clear(); lastGamePhase = gameState.phase; }
  const titles = { solo_poker: "お絵描きハンドポーカー（ソロ）", hand_poker: "お絵描きハンドポーカー（マルチ）", table_poker: "お絵描きテーブルポーカー", codenames: "お絵描きコードネーム" };
  $("game-title").textContent = titles[gameState.mode] || "ゲーム";
  $("game-phase").textContent = ({ exchange: "交換", role_creation: "役の作成", reveal_ready: "公開待ち", reveal: "役の公開", clue: "ヒント", guess: "回答", round_end: "ラウンド終了" })[gameState.phase] || gameState.phase;
  const mine = gameState.my_role;
  $("codenames-hint").hidden = gameState.mode !== "codenames";
  $("codenames-hint").textContent = gameState.mode === "codenames"
    ? `${gameState.turn_team === "red" ? "赤" : "青"}チームのヒント：${gameState.clue ? `${gameState.clue}（${gameState.clue_number}）` : "入力待ち"}` : "";
  $("my-role").textContent = mine
    ? `${mine.team === "red" ? "赤チーム" : "青チーム"} / ${mine.role === "spy_master" ? "スパイマスター" : mine.role === "departed" ? "現在のゲームには参加できません" : "オペレーター"}`
    : "";
  const teamRoster = $("team-roster");
  teamRoster.hidden = gameState.mode !== "codenames";
  teamRoster.replaceChildren();
  if (gameState.mode === "codenames") {
    for (const team of ["red", "blue"]) {
      const group = document.createElement("section");
      group.className = `team-roster-group team-${team}`;
      const heading = document.createElement("h4");
      heading.textContent = team === "red" ? "赤チーム" : "青チーム";
      const list = document.createElement("ul");
      const members = (gameState.players || []).filter(player => player.team === team);
      heading.textContent += `（${members.length}人）`;
      members.forEach(player => {
        const item = document.createElement("li");
        const roleLabel = player.role === "spy_master" ? "スパイマスター"
          : player.role === "departed" ? "参加対象外" : "オペレーター";
        item.textContent = `${player.display_name} — ${roleLabel}${player.presence_status === "absent" ? "（離席中）" : ""}`;
        list.append(item);
      });
      group.append(heading, list);
      teamRoster.append(group);
    }
  }
  $("my-hand").replaceChildren();
  const canSelectHand = (gameState.phase === "exchange" && !gameState.my_exchange_status) || (gameState.phase === "role_creation" && !gameState.my_role_submitted);
  (gameState.my_hand || []).forEach(card => {
    const tile = canSelectHand ? selectableCard(card, selectedCardIds.has(card.id), () => toggleCard(card.id)) : makeCard(card);
    $("my-hand").append(tile);
  });
  $("private-title").hidden = gameState.mode === "codenames";
  $("community-section").hidden = gameState.mode !== "table_poker";
  $("community").replaceChildren();
  (gameState.community || []).forEach(card => {
    const tile = gameState.phase === "role_creation" && !gameState.my_role_submitted ? selectableCard(card, selectedCardIds.has(card.id), () => toggleCard(card.id)) : makeCard(card);
    $("community").append(tile);
  });
  $("board-section").hidden = gameState.mode !== "codenames";
  $("board").replaceChildren();
  const isMyTurn = mine?.role === "operative" && mine?.team === gameState.turn_team && gameState.phase === "guess";
  (gameState.board || []).forEach((card, i) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "board-card";
    const hiddenMapColor = Array.isArray(gameState.map) ? gameState.map[i] : null;
    if (card.revealed_color) tile.classList.add(`revealed-${card.revealed_color}`, "is-acquired");
    else if (hiddenMapColor) tile.classList.add(`map-${hiddenMapColor}`);
    tile.disabled = !!card.revealed_color || !isMyTurn;
    const img = document.createElement("img"); img.src = publicUrl(card.storage_path); img.alt = CardUI.name(card);
    const caption = document.createElement("span"); caption.className = "caption"; caption.textContent = CardUI.name(card);
    const number = document.createElement("span"); number.className = "board-number"; number.textContent = String(i + 1);
    tile.append(img, caption, number);
    CardUI.attribute(tile, card);
    if (card.revealed_color) {
      const badge = document.createElement("span"); badge.className = "acquired-badge"; badge.textContent = "✓ 取得済";
      tile.append(badge);
    }
    tile.setAttribute("aria-label", `${i + 1}番 ${CardUI.name(card)}${card.revealed_color ? "・取得済み" : "・未取得"}`);
    if (isMyTurn && !card.revealed_color) tile.addEventListener("click", async () => {
      if (!await askConfirmation("このカードを選択しますか？", "選択したカードを確定します。", "決定", card)) return;
      try { await sendGameAction("guess", { board_index: i }); }
      catch (e) { alert(e.message); }
    });
    $("board").append(tile);
  });
  const teamNames = { red: "赤", blue: "青", yellow: "黄色", black: "黒" };
  const acquired = (gameState.board || []).map((card, i) => ({ card, i })).filter(({ card }) => card.revealed_color);
  $("acquired-empty").hidden = acquired.length > 0;
  $("acquired-cards").replaceChildren();
  for (const { card, i } of acquired) {
    const item = document.createElement("li"); item.className = `revealed-${card.revealed_color}`;
    item.textContent = `${i + 1}番 ${CardUI.name(card)}（${teamNames[card.revealed_color]}）`;
    $("acquired-cards").append(item);
  }
  $("map").hidden = !Array.isArray(gameState.map);
  $("map").replaceChildren();
  if (Array.isArray(gameState.map)) {
    gameState.map.forEach((color, i) => {
      const cell = document.createElement("span"); cell.className = `map-cell revealed-${color}`;
      const taken = !!gameState.board?.[i]?.revealed_color;
      if (taken) cell.classList.add("is-acquired");
      cell.textContent = `${i + 1} ${teamNames[color]}${taken ? " ✓取得済" : ""}`; $("map").append(cell);
    });
    $("map-note").textContent = "スパイマスター用マップ。✓は取得済みのカードです。秘密の色はオペレーターには表示されません。";
  } else $("map-note").textContent = gameState.mode === "codenames" ? "マップはスパイマスターだけに表示されます。" : "";

  const isHost = !!roomState?.players?.find(p => p.id === roomState.my_player_id)?.is_host;
  const ended = gameState.phase === "round_end";
  $("round-end-panel").hidden = !ended;
  $("solo-reset").hidden = gameState.mode !== "solo_poker" || ended || !isHost;
  const availability = gameState.round_availability;
  $("continue-round").disabled = !availability?.can_continue;
  $("exchange-card").disabled = gameState.remaining_deck_count === 0;
  $("reveal-roles").textContent = gameState.mode === "solo_poker" ? "役を公開する" : "全員の役を公開する";
  $("round-host-controls").hidden = !ended || !isHost;
  if (ended) {
    const winnerIds = gameState.round_winner_ids || [];
    const winnerNames = (roomState?.players || []).filter(p => winnerIds.includes(p.id)).map(p => p.display_name);
    $("round-result").textContent = gameState.mode === "solo_poker" ? "役が完成しました。次のラウンドでも高得点を目指そう！" : gameState.mode === "codenames"
      ? `${gameState.round_winner_team === "red" ? "赤チーム" : "青チーム"}の勝利！ ${winnerNames.join("、")} に1勝を加算しました。`
      : `${winnerNames[0] || "勝者"} の勝利！勝利数に1を加算しました。`;
    $("round-end-note").textContent = isHost && !availability?.can_continue
      ? (availability?.reason === "NOT_ENOUGH_PLAYERS" ? "次ラウンドに必要な人数が足りません。リセットしてロビーに戻れます。" : "次ラウンドに必要なカードが足りません。リセットして遊び直せます。") : isHost ? "次のラウンドに進むか、勝利数を含めてリセットできます。" : "ホストが次の操作を選ぶまでお待ちください。";
  }

  const poker = gameState.mode !== "codenames";
  $("poker-controls").hidden = !poker || ended || ["reveal_ready", "reveal"].includes(gameState.phase);
  $("exchange-actions").hidden = gameState.phase !== "exchange" || !!gameState.my_exchange_status;
  $("role-actions").hidden = gameState.phase !== "role_creation" || gameState.my_role_submitted;
  if (gameState.phase === "exchange" && gameState.my_exchange_status) $("selection-note").textContent = "交換の選択は確定済みです。他のプレイヤーを待っています。";
  else if (gameState.phase === "role_creation" && gameState.my_role_submitted) $("selection-note").textContent = "役を提出済みです。他のプレイヤーを待っています。";
  else updateSelectionNote();

  const revealReady = gameState.phase === "reveal_ready";
  const revealed = gameState.phase === "reveal" || (poker && ended);
  $("reveal-section").hidden = !revealReady && !revealed;
  $("reveal-wait").hidden = !revealReady;
  $("reveal-wait").textContent = "全員の役が提出されました。ホストが公開するまでお待ちください。";
  $("reveal-roles").hidden = !(revealReady && isHost);
  $("winner-controls").hidden = !revealed || ended || gameState.mode === "solo_poker" || !isHost;
  $("role-reveals").replaceChildren();
  if (revealed) {
    const submissions = gameState.role_submissions || {};
    Object.entries(submissions).forEach(([playerId, submission]) => {
      const player = roomState.players.find(p => p.id === playerId);
      const wrap = document.createElement("div"); wrap.className = "role-reveal";
      const heading = document.createElement("h4"); heading.textContent = `${player?.display_name || "プレイヤー"}：${submission.role_name}`;
      const grid = document.createElement("div"); grid.className = "draw-grid";
      (submission.cards || []).forEach(card => grid.append(makeCard(card)));
      const score = document.createElement("p"); score.className = "score-result";
      const detail = submission.score;
      score.textContent = detail ? `${Number(detail.total).toLocaleString("ja-JP")}点　（${detail.group_total} × ${detail.card_multiplier} × ${detail.group_multiplier} × ${detail.attribute_multiplier}）` : "得点を取得できませんでした。";
      wrap.append(heading, score, grid); $("role-reveals").append(wrap);
    });
    // 定期的なゲーム状態の更新で選択肢を再構築しても、
    // ホストが選んだプレイヤーを維持する（先頭に戻るのを防ぐ）。
    const winnerSelect = $("winner-player");
    const previouslySelectedWinner = winnerSelect.value;
    winnerSelect.replaceChildren();
    Object.keys(submissions).forEach(id => {
      const player = roomState.players.find(p => p.id === id);
      const option = document.createElement("option"); option.value = id; option.textContent = player?.display_name || id;
      winnerSelect.append(option);
    });
    if ([...winnerSelect.options].some(option => option.value === previouslySelectedWinner)) {
      winnerSelect.value = previouslySelectedWinner;
    }
    $("reveal-note").textContent = ended ? "得点はグループ合計 × 使用枚数倍率 × 特別倍率 × 属性倍率です。" : isHost ? "得点を参考に、勝者を1人選んでください。" : "ホストが勝者を選ぶまでお待ちください。";
  } else if (revealReady) {
    $("reveal-note").textContent = isHost ? "全員の提出が完了しました。役を公開してください。" : "全員の提出が完了しました。ホストが役を公開するのを待っています。";
  }

  $("codenames-controls").hidden = gameState.mode !== "codenames" || ended;
  const isSpyTurn = mine?.role === "spy_master" && mine?.team === gameState.turn_team && gameState.phase === "clue";
  $("clue-controls").hidden = !isSpyTurn;
  const clueNumberSelect = $("clue-number");
  const numberToKeep = clueNumberSelect.value || selectedClueNumber;
  clueNumberSelect.replaceChildren();
  const max = mine?.team === "red" ? 9 : 8;
  for (let n = 0; n <= max; n++) { const o = document.createElement("option"); o.value = String(n); o.textContent = String(n); clueNumberSelect.append(o); }
  const inf = document.createElement("option"); inf.value = "∞"; inf.textContent = "∞"; clueNumberSelect.append(inf);
  selectedClueNumber = [...clueNumberSelect.options].some(option => option.value === numberToKeep) ? numberToKeep : "0";
  clueNumberSelect.value = selectedClueNumber;
  $("guess-controls").hidden = !isMyTurn;
  $("turn-note").textContent = isMyTurn ? `${gameState.turn_team === "red" ? "赤" : "青"}チームの手番：${gameState.clue}（${gameState.clue_number}）` : `現在の手番：${gameState.turn_team === "red" ? "赤" : "青"}チーム`;
  $("game-message").textContent = gameState.mode === "codenames" && !ended && gameState.clue
    ? `${gameState.turn_team === "red" ? "赤" : "青"}チームのヒント：${gameState.clue}（${gameState.clue_number}）／選択済み ${gameState.guess_count || 0}枚${gameState.bonus_available ? "・ボーナス選択" : ""}` : ended ? "ラウンドが終了しました。" : poker ? "カードを選び、画面の案内に従って進めてください。" : "スパイマスターがヒントを出し、オペレーターがカードを選択します。";
  if (enteringGame) {
    $("game-title").tabIndex = -1;
    $("game-title").focus({ preventScroll: true });
    $("game").scrollIntoView({ block: "start", behavior: "smooth" });
  }
}

function toggleCard(cardId) {
  const limit = gameState.phase === "exchange" ? 1 : 5;
  if (selectedCardIds.has(cardId)) selectedCardIds.delete(cardId);
  else if (selectedCardIds.size < limit) selectedCardIds.add(cardId);
  else return;
  renderSelectableCards();
  updateSelectionNote();
}

function renderSelectableCards() {
  [$("my-hand"), $("community")].forEach(container => {
    [...container.children].forEach((tile, i) => {
      const card = container === $("my-hand") ? (gameState.my_hand || [])[i] : (gameState.community || [])[i];
      if (!card) return;
      tile.classList.toggle("is-selected", selectedCardIds.has(card.id));
      if (tile.hasAttribute("aria-pressed")) tile.setAttribute("aria-pressed", String(selectedCardIds.has(card.id)));
    });
  });
}

async function refreshGameState(showErrors = false, force = false) {
  if (!session) return;
  if (gamePollPromise) {
    await gamePollPromise;
    if (!force || !session) return;
  }
  const activeSession = session;
  const epoch = gameEpoch;
  gamePollBusy = true;
  gamePollPromise = (async () => {
    try {
      const game = await api("get-game-state", { room_code: activeSession.room_code }, activeSession.player_token);
      if (session !== activeSession || epoch !== gameEpoch) return;
      gameState = game.game_state;
      if (!roomState) roomState = { players: gameState.players, my_player_id: gameState.my_player_id, status: "playing" };
      showRoom(true); $("room-code-label").textContent = `部屋コード：${activeSession.room_code}`;
      renderPlayers(); renderGame();
    } catch (gameError) {
      if (session !== activeSession || epoch !== gameEpoch) return;
      if (gameError.message === "まだゲームは始まっていません。" || gameError.message === "GAME_NOT_STARTED") {
        gameState = null; DuelUI.hide(); $("game").hidden = true; if (roomState) renderPlayers();
      } else if (showErrors) $("room-message").textContent = gameError.message;
    }
  })();
  try { await gamePollPromise; } finally { gamePollPromise = null; gamePollBusy = false; }
}

async function refreshRoom() {
  if (!session || pollBusy) return;
  pollBusy = true;
  try {
    const data = await api("get-room", { room_code: session.room_code }, session.player_token);
    roomState = data.room_state;
    showRoom(true);
    $("room-code-label").textContent = `部屋コード：${session.room_code}`;
    const roomMode = roomState?.room ? roomState.room.mode : roomState?.mode;
    const lobbyKey = `${roomMode || ''}:${roomState?.status || ''}:${gameState?.phase || ''}`;
    if (!duelLobbyData || lobbyKey !== duelLobbyDataKey) {
      try { duelLobbyData = await api('lobby-data', { room_code: session.room_code }, session.player_token); }
      catch { duelLobbyData = null; }
      duelLobbyDataKey = lobbyKey;
    }
    renderPlayers();

    const now = Date.now();
    if (now - lastHeartbeat > 20000) {
      try { await api("heartbeat", { room_code: session.room_code }, session.player_token); lastHeartbeat = now; }
      catch { /* A delayed heartbeat must not block the game screen. */ }
    }
    await refreshGameState(true);
  } catch (error) {
    $("room-message").textContent = error.message;
  } finally {
    pollBusy = false;
  }
}

async function enterRoom(action, body) {
  const name = $("display-name").value.trim();
  if (!name) throw new Error("プレイヤー名を入力してください。");
  const data = await api(action, { ...body, display_name: name });
  const room = data.room;
  session = {
    room_code: room.room_code,
    player_token: data.player_token
  };
  saveSession();
  await refreshRoom();
}

$("create-room").addEventListener("click", async () => {
  try {
    $("create-room").disabled = true;
    await enterRoom("create-room", {});
  } catch (e) { alert(e.message); }
  finally { $("create-room").disabled = false; }
});

$("join-room").addEventListener("click", async () => {
  try {
    $("join-room").disabled = true;
    await enterRoom("join-room", { room_code: $("join-code").value.trim() });
  } catch (e) { alert(e.message); }
  finally { $("join-room").disabled = false; }
});

$("rename-player").addEventListener("click", async () => {
  try {
    await api("rename-player", {
      room_code: session.room_code,
      display_name: $("rename-name").value.trim()
    }, session.player_token);
    await refreshRoom();
  } catch (e) { alert(e.message); }
});


function updateDuelLimitVisibility() {
  const wrap = $("duel-limit-wrap");
  const mine = roomState?.players?.find(p => p.id === roomState?.my_player_id);
  if (wrap) wrap.hidden = !["drawing_duel","drawing_duel_cpu"].includes($("mode")?.value) || !mine?.is_host;
}
$("mode")?.addEventListener("change", updateDuelLimitVisibility);

$("start-game").addEventListener("click", async () => {
  try {
    if (!confirm("選択したモードでゲームを開始しますか？")) return;
    $("start-game").disabled = true;
    gameEpoch++;
    await api("start-game", {
      room_code: session.room_code,
      mode: $("mode").value,
      base_limit: Number($("duel-base-limit")?.value || 4)
    }, session.player_token);
    await refreshGameState(true, true);
    await refreshRoom();
  } catch (e) { alert(e.message); }
  finally { renderPlayers(); }
});

$("continue-round").addEventListener("click", async () => {
  try {
    $("continue-round").disabled = true;
    await api("continue-round", { room_code: session.room_code }, session.player_token);
    await refreshRoom();
  } catch (e) { alert(e.message); }
  finally { if (gameState) renderGame(); }
});

function askConfirmation(title, description, action = "決定", card = null) {
  const dialog = $("confirm-dialog");
  if (dialog.open) return Promise.resolve(false);
  $("confirm-title").textContent = title; $("confirm-description").textContent = description;
  $("confirm-ok").textContent = action; $("confirm-card").replaceChildren();
  if (card) $("confirm-card").append(makeCard(card));
  return new Promise(resolve => {
    let accepted = false;
    $("confirm-ok").onclick = () => { accepted = true; dialog.close(); };
    $("confirm-cancel").onclick = () => dialog.close();
    dialog.addEventListener("close", () => resolve(accepted), { once: true });
    dialog.showModal();
  });
}
async function resetGame() {
  if (!await askConfirmation("ゲームをリセットしますか？", "現在のゲーム進行状況と手札が初期化され、全員の勝利数も0に戻ります。この操作は取り消せません。", "リセット")) return;
  try {
    await api("reset-game", { room_code: session.room_code }, session.player_token);
    selectedCardIds.clear(); lastGamePhase = null;
    await refreshRoom();
  } catch (e) { alert(e.message); }
}
$("reset-game").addEventListener("click", resetGame);
$("solo-reset").addEventListener("click", resetGame);

$("exchange-card").addEventListener("click", async () => {
  if (!confirm("選択した1枚を交換しますか？交換は1回だけです。")) return;
  try { await sendGameAction("exchange", { card_ids: [...selectedCardIds] }); }
  catch (e) { alert(e.message); }
});
$("keep-cards").addEventListener("click", async () => {
  if (!confirm("カードを交換せず、このまま確定しますか？")) return;
  try { await sendGameAction("no_exchange"); } catch (e) { alert(e.message); }
});
$("submit-role").addEventListener("click", async () => {
  if (!confirm("この役とカードで提出しますか？提出後は変更できません。")) return;
  try { await sendGameAction("submit_role", { role_name: $("role-name").value.trim(), card_ids: [...selectedCardIds] }); }
  catch (e) { alert(e.message); }
});
$("reveal-roles").addEventListener("click", async () => {
  if (!confirm("全員の役カードを公開しますか？")) return;
  try { await sendGameAction("reveal_roles"); } catch (e) { alert(e.message); }
});
$("choose-winner").addEventListener("click", async () => {
  const option = $("winner-player").selectedOptions[0];
  if (!option || !confirm(`${option.textContent} を勝者にしますか？`)) return;
  try { await sendGameAction("choose_winner", { winner_player_id: option.value }); }
  catch (e) { alert(e.message); }
});
$("clue-number").addEventListener("change", () => {
  selectedClueNumber = $("clue-number").value;
});
$("send-clue").addEventListener("click", async () => {
  try {
    await api("game-action", {
      room_code: session.room_code,
      game_action: "set_clue",
      payload: { clue: $("clue-text").value.trim(), number: $("clue-number").value }
    }, session.player_token);
    selectedClueNumber = "0";
    $("clue-number").value = "0";
    $("clue-text").value = "";
    await refreshRoom();
  } catch (e) { alert(e.message); }
});
$("pass-turn").addEventListener("click", async () => {
  if (!confirm("パスして相手チームに手番を渡しますか？")) return;
  try { await sendGameAction("pass"); } catch (e) { alert(e.message); }
});

$("mode").addEventListener("change", renderPlayers);

$("leave-room").addEventListener("click", async () => {
  if(gameState?.mode==='drawing_duel'&&gameState.phase!=='ended'){alert('対戦中の降参は、退出ボタン近くの「降参」ボタンを使ってください。部屋には残れます。');return;}
  if (!confirm('この部屋から退出しますか？')) return;
  try {
    await api("leave-room", { room_code: session.room_code }, session.player_token);
    gameEpoch++;
    session = null;
    roomState = null;
    gameState = null;
    saveSession();
    showRoom(false);
    $("game").hidden = true; DuelUI.hide();
  } catch (e) { alert(e.message); }
});

(async () => {
  try {
    checkConfig();
    await loadDeck();
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      session = JSON.parse(saved);
      await refreshRoom();
    }
  } catch (error) {
    $("room-message").textContent = error.message;
  }
  if (!session) showRoom(false);
  // Refresh room/player information every 3 seconds.
  window.setInterval(() => {
    if (session && !pollBusy) refreshRoom();
  }, 3000);
  // Check the game session separately every 2 seconds so every participant
  // switches from the lobby as soon as the host starts the game.
  window.setInterval(() => {
    if (session && document.visibilityState === "visible" && !gamePollBusy) {
      refreshGameState(false);
    }
  }, 2000);
})();
