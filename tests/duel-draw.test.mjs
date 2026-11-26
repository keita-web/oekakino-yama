import assert from 'node:assert/strict';
import {createDuel as createDuelWithFields,act,publicState} from '../supabase/functions/duel-api/engine.mjs';
const createDuel=(...args)=>{const state=createDuelWithFields(...args);state.field_effects=false;return state;};
import {randomUUID as uuid} from 'node:crypto';
const rng=()=>.99;
function ready(){let s=createDuel([{id:'a',display_name:'A'},{id:'b',display_name:'B'}],[{id:'src',name:'検証',duel_at:6,duel_df:5,duel_hp:20}],rng,uuid);s=act(s,'a','initial',{card_id:s.players[0].hand[0].id},rng,uuid);return act(s,'b','initial',{card_id:s.players[1].hand[0].id},()=>.15,uuid);}
const end=s=>act(s,s.active,'end_turn',{},()=>.5,uuid);

// The player selected as first attacker skips every turn-start draw on their first turn,
// including the extra draw from the 夏 attribute. The second player draws normally.
let s=ready();
const firstPlayer=s.players.find(p=>p.id===s.active);
assert.equal(s.first_player_id,firstPlayer.id);
assert.equal(firstPlayer.hand.length,2);
assert.ok(s.logs.some(line=>line.type==='draw_skip'&&line.reason==='first_turn'&&line.player===firstPlayer.id));
assert.equal(s.logs.filter(line=>line.type==='draw'&&line.turn===1&&line.player===firstPlayer.id).length,0);
s=end(s);
const secondPlayer=s.players.find(p=>p.id===s.active);
assert.equal(secondPlayer.hand.length,3);
assert.ok(s.logs.some(line=>line.type==='draw'&&line.player===secondPlayer.id));

// Draws caused by a successful 手品 attack are also blocked on the first player's opening turn.
let trick=createDuel([{id:'a',display_name:'A'},{id:'b',display_name:'B'}],[{id:'speed-trick',name:'速攻手品',duel_at:10,duel_hp:20,duel_ability:'速攻',duel_ability2:'手品'}],rng,uuid);
trick=act(trick,'a','initial',{card_id:trick.players[0].hand[0].id},rng,uuid);
trick=act(trick,'b','initial',{card_id:trick.players[1].hand[0].id},()=>.15,uuid);
const trickFirst=trick.players.find(p=>p.id===trick.active);
trick=act(trick,trick.active,'attack',{attacker_id:trickFirst.field[0].id,target_id:trick.players.find(p=>p.id!==trickFirst.id).field[0].id},()=>.99,uuid);
assert.equal(trick.players.find(p=>p.id===trickFirst.id).hand.length,2);
assert.ok(trick.logs.some(line=>line.type==='draw_skip'&&line.reason==='first_turn'&&line.player===trickFirst.id));

let summer=createDuel([{id:'a',display_name:'A'},{id:'b',display_name:'B'}],[{id:'summer',name:'夏カード',attribute_name:'夏',duel_hp:20}],rng,uuid);
summer=act(summer,'a','initial',{card_id:summer.players[0].hand[0].id},rng,uuid);
summer=act(summer,'b','initial',{card_id:summer.players[1].hand[0].id},()=>.15,uuid);
const summerFirst=summer.players.find(p=>p.id===summer.active);
assert.equal(summerFirst.hand.length,2);
assert.equal(summer.logs.filter(line=>line.type==='draw'&&line.turn===1&&line.player===summerFirst.id).length,0);
assert.ok(summer.logs.some(line=>line.type==='draw_skip'&&line.reason==='first_turn'));

s=ready();for(let i=1;i<=9;i++){s=end(s);assert.equal(s.phase,'play');assert.equal(s.hp_unchanged_turns,i);}s=end(s);assert.equal(s.phase,'ended');assert.equal(s.winner,null);assert.equal(s.turn,10);assert.equal(s.hp_unchanged_turns,10);assert.equal(s.logs.at(-1).type,'draw_result');assert.throws(()=>end(s),/DUEL_ENDED/);assert.equal(publicState(s,'a').winner,null);
s=ready();for(let i=0;i<4;i++)s=end(s);s=act(s,s.active,'attack',{attacker_id:s.players.find(p=>p.id===s.active).field[0].id,target_id:s.players.find(p=>p.id!==s.active).field[0].id},rng,uuid);assert.equal(s.hp_unchanged_turns,0);s=end(s);assert.equal(s.hp_unchanged_turns,0);s=end(s);assert.equal(s.hp_unchanged_turns,1);
s=ready();for(const p of s.players)p.field[0].card.attribute_name='アイドル';s=end(s);assert.equal(s.hp_unchanged_turns,1);s.players[0].field[0].hp=18;s=end(s);assert.equal(s.players[0].field[0].hp,20);assert.equal(s.hp_unchanged_turns,0);s=end(s);assert.equal(s.hp_unchanged_turns,0);
s=ready();s.hp_unchanged_turns=9;s.players[1].field[0].status.poison={by:'a'};s=end(s);assert.equal(s.hp_unchanged_turns,10);assert.equal(s.phase,'ended'); // Next turn must not start after the tenth completed turn.
s=ready();delete s.hp_unchanged_turns;delete s.last_hp_change_turn;s=end(s);assert.equal(s.hp_unchanged_turns,1);
s=ready();s.hp_unchanged_turns=9;s=act(s,s.active,'surrender',{},rng,uuid);assert.notEqual(s.winner,null);
console.log('DRAW: first-player opening draw skip, 夏 extra-draw skip, normal second-player draw, tenth-turn draw, damage/heal reset and legacy state passed');
