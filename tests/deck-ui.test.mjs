import { Window } from 'happy-dom';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url);
const read=n=>fs.readFile(new URL(n,root),'utf8');
const cards=[{id:'a',display_name:'古いカード',storage_path:'a.png',created_at:'2026-01-01',group_id:null,group_name:'未分類',group_order:10,attribute_id:'fire',attribute_name:'炎',genre_id:null},{id:'b',display_name:'新しいカード',storage_path:'b.png',created_at:'2026-02-01',group_id:'s_plus',group_name:'S+',group_order:1,attribute_id:'water',attribute_name:'水',genre_id:'g',genre_name:'動物'}];
const tax={group:[{id:'s_plus',name:'S+',sort_order:1},{id:'unclassified',name:'未分類',sort_order:10},{id:'s',name:'S',sort_order:2}],attribute:[{id:'fire',name:'炎'},{id:'water',name:'水'}],genre:[{id:'g',name:'動物'}],race:[]};
const adminDecks=[{id:'deck-1',name:'テストデッキ'}];const adminAssignments=[{card_id:'a',deck_id:'deck-1'}];
const flush=async()=>{for(let i=0;i<16;i++)await new Promise(setImmediate);};
async function setup(page){const w=new Window({url:'https://example.test/'+page+'#qa-admin',settings:{disableCSSFileLoading:true,disableJavaScriptFileLoading:true,disableIframePageLoading:true}});w.document.write((await read(page)).replace(/<script[\s\S]*?<\/script>/g,''));w.setInterval=()=>0;w.APP_CONFIG={SUPABASE_URL:'https://api.test',SUPABASE_ANON_KEY:'qa'};w.confirm=()=>true;w.alert=e=>{throw Error(e)};w.HTMLElement.prototype.scrollIntoView=function(){w.scrollTargets=(w.scrollTargets||[]).concat(this.id)};for(const n of ['card-ui.js','deck-tools.js','deck-view.js'])w.eval(await read(n));return w;}
const w=await setup('admin.html');let items=structuredClone(cards),deleted=0;
w.fetch=async(url,init={})=>{
 const table=Object.keys(tax).find(k=>String(url).includes('card_'+({group:'groups',attribute:'attributes',genre:'genres',race:'races'})[k]+'?'));
 if(table)return Response.json(tax[table]);
 if(String(url).includes('/rest/v1/card_decks'))return Response.json(adminDecks);if(String(url).includes('/rest/v1/card_deck_assignments'))return Response.json(adminAssignments);
 if(String(url).includes('/rest/v1/card_catalog'))return Response.json(items.filter(c=>!c.deleted));
 if(String(url).includes('/rest/v1/card_duel_settings'))return Response.json([]);
 if(init.method==='DELETE'){const {id}=JSON.parse(init.body);items.find(c=>c.id===id).deleted=true;deleted++;return Response.json({ok:true})}
 if(init.method==='PATCH'){const p=JSON.parse(init.body);if(p.kind==='restore_card')items.find(c=>c.id===p.id).deleted=false;else Object.assign(items.find(c=>c.id===p.id),p);return Response.json({ok:true})}
 throw Error('Unexpected request '+url);
};
w.eval(await read('duel-admin.js'));w.eval(await read('admin.js'));await flush();
assert.deepEqual(Array.from(w.DeckTools.order(cards),c=>c.id),['b','a']);
assert.match([...w.document.querySelectorAll('button')].find(b=>b.textContent.startsWith('並べ替え')).textContent,/グループ順・昇順/);
const button=(win,text)=>[...win.document.querySelectorAll('button')].find(b=>b.textContent===text);
assert.equal(w.document.querySelectorAll('.admin-card').length,2);
assert.equal(w.document.querySelectorAll('.admin-card-settings').length,2);assert.ok([...w.document.querySelectorAll('.admin-card-settings')].every(node=>!node.open));assert.ok(!w.document.querySelector('.race-filter-details').open);assert.ok([...w.document.querySelectorAll('#taxonomy-settings details')].every(node=>!node.open));
assert.equal(w.document.querySelector('#deck-management input').value,'テストデッキ');
assert.equal(w.document.querySelectorAll('.card-deck-assignments input').length,2);
assert.equal(w.document.querySelectorAll('.card-deck-assignments input:checked').length,1);
button(w,'デッキ詳細').click();assert.ok(w.document.querySelector('.deck-content-dialog').open);assert.match(w.document.querySelector('.deck-content-dialog').textContent,/収録枚数：1枚/);assert.match(w.document.querySelector('.deck-content-dialog').textContent,/古いカード/);button(w,'閉じる').click();await flush();
const statDialog=w.DeckView.showCardDetail({id:'stat',display_name:'能力確認',duel_at:17,duel_df:14,duel_hp:9},'https://example.test/stat.png',[]);assert.match(statDialog.textContent,/AT 17/);assert.match(statDialog.textContent,/DF 14/);assert.match(statDialog.textContent,/HP 9/);statDialog.close();await flush();
button(w,'並べ替え：グループ順・昇順').click();
w.document.querySelector('[aria-label="並べ替え項目"]').value='created';
button(w,'適用').click();

