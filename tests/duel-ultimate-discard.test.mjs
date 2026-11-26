import assert from 'node:assert/strict';
import {createDuel as createDuelWithFields,act,publicState} from '../supabase/functions/duel-api/engine.mjs';
const createDuel=(...args)=>{const state=createDuelWithFields(...args);state.field_effects=false;return state;};
import {randomUUID} from 'node:crypto';
const no=()=>.9;
const source={id:'source',name:'検証',duel_at:6,duel_df:5,duel_hp:20};
function setup(ability='最終兵器'){
 const state=createDuel([{id:'a',display_name:'A'},{id:'b',display_name:'B'}],[source],no,randomUUID);
 state.phase='play';state.active='a';state.turn=1;
 for(const side of state.players){
  side.turns=1;side.field=side.hand.splice(0,2);
  for(const card of side.field){card.zone='field';card.ready_turn=0;card.placement=++state.placement;}
 }
 state.players[0].field[0].card.duel_ability=ability;
 return state;
}
const end=(state,rng=no)=>act(state,state.active,'end_turn',{},rng,randomUUID);
{
 let state=setup();
 for(let n=1;n<=9;n++){state.last_hp_change_turn=state.turn;state=end(state);state.last_hp_change_turn=state.turn;state=end(state);assert.equal(state.players[0].field[0].damage_free_turns,n);assert.notEqual(state.phase,'ended');}
 state.last_hp_change_turn=state.turn;state=end(state);state.last_hp_change_turn=state.turn;state=end(state);
 assert.equal(state.phase,'ended');assert.equal(state.winner,'a');
 assert.equal(state.players[0].kills,2);assert.equal(state.players[1].field.length,0);
 assert.equal(state.logs.find(x=>x.type==='ultimate').turn,21);
 assert.ok(!state.logs.some(x=>x.type==='draw_result'));
}
{
 let state=setup();
 for(let n=0;n<3;n++)state=end(state);
 assert.equal(state.active,'b');
 state=act(state,'b','attack',{attacker_id:state.players[1].field[0].id,target_id:state.players[0].field[0].id},no,randomUUID);
 assert.equal(state.players[0].field[0].damage_free_turns,0);
 state=end(state);
 assert.equal(state.players[0].field[0].damage_free_turns,0);
 state=end(state);
 assert.equal(state.players[0].field[0].damage_free_turns,0);
 state=end(state);
 assert.equal(state.players[0].field[0].damage_free_turns,1);
 state=setup();state.active='b';state.players[1].field[0].card.duel_at=1;
 state.players[0].field[0].damage_free_turns=3;
 state=act(state,'b','attack',{attacker_id:state.players[1].field[0].id,target_id:state.players[0].field[0].id},no,randomUUID);
 assert.equal(state.last_result.damage,0);
 assert.equal(state.players[0].field[0].damage_free_turns,3);
 state=end(state);assert.equal(state.players[0].field[0].damage_free_turns,4);
}
{
 let state=setup();
 state.players[1].field[0].card.duel_ability='毒';
 state.players[1].field[1].card.duel_ability='抹消';
 state.players[0].field[0].drowsy=true;
 state=end(state,()=>.15);
 state=act(state,'b','attack',{attacker_id:state.players[1].field[0].id,target_id:state.players[0].field[0].id},()=>.15,randomUUID);
 assert.deepEqual(state.players[0].field[0].status,{});
 assert.equal(state.players[0].field[0].erased,false);
 state=end(state,()=>.15);
 assert.equal(state.players[0].field[0].status.sleep,undefined);
 assert.ok(state.logs.some(x=>x.type==='ultimate_immunity'));
}
{
 let state=setup();
 for(const card of state.players[1].field)card.card.duel_ability='根性';
 for(let n=0;n<20;n++){state.last_hp_change_turn=state.turn;state=end(state,()=>.15);}
 assert.notEqual(state.phase,'ended');
 assert.equal(state.logs.filter(x=>x.type==='ultimate').length,1);
 assert.equal(state.players[0].field[0].damage_free_turns,10);
 assert.ok(state.players[1].field.every(x=>x.hp===1));
}
{
 let state=setup(null);
 state.players[0].hand=Array.from({length:8},()=>({...structuredClone(state.players[0].field[0]),id:randomUUID(),zone:'hand',card:{...source,name:'SECRET_DISCARD'}}));
 const ids=state.players[0].hand.map(x=>x.id);
 state=act(state,'a','discard',{card_id:ids[0]},no,randomUUID);
 state=act(state,'a','discard',{card_id:ids[1]},no,randomUUID);
 assert.equal(state.players[0].hand.length,6);
 assert.equal(state.players[0].grave.length,0);assert.equal(state.players[0].kills,0);
 assert.throws(()=>act(state,'a','discard',{card_id:ids[2]},no,randomUUID),/DISCARD_REQUIRES_SEVEN/);
 assert.throws(()=>act(state,'b','discard',{card_id:ids[2]},no,randomUUID),/NOT_YOUR_TURN/);
 assert.ok(!JSON.stringify(publicState(state,'b')).includes('SECRET_DISCARD'));
 assert.ok(!JSON.stringify(state.logs).includes('SECRET_DISCARD'));
}
console.log('ULTIMATE/DISCARD: ten owner-turn starts, damage/zero boundaries, one-shot activation, immunity, root, draw priority, hand cap and privacy passed');
