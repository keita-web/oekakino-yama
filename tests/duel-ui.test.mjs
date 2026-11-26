import {Window} from 'happy-dom';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createDuel as createDuelWithFields,act,publicState} from '../supabase/functions/duel-api/engine.mjs';
const createDuel=(...args)=>{const state=createDuelWithFields(...args);state.field_effects=false;return state;};
import {randomUUID} from 'node:crypto';
const read=name=>fs.readFile(new URL('../'+name,import.meta.url),'utf8');
const flush=async()=>{for(let n=0;n<12;n++)await new Promise(setImmediate);};
const w=new Window({url:'https://game.test',settings:{disableCSSFileLoading:true,disableJavaScriptFileLoading:true}});
w.document.write((await read('index.html')).replace(/<script[\s\S]*?<\/script>/g,''));
w.APP_CONFIG={SUPABASE_URL:'https://api.test',SUPABASE_ANON_KEY:'qa'};
w.HTMLElement.prototype.scrollIntoView=()=>{};
w.alert=message=>{throw Error(message);};w.confirm=()=>true;
for(const name of ['card-ui.js','duel-ui.js','help.js'])w.eval(await read(name));
const source={id:'source',display_name:'テスト',name:'テスト',storage_path:'x.png',duel_at:15,duel_df:5,duel_hp:20};
const create=()=>createDuel([{id:'a',display_name:'A'},{id:'b',display_name:'B'}],[source],()=>.9,randomUUID);
let state=create(),lastAction,lastPayload;
const roster=[{id:'a',wins:2,is_host:true},{id:'b',wins:3}];
const render=()=>w.DuelUI.render(publicState(state,'a',1,roster),callbacks);
const callbacks={
 action:async(action,payload)=>{lastAction=action;lastPayload=payload;state=act(state,'a',action,payload,()=>.9,randomUUID);render();},
 continue:()=>{},lobby:()=>{}
};
const button=(text,container=w.document)=>[...container.querySelectorAll('button')].find(node=>node.textContent===text);
const own=()=>[...w.document.querySelectorAll('.duel-zone')].find(node=>node.querySelector('h3').textContent.startsWith('自分のバトル'));
const opponent=()=>[...w.document.querySelectorAll('.duel-zone')].find(node=>node.querySelector('h3').textContent.startsWith('相手のバトル'));
render();
assert.equal(w.document.querySelectorAll('.duel-back').length,3);
const stableCard=w.document.querySelector('.duel-card');
for(let n=0;n<4;n++)render();
assert.equal(w.document.querySelector('.duel-card'),stableCard,'polling must preserve the actual button during a touch gesture');
stableCard.click();
assert.ok(button('初期配置を確定'));
assert.equal(w.document.querySelector('.duel-dialog'),null);
w.document.querySelector('.card-detail-open').click();
let dialog=w.document.querySelector('.duel-dialog');
assert.equal(dialog.querySelector('.duel-detail-stats').textContent,'AT 15DF 5HP 20');
assert.ok(!dialog.textContent.includes('現在AT'));
assert.ok(!dialog.querySelector('.duel-ability-info h4').textContent.includes('固有能力'));
button('このカードで初期配置',dialog).click();await flush();
assert.equal(lastAction,'initial');
state=act(state,'b','initial',{card_id:state.players[1].hand[0].id},()=>0,randomUUID);
state=act(state,'a','end_turn',{},()=>.9,randomUUID);
state=act(state,'b','end_turn',{},()=>.9,randomUUID);
render();
own().querySelector('.duel-card').click();
assert.equal(w.document.querySelector('.duel-dialog'),null);
assert.equal(button('攻撃を確定').disabled,true);
const selectedCard=own().querySelector('.duel-card');
render();assert.equal(own().querySelector('.duel-card'),selectedCard);
opponent().querySelector('.duel-card').click();
assert.equal(button('攻撃を確定').disabled,false);
button('攻撃を確定').click();await flush();
assert.equal(lastAction,'attack');assert.equal(lastPayload.target_ids.length,1);
assert.match(w.document.getElementById('duel-game').textContent,/ダメージ 10/);
button('バトルログ').click();dialog=w.document.querySelector('.duel-dialog');
assert.match(dialog.textContent,/最終AT15、DF5、ダメージ10/);button('閉じる',dialog).click();
button('墓地を見る').click();dialog=w.document.querySelector('.duel-dialog');
assert.match(dialog.textContent,/Aの墓地/);assert.match(dialog.textContent,/Bの墓地/);button('閉じる',dialog).click();
// Wide range uses the same direct card-selection flow.
state=create();state.phase='play';state.turn=3;state.active='a';
for(const side of state.players){side.turns=2;side.field=side.hand.splice(0,side.id==='a'?1:2);for(const card of side.field){card.zone='field';card.ready_turn=0;}}
state.players[0].field[0].card.duel_ability='ワイドレンジ';render();
own().querySelector('.duel-card').click();
for(let n=0;n<2;n++)opponent().querySelectorAll('.duel-card')[n].click();
button('攻撃を確定').click();await flush();
assert.equal(lastPayload.target_ids.length,2);assert.equal(state.last_result.kind,'wide');
// Copied effects refresh in the detail modal without repeating baseline numbers.
state.players[0].field[0].card.duel_ability='模倣';state.players[0].field[0].copied_ability='反撃';render();
assert.match(own().textContent,/模倣 → 反撃/);
own().querySelector('.card-detail-open').click();dialog=w.document.querySelector('.duel-dialog');
assert.equal(dialog.querySelector('.duel-ability-info h4').textContent,'模倣 → 反撃');
assert.match(dialog.querySelector('.duel-ability-info').textContent,/攻撃カードに2ダメージ/);
state.players[0].field[0].copied_ability='吸血';state.players[0].field[0].erased=true;state.players[0].field[0].hp=3;render();
assert.match(dialog.querySelector('.duel-ability-info').textContent,/能力が無効/);
assert.match(dialog.querySelector('.duel-ability-info').textContent,/HP2回復/);
assert.match(dialog.querySelector('.duel-detail-stats').textContent,/HP 20 → 3/);
button('閉じる',dialog).click();
// Returned-card lock and injured HP remain visible.
state.summoned=false;state.attacked=false;state.phase='play';state.active='a';
const returned=structuredClone(state.players[0].field[0]);returned.id=randomUUID();returned.zone='hand';returned.preserve_hand_hp=true;returned.summon_available_turn=state.players[0].turns+1;
state.players[0].hand=[returned];render();
w.document.querySelector('[aria-label="手札 テスト 詳細"]').closest('article').querySelector('.card-detail-open').click();dialog=w.document.querySelector('.duel-dialog');
assert.match(dialog.textContent,/次の自分のターンから召喚可/);assert.equal(button('このカードを召喚',dialog),undefined);
button('閉じる',dialog).click();state.players[0].turns++;render();
w.document.querySelector('[aria-label="手札 テスト 詳細"]').closest('article').querySelector('.card-detail-open').click();dialog=w.document.querySelector('.duel-dialog');assert.ok(button('このカードを召喚',dialog));button('閉じる',dialog).click();
// Discard is offered at seven, removes only the selected hand instance, and adds no grave card.
state.players[0].hand=Array.from({length:7},()=>({...structuredClone(returned),id:randomUUID(),summon_available_turn:0}));
render();w.document.querySelector('[aria-label="手札 テスト 詳細"]').closest('article').querySelector('.card-detail-open').click();dialog=w.document.querySelector('.duel-dialog');
button('このカードを捨てる',dialog).click();await flush();
assert.equal(lastAction,'discard');assert.equal(state.players[0].hand.length,6);assert.equal(state.players[0].grave.length,0);
w.document.querySelector('[aria-label="手札 テスト 詳細"]').closest('article').querySelector('.card-detail-open').click();dialog=w.document.querySelector('.duel-dialog');
assert.equal(button('このカードを捨てる',dialog),undefined);button('閉じる',dialog).click();
for(const name of ['お絵描きハンドポーカー（ソロ）','お絵描きハンドポーカー（マルチ）','お絵描きテーブルポーカー','お絵描きコードネーム','お絵描きデュエル']){
 button('ルール説明表示').click();button(name).click();
 const topics=[...w.document.querySelectorAll('#help-body details.rule-section')];
 assert.ok(topics.length>=3);assert.ok(topics.every(topic=>!topic.open));
 topics[0].querySelector('summary').click();assert.equal(topics[0].open,true);
 if(name==='お絵描きデュエル'){
  w.document.querySelector('a[href="#duel-unique"]').click();
  assert.equal(w.document.getElementById('duel-unique').closest('details').open,true);
  assert.equal(w.document.querySelectorAll('.duel-rule-ability').length,56);
 }
 button('閉じる',w.document.getElementById('help-dialog')).click();
}
// Direct hand selection requires no detail modal. Live effects preserve all card text.
state.phase='play';state.active='a';state.summoned=false;state.attacked=false;
state.players[0].field[0].erased=false;state.players[0].field[0].buff_at=2;state.field_effects=true;state.field_state={name:'晴れ',started_turn:state.turn};render();
assert.equal(w.document.body.dataset.duelField,'sunny');
assert.match(own().textContent,/祝福 AT \+2/);
own().querySelector('.card-detail-open').click();dialog=w.document.querySelector('.duel-dialog');
assert.equal(dialog.querySelectorAll('.stat-chip').length,3);
assert.ok(dialog.querySelector('.stat-at'));assert.ok(dialog.querySelector('.stat-df'));assert.ok(dialog.querySelector('.stat-hp'));
assert.ok(dialog.querySelector('.duel-detail-layout'));assert.match(dialog.textContent,/祝福：AT \+2/);
assert.ok(!dialog.textContent.includes('属性倍率'));button('閉じる',dialog).click();
state.logs.push({turn:state.turn,type:'random',ability:'眠気',success:false,message:'HIDDEN_NOISE'}, {turn:state.turn,type:'summon',message:'VISIBLE_SUMMON'});
render();button('バトルログ').click();dialog=w.document.querySelector('.duel-dialog');
assert.ok(!dialog.textContent.includes('HIDDEN_NOISE'));assert.match(dialog.textContent,/VISIBLE_SUMMON/);assert.ok(dialog.querySelector('details[open]'));
button('閉じる',dialog).click();
w.document.querySelector('[aria-label="手札 テスト 詳細"]').click();
assert.equal(w.document.querySelector('.duel-dialog'),null);assert.ok(button('召喚する'));
button('召喚する').click();await flush();assert.equal(lastAction,'summon');
state.phase='play';state.active='a';render();
button('降参').click();dialog=w.document.querySelector('.duel-dialog');button('キャンセル',dialog).click();assert.equal(state.phase,'play');
button('降参').click();dialog=w.document.querySelector('.duel-dialog');button('降参する',dialog).click();await flush();
assert.equal(state.winner,'b');assert.ok(button('続ける'));
await w.happyDOM.close();
console.log('DUEL UI: stable polling buttons, direct single/wide attacks, compact stats, copied effects, returned-card lock, discard cap, rules and surrender passed');