assert.deepEqual([...w.document.querySelectorAll('.attribute-badge')].map(x=>x.textContent),['炎','水']);
const num=w.document.querySelector('[aria-label="AT（デュエル）"]');assert.equal(num.type,'text');assert.equal(num.inputMode,'numeric');num.value='17';num.dispatchEvent(new w.Event('input'));
const input=w.document.querySelector('input[placeholder="新しい名前を入力"]');input.value='保存前の名前';input.dispatchEvent(new w.Event('input'));
button(w,'並べ替え：登録日時・昇順').click();w.document.querySelector('[aria-label="並び方向"]').value='desc';button(w,'適用').click();assert.equal(w.document.querySelector('.admin-card img').alt,'新しいカード');assert.ok([...w.document.querySelectorAll('input')].some(i=>i.value==='保存前の名前'));assert.ok([...w.document.querySelectorAll('.duel-editor input')].some(i=>i.value==='17'));
button(w,'並べ替え：登録日時・降順').click();w.document.querySelector('[aria-label="並べ替え項目"]').value='group';w.document.querySelector('[aria-label="並び方向"]').value='asc';button(w,'適用').click();assert.equal(w.document.querySelector('.admin-card img').alt,'新しいカード');
button(w,'分類ごとの枚数').click();assert.ok(w.document.querySelector('.category-counts-dialog').open);assert.match(w.document.querySelector('.category-counts-dialog').textContent,/S0枚/);const draftGroup=w.document.querySelectorAll('.admin-card')[1].querySelector('[aria-label="グループ"]');draftGroup.value='s_plus';draftGroup.dispatchEvent(new w.Event('change'));assert.match(w.document.querySelector('.category-counts-dialog').textContent,/S\+2枚/);assert.match(w.document.querySelector(".category-counts-dialog").textContent,/固有能力枚数.*模倣0枚.*固有能力なし2枚/);w.document.querySelector('.category-counts-dialog button').click();
w.document.querySelector('.admin-card button.delete').click();await flush();assert.equal(deleted,0);const dialog=w.document.querySelector('.confirm-dialog');assert.ok(dialog.open);button(w,'キャンセル').click();await flush();assert.equal(deleted,0);
w.document.querySelector('.admin-card button.delete').click();await flush();button(w,'削除する').click();await flush();assert.equal(deleted,1);assert.equal(w.document.querySelectorAll('.admin-card').length,1);assert.equal(w.document.querySelector('#deck-count').textContent,'登録画像：1枚');
button(w,'直前の削除を元に戻す').click();await flush();assert.equal(w.document.querySelectorAll('.admin-card').length,2);
assert.equal(w.document.querySelectorAll('.admin-card-settings').length,2);assert.ok([...w.document.querySelectorAll('.admin-card-settings')].every(node=>!node.open));assert.ok(!w.document.querySelector('.race-filter-details').open);assert.ok([...w.document.querySelectorAll('#taxonomy-settings details')].every(node=>!node.open));
assert.equal(w.document.querySelector('#deck-management input').value,'テストデッキ');
assert.equal(w.document.querySelectorAll('.card-deck-assignments input').length,2);
assert.equal(w.document.querySelectorAll('.card-deck-assignments input:checked').length,1);
const fixtures=[{id:'1',attribute_id:'x',genre_id:'a',duel_ability:'根性'},{id:'2',attribute_id:'y',genre_id:'b',duel_ability:'反撃'},{id:'3',attribute_id:'x',genre_id:'a',duel_ability:'根性'}];for(const kind of ['attribute','genre','ability']){assert.equal(w.DeckTools.order(fixtures,kind+'_count:asc')[0].id,'2');assert.equal(w.DeckTools.order(fixtures,kind+'_count:desc')[0].id,'1');}assert.equal(w.DeckTools.order(fixtures,'ability:asc')[0].id,'1');assert.equal(w.DeckTools.order(fixtures,'ability:desc')[0].id,'2');
const sum=w.DeckTools.totals(cards,tax);for(const rows of Object.values(sum))assert.equal(rows.reduce((s,r)=>s+r.count,0),2);
const abilityCounts = new Map(w.DeckTools.totals([...fixtures, {id:"4"}]).ability.map(row => [row.name, row.count]));
assert.equal(abilityCounts.get("根性"), 2);
assert.equal(abilityCounts.get("反撃"), 1);
assert.equal(abilityCounts.get("模倣"), 0);
assert.equal(abilityCounts.get("固有能力なし"), 1);
const fourSlotCounts=new Map(w.DeckTools.totals([{id:'all-slots',duel_ability:'根性',duel_ability2:'吸血',duel_ability3:'挑発',duel_ability4:'アイドルマスター'}]).ability.map(row=>[row.name,row.count]));assert.equal(fourSlotCounts.get('根性'),1);assert.equal(fourSlotCounts.get('吸血'),1);assert.equal(fourSlotCounts.get('挑発'),1);assert.equal(fourSlotCounts.get('アイドルマスター'),1);
assert.deepEqual(Array.from(w.DeckTools.order(cards,'newest'),c=>c.id),['b','a']);assert.deepEqual(cards.map(c=>c.id),['a','b']);
await w.happyDOM.close();
const game=await setup('index.html');let started=false,block=false,release;let heartbeatFailures=0;let selectedDuelDeck='deck-1';
const room={my_player_id:'p',status:'lobby',players:[{id:'p',display_name:'P',wins:0,is_host:true,presence_status:'active'}]};
const state={my_player_id:'p',players:room.players,mode:'solo_poker',phase:'exchange',my_hand:[...cards,...cards,{...cards[0],id:'c'}],exchange_status:{},round_availability:{can_continue:true}};
game.localStorage.setItem('oekakino-yama-session',JSON.stringify({room_code:'123456',player_token:'qa-player'}));
game.fetch=async(url,init={})=>{
 if(String(url).includes('/rest/v1/card_catalog'))return Response.json(cards);
 if(String(url).includes('/rest/v1/card_duel_settings'))return Response.json([{card_id:'a',attack:17,defense:14,hp:9,ability:'根性',ability2:'吸血',ability3:'挑発',ability4:'アイドルマスター'}]);
 if(String(url).includes('/rest/v1/card_decks'))return Response.json(adminDecks);
 if(String(url).includes('/rest/v1/card_deck_assignments'))return Response.json([{card_id:'a',deck_id:'deck-1',quantity:2}]);
 const table=Object.keys(tax).find(k=>String(url).includes('card_'+({group:'groups',attribute:'attributes',genre:'genres',race:'races'})[k]+'?'));if(table)return Response.json(tax[table]);
 const action=String(url).split('/').at(-1);
 if(action==='get-room')return Response.json({room_state:{...room,status:started?'playing':'lobby'}});
 if(action==='heartbeat'){heartbeatFailures++;return Response.json({error:'HEARTBEAT_FAILED'},{status:500})}
 if(action==='start-game'){started=true;return Response.json({success:true})}
 if(action==='lobby-data')return Response.json({decks:[{id:'deck-1',name:'CPUテストデッキ',cards:[cards[0]]}],selections:selectedDuelDeck?{p:selectedDuelDeck}:{},my_deck_id:selectedDuelDeck});
 if(action==='select-deck'){selectedDuelDeck=JSON.parse(init.body).deck_id;return Response.json({success:true,deck_id:selectedDuelDeck});}
 if(action==='get-game-state'){
  if(block){block=false;return new Promise(resolve=>release=()=>resolve(Response.json({error:'GAME_NOT_STARTED'},{status:409})))}
  return started?Response.json({game_state:state}):Response.json({error:'GAME_NOT_STARTED'},{status:409});
 }
 throw Error(action);
};
game.eval(await read('duel-ui.js'));game.eval(await read('app.js')+'\nwindow.testSync={refreshGameState};');await flush();
assert.equal(game.document.querySelectorAll('#deck .card-detail-open').length,2);
assert.equal(game.document.querySelectorAll('#shared-decks .shared-deck-detail-button').length,1);
button(game,'デッキ詳細：テストデッキ（2枚）').click();assert.ok(game.document.querySelector('.deck-content-dialog').open);assert.match(game.document.querySelector('.deck-content-dialog').textContent,/収録枚数：2枚/);button(game,'カード詳細').click();assert.ok(game.document.querySelectorAll('.card-catalog-detail').length>=1);const publicDetail=game.document.querySelector('.card-catalog-detail');assert.match(publicDetail.textContent,/AT 17/);assert.match(publicDetail.textContent,/DF 14/);assert.match(publicDetail.textContent,/HP 9/);assert.match(publicDetail.textContent,/根性/);assert.match(publicDetail.textContent,/吸血/);assert.match(publicDetail.textContent,/挑発/);assert.match(publicDetail.textContent,/アイドルマスター/);
const deckChoice=game.document.getElementById('duel-deck-choice');
assert.equal(deckChoice.options.length,2);assert.equal(deckChoice.value,'deck-1');
deckChoice.value='';deckChoice.dispatchEvent(new game.Event('change'));await flush();assert.equal(selectedDuelDeck,null);
const selection=game.document.getElementById('mode');
assert.equal(selection.querySelector('[value="drawing_duel_cpu"]').disabled,false);
assert.equal(selection.querySelector('[value="drawing_duel"]').disabled,true);
selection.value='drawing_duel_cpu';
selection.dispatchEvent(new game.Event('change'));
assert.match(game.document.getElementById('minimum-note').textContent,/CPU（ふつう）/);
assert.equal(game.document.getElementById('start-game').disabled,false);
selection.value='solo_poker';
selection.dispatchEvent(new game.Event('change'));
block=true;const oldPoll=game.testSync.refreshGameState();await flush();button(game,'ゲーム開始').click();await flush();release();await oldPoll;await flush();
assert.equal(game.document.querySelector('#game').hidden,false);assert.match(game.document.querySelector('#game-title').textContent,/ソロ/);assert.equal(game.document.querySelectorAll('#my-hand [role="button"]').length,5);assert.deepEqual(Array.from(game.scrollTargets),['game']);assert.ok(heartbeatFailures>0);
await game.testSync.refreshGameState();assert.deepEqual(Array.from(game.scrollTargets),['game'],'Polling must not keep moving the screen');
await game.happyDOM.close();
console.log('UI checks passed: sort drafts, complete counts, delete cancel/confirm/undo, attributes, stale-poll solo startup, heartbeat failure and scroll');


