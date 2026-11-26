const cfg = window.APP_CONFIG;
const $ = id => document.getElementById(id);
const token = decodeURIComponent(location.hash.slice(1));
let taxonomy = {};
let deckItems = [];
let deckDefinitions = [];
let deckAssignments = new Map();
let raceFilterIds = new Set();
let raceFilterMode = 'OR';
let includeNoRace = false;
const cardDrafts = new Map();
const removedCards = [];
const deckTools = DeckTools.mount($('deck-tools'), () => deckItems.map(item => ({ ...item, ...(cardDrafts.get(item.id) || {}) })), () => taxonomy, () => render(deckItems));
function addBottomCollapse(details) {
  if (!details || details.querySelector(':scope > .collapse-bottom')) return;
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'secondary collapse-bottom'; close.textContent = '仕舞う';
  close.addEventListener('click', () => { details.open = false; details.querySelector(':scope > summary')?.focus(); });
  details.append(close);
}
function checkConfig() {
  if (!cfg?.SUPABASE_URL || !cfg?.SUPABASE_ANON_KEY) throw Error('config.jsの設定を確認してください。');
  if (!token) throw Error('管理者キーがURLにありません。管理者用URLを確認してください。');
}
function publicUrl(path) { return `${cfg.SUPABASE_URL}/storage/v1/object/public/deck-images/${path}`; }
async function readTable(table, order) {
  const r = await fetch(`${cfg.SUPABASE_URL}/rest/v1/${table}?select=*&order=${order}`, { headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: `Bearer ${cfg.SUPABASE_ANON_KEY}` } });
  if (!r.ok) throw Error('分類データを読み込めません。新しいSQLの適用を確認してください。');
  return r.json();
}
async function adminRequest(method, body, headers = {}) {
  const r = await fetch(`${cfg.SUPABASE_URL}/functions/v1/admin-images`, { method, headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: `Bearer ${cfg.SUPABASE_ANON_KEY}`, 'x-admin-token': token, ...headers }, body });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(data.error || '操作に失敗しました。');
  return data;
}
const patch = body => adminRequest('PATCH', JSON.stringify(body), { 'Content-Type': 'application/json' });
async function perform(button, action, message = '保存しました。') {
  button.disabled = true;
  try { await action(); $('message').textContent = message; }
  catch (e) { $('message').textContent = e.message; }
  finally { button.disabled = false; }
}
function renderDeckManagement() {
  const root = $('deck-management'); root.replaceChildren();
  if (!deckDefinitions.length) { const note = document.createElement('p'); note.className = 'muted'; note.textContent = 'デッキはまだありません。'; root.append(note); return; }
  for (const deck of deckDefinitions) {
    const row = document.createElement('div'); row.className = 'taxonomy-managed-row';
    const form = document.createElement('form'); form.className = 'taxonomy-row';
    const name = document.createElement('input'); name.maxLength = 40; name.required = true; name.value = deck.name; name.setAttribute('aria-label', 'デッキ名');
    const save = document.createElement('button'); save.type = 'submit'; save.className = 'secondary'; save.textContent = '名前を保存';
    const count = document.createElement('small'); count.className = 'muted'; count.textContent = `${deckAssignmentsCount(deck.id)}枚`;
    const detail = document.createElement('button'); detail.type = 'button'; detail.className = 'secondary deck-detail-button'; detail.textContent = 'デッキ詳細';
    detail.onclick = () => {
      const quantities = new Map();
      for (const [cardId, assigned] of deckAssignments) if (Number(assigned.get(deck.id) || 0) > 0) quantities.set(cardId, Number(assigned.get(deck.id)));
      const cards = deckItems.filter(card => quantities.has(card.id));
      DeckView.showDeckDetail(deck, DeckTools.order(cards, deckTools.mode), quantities, publicUrl, taxonomy.race || []);
    };
    form.append(name, save, count, detail);
    form.onsubmit = e => { e.preventDefault(); perform(save, async () => { await patch({ kind: 'deck', id: deck.id, name: name.value.trim() }); await refresh(); }, 'デッキ名を保存しました。'); };
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'delete'; remove.textContent = '削除';
    remove.onclick = () => perform(remove, async () => { if (!confirm(`デッキ「${deck.name}」を削除しますか？カードの割り当ても解除されます。`)) return; await adminRequest('DELETE', JSON.stringify({ kind: 'deck', id: deck.id }), { 'Content-Type': 'application/json' }); for (const draft of cardDrafts.values()) if (draft.deck_ids) draft.deck_ids = draft.deck_ids.filter(value => value !== deck.id); await refresh(); }, 'デッキを削除しました。');
    row.append(form, remove); root.append(row);
  }
}
function deckAssignmentsCount(deckId) { let count = 0; for (const assignments of deckAssignments.values()) count += Number(assignments.get(deckId) || 0); return count; }
function renderRaceFilter() {
  const root = $('race-filter'); root.replaceChildren();
  const details = document.createElement('details'); details.className = 'admin-collapsible race-filter-details';
  const summary = document.createElement('summary'); summary.textContent = `種族で絞り込み（${raceFilterIds.size + (includeNoRace ? 1 : 0)}条件選択中）`;
  details.append(summary); root.append(details);
  const controls = document.createElement('div'); controls.className = 'race-filter-controls'; details.append(controls);
  const heading = document.createElement('strong'); heading.textContent = '種族で絞り込み'; controls.append(heading);
  const mode = document.createElement('select'); mode.setAttribute('aria-label', '種族検索方式');
  for (const [value, label] of [['OR','OR検索（いずれかを含む）'],['AND','AND検索（すべてを含む）']]) { const option=document.createElement('option'); option.value=value; option.textContent=label; mode.append(option); }
  mode.value = raceFilterMode; mode.onchange=()=>{raceFilterMode=mode.value;render(deckItems);}; controls.append(mode);
  const choices=document.createElement('div'); choices.className='race-filter-choices';
  for (const race of taxonomy.race || []) { const label=document.createElement('label'); const check=document.createElement('input'); check.type='checkbox'; check.checked=raceFilterIds.has(race.id); check.onchange=()=>{if(check.checked)raceFilterIds.add(race.id);else raceFilterIds.delete(race.id);render(deckItems);}; label.append(check,document.createTextNode(race.name)); choices.append(label); }
  const noneLabel=document.createElement('label'); const none=document.createElement('input'); none.type='checkbox'; none.checked=includeNoRace; none.onchange=()=>{includeNoRace=none.checked;render(deckItems);}; noneLabel.append(none,document.createTextNode('種族未設定')); choices.append(noneLabel); controls.append(choices);
  const clear=document.createElement('button'); clear.type='button'; clear.className='secondary'; clear.textContent='絞り込み解除'; clear.onclick=()=>{raceFilterIds.clear();includeNoRace=false;renderRaceFilter();render(deckItems);}; controls.append(clear);
}
function matchesRaceFilter(item) {
  if (!raceFilterIds.size && !includeNoRace) return true;
  const ids=Array.isArray(item.race_ids)?item.race_ids:[];
  const hasSelected=raceFilterIds.size ? (raceFilterMode==='AND' ? [...raceFilterIds].every(id=>ids.includes(id)) : [...raceFilterIds].some(id=>ids.includes(id))) : false;
  const hasNoRace=includeNoRace && ids.length===0;
  return hasSelected || hasNoRace;
}
function renderTaxonomy() {
  $('taxonomy-settings').replaceChildren();
  for (const [kind, title] of [['group','グループ'], ['attribute','属性'], ['genre','ジャンル'], ['race','種族']]) {
    const section = document.createElement('details'); section.className = 'taxonomy-section admin-collapsible';
    const heading = document.createElement('summary'); heading.textContent = `${title}の管理（${(taxonomy[kind] || []).length}件）`; section.append(heading);
    const contents = document.createElement('div'); contents.className = 'taxonomy-section-content'; section.append(contents);
    function editor(item = null) {
      const form = document.createElement('form'); form.className = 'taxonomy-row';
      const name = document.createElement('input'); name.maxLength = 40; name.required = true; name.value = item?.name || ''; name.placeholder = `新しい${title}名`; name.setAttribute('aria-label', `${title}名`); name.readOnly = kind === 'group';
      const shade = document.createElement('input'); shade.type = 'color'; shade.value = item?.color || '#757575'; shade.setAttribute('aria-label', `${item?.name || title}のカラー`);
      const save = document.createElement('button'); save.type = 'submit'; save.className = 'secondary'; save.textContent = item ? '保存' : '追加';
      form.append(name, shade);
      let orderInput = null;
      if (kind === 'race') { orderInput = document.createElement('input'); orderInput.type = 'number'; orderInput.min = '0'; orderInput.max = '9999'; orderInput.value = String(item?.sort_order ?? (taxonomy.race || []).length); orderInput.setAttribute('aria-label', `${title}の表示順`); form.append(orderInput); }
      form.append(save);
      form.onsubmit = e => { e.preventDefault(); perform(save, async () => { await patch({ kind, ...(item ? { id: item.id } : {}), name: name.value.trim(), color: shade.value, ...(orderInput ? { sort_order: Number(orderInput.value) } : {}) }); await refresh(); }); };
      return form;
    }
    (taxonomy[kind] || []).forEach(item => { const row = document.createElement('div'); row.className = 'taxonomy-managed-row'; row.append(editor(item)); if (kind !== 'group') { const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'delete'; remove.textContent = '削除'; remove.onclick = () => perform(remove, async () => { if (!confirm(`${item.name}を削除しますか？設定中のカードからも解除されます。`)) return; await adminRequest('DELETE', JSON.stringify({kind,id:item.id}), {'Content-Type':'application/json'}); await refresh(); }, `${title}を削除しました。`); row.append(remove); } contents.append(row); });
    if (kind !== 'group') contents.append(editor());
    $('taxonomy-settings').append(section);
  }
}
function categorySelect(kind, value, label) {
  const wrap = document.createElement('label'); wrap.textContent = label;
  const select = document.createElement('select'); select.setAttribute('aria-label', label);
  const none = document.createElement('option'); none.value = ''; none.textContent = kind === 'attribute' ? '属性なし' : kind === 'group' ? '未設定（未分類扱い）' : '未分類'; select.append(none);
  taxonomy[kind].forEach(item => { const option = document.createElement('option'); option.value = item.id; option.textContent = item.name; select.append(option); });
  if (kind === 'race') { select.multiple = true; select.size = 4; none.disabled = true; none.selected = false; for (const selected of (value || [])) { const option = [...select.options].find(o => o.value === selected); if (option) option.selected = true; } } else select.value = value || ''; wrap.append(select); return { wrap, select };
}
function render(items) {
  const filteredItems = items.filter(matchesRaceFilter);
  $('deck-count').textContent = `登録画像：${items.length}枚 / 表示：${filteredItems.length}枚`; $('deck').replaceChildren();
  DeckTools.order(filteredItems, deckTools.mode).forEach(item => {
    const draft = cardDrafts.get(item.id) || item;
    const tile = document.createElement('article'); tile.className = 'tile admin-card'; CardUI.decorate(tile, item);
    const image = CardUI.image(item, publicUrl(item.storage_path));
    const foot = document.createElement('div'); foot.className = 'tile-foot';
    const nameLabel = document.createElement('label'); nameLabel.textContent = '画像の名前';
    const name = document.createElement('input'); name.maxLength = 40; name.value = draft.display_name || ''; name.placeholder = '新しい名前を入力';
    nameLabel.append(name);
    const detailButton = document.createElement('button'); detailButton.type='button'; detailButton.className='secondary card-detail-open'; detailButton.textContent='カード詳細';
    detailButton.onclick=()=>DeckView.showCardDetail(item, publicUrl(item.storage_path), taxonomy.race || []);
    const settingsDetails = document.createElement('details'); settingsDetails.className='admin-collapsible admin-card-settings';
    const settingsSummary = document.createElement('summary'); settingsSummary.textContent='分類・種族・所属デッキ・デュエル設定を表示'; settingsDetails.append(settingsSummary);
    const settingsBody = document.createElement('div'); settingsBody.className='admin-card-settings-body'; settingsDetails.append(settingsBody); addBottomCollapse(settingsDetails);
    const group = categorySelect('group', draft.group_id, 'グループ');
    const attribute = categorySelect('attribute', draft.attribute_id, '属性');
    const genre = categorySelect('genre', draft.genre_id, 'ジャンル');
    const races = categorySelect('race', draft.race_ids || [], '種族（最大5種類）');
    const deckWrap = document.createElement('fieldset'); deckWrap.className = 'card-deck-assignments';
    const deckLegend = document.createElement('legend'); deckLegend.textContent = '所属デッキ（複数選択可）'; deckWrap.append(deckLegend);
    const savedAssignments = draft.deck_quantities || Object.fromEntries(deckAssignments.get(item.id) || []);
    const deckChecks = [];
    for (const deck of deckDefinitions) {
      const label = document.createElement('label'); label.className = 'deck-assignment-row';
      const check = document.createElement('input'); check.type = 'checkbox'; check.value = deck.id; check.checked = Number(savedAssignments[deck.id] || 0) > 0;
      const quantity = document.createElement('input'); quantity.type='number'; quantity.min='1'; quantity.max='99'; quantity.step='1'; quantity.value=String(Math.max(1,Math.min(99,Number(savedAssignments[deck.id] || 1)))); quantity.disabled=!check.checked; quantity.setAttribute('aria-label', `${deck.name}の登録枚数`);
      check.onchange=()=>{quantity.disabled=!check.checked;cardDrafts.set(item.id,values());deckTools.refresh();};
      quantity.oninput=()=>{cardDrafts.set(item.id,values());deckTools.refresh();};
      label.append(check, document.createTextNode(deck.name), quantity, document.createTextNode('枚')); deckWrap.append(label); deckChecks.push({check,quantity});
    }
    if (!deckDefinitions.length) { const note = document.createElement('small'); note.className = 'muted'; note.textContent = '先にデッキを作成してください。'; deckWrap.append(note); }
    const values = () => ({ display_name: name.value.trim() || null, group_id: group.select.value || null, attribute_id: attribute.select.value || null, genre_id: genre.select.value || null, race_ids: [...races.select.selectedOptions].map(option => option.value), deck_ids: deckChecks.filter(row => row.check.checked).map(row => row.check.value), deck_quantities: Object.fromEntries(deckChecks.filter(row => row.check.checked).map(row => [row.check.value, Math.max(1, Math.min(99, Number.parseInt(row.quantity.value,10)||1))])) });
    name.oninput = () => { cardDrafts.set(item.id, values()); deckTools.refresh(); };
    for (const select of [group.select, attribute.select, genre.select, races.select]) select.onchange = () => { cardDrafts.set(item.id, values()); deckTools.refresh(); };
    for (const row of deckChecks) { row.check.onchange = () => { row.quantity.disabled=!row.check.checked; cardDrafts.set(item.id, values()); deckTools.refresh(); }; row.quantity.oninput=()=>{cardDrafts.set(item.id,values());deckTools.refresh();}; }
    const save = document.createElement('button'); save.className = 'secondary'; save.textContent = 'カード設定を保存';
    save.onclick = () => perform(save, async () => {
      const saved = values();
      await patch({ kind: 'card', id: item.id, ...saved });
      Object.assign(item, saved); deckAssignments.set(item.id, new Map(Object.entries(saved.deck_quantities))); cardDrafts.delete(item.id); renderDeckManagement();
      tile.querySelector('img').alt = CardUI.name(item);
      // Preserve other unsaved card selections; refresh only this card's badge/colors.
      tile.querySelector('.card-badges')?.remove();
      const g = taxonomy.group.find(x=>x.id===group.select.value) || taxonomy.group.find(x=>x.id==='unclassified');
      const a = taxonomy.attribute.find(x=>x.id===attribute.select.value);
      const j = taxonomy.genre.find(x=>x.id===genre.select.value);
      Object.assign(item, { group_name:g?.name, group_order:g?.sort_order, group_color:g?.color, attribute_name:a?.name, attribute_color:a?.color, genre_name:j?.name, genre_color:j?.color });
      CardUI.decorate(tile, item); deckTools.refresh();
    });
    const del = document.createElement('button'); del.className = 'delete'; del.textContent = '削除';
    del.onclick = async () => {
      if (!await DeckTools.confirmDeletion(item, publicUrl(item.storage_path))) return;
      await perform(del, async () => {
        await adminRequest('DELETE', JSON.stringify({id:item.id}), {'Content-Type':'application/json'});
        removedCards.push(item); cardDrafts.delete(item.id); deckAssignments.delete(item.id);
        deckItems = deckItems.filter(card => card.id !== item.id);
        render(deckItems); deckTools.refresh(); $('undo-delete').hidden = false;
      }, '共有デッキから削除しました。');
    };
    foot.append(nameLabel, detailButton);
    settingsBody.append(group.wrap, attribute.wrap, genre.wrap, races.wrap, deckWrap, save, del, DuelAdmin.fields(item, () => deckTools.refresh()));
    foot.append(settingsDetails); tile.append(image, foot); $('deck').append(tile);
  });
  $('deck-empty').hidden = filteredItems.length > 0;
  $('deck-empty').textContent = items.length ? '条件に一致するカードがありません。' : 'まだ画像が登録されていません。';
}
async function refresh() {
  const [items, group, attribute, genre, race, decks, assignments] = await Promise.all([readTable('card_catalog','created_at.asc'), readTable('card_groups','sort_order.asc'), readTable('card_attributes','name.asc'), readTable('card_genres','name.asc'), readTable('card_races','sort_order.asc'), readTable('card_decks','name.asc'), readTable('card_deck_assignments','deck_id.asc')]);
  await DuelAdmin.load(items); taxonomy = {group, attribute, genre, race}; deckItems = items; deckDefinitions = decks;
  deckAssignments = new Map(); for (const assignment of assignments) { if (!deckAssignments.has(assignment.card_id)) deckAssignments.set(assignment.card_id, new Map()); deckAssignments.get(assignment.card_id).set(assignment.deck_id, Number(assignment.quantity || 1)); }
  renderDeckManagement(); renderTaxonomy(); renderRaceFilter(); render(deckItems); deckTools.refresh();
}
$('deck-create-form').onsubmit = e => { e.preventDefault(); const button = e.currentTarget.querySelector('button'); perform(button, async () => { await patch({ kind: 'deck', name: $('new-deck-name').value.trim() }); $('new-deck-name').value = ''; await refresh(); }, 'デッキを作成しました。'); };
$('undo-delete').onclick = () => perform($('undo-delete'), async () => {
  const item = removedCards.at(-1); if (!item) return;
  await patch({ kind: 'restore_card', id: item.id }); removedCards.pop();
  deckItems.push(item); render(deckItems); deckTools.refresh(); $('undo-delete').hidden = removedCards.length === 0;
}, '削除を元に戻しました。');
$('refresh').onclick = () => refresh().catch(e => $('message').textContent = e.message);
$('files').onchange = async e => {
  const files = [...e.target.files].filter(f => f.type.startsWith('image/')); if (!files.length) return;
  try {
    for (let i=0;i<files.length;i++) { $('message').textContent = `アップロード中… ${i+1}/${files.length}`; const form = new FormData(); form.append('file',files[i]); await adminRequest('POST',form); }
    await refresh(); $('message').textContent = `${files.length}枚追加しました。`;
  } catch (e) { $('message').textContent = e.message; } finally { e.target.value = ''; }
};
document.querySelectorAll('details.admin-panel-collapse').forEach(addBottomCollapse);
(async () => { try { checkConfig(); await refresh(); } catch (e) { $('message').textContent = e.message; $('deck-count').textContent = '設定を確認してください'; } })();
