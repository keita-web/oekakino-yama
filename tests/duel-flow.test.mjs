import assert from 'node:assert/strict';import {createDuel as createDuelWithFields,act,canAttack,publicState} from '../supabase/functions/duel-api/engine.mjs';
const createDuel=(...args)=>{const state=createDuelWithFields(...args);state.field_effects=false;return state;};import {randomUUID as uuid} from 'node:crypto';
const rng=()=>.99,base=(extra={})=>({id:'src',display_name:'検証',name:'検証',storage_path:'x.png',duel_at:10,duel_df:5,duel_hp:20,...extra});
function ready(a={},b={}){const s=createDuel([{id:'a',display_name:'A'},{id:'b',display_name:'B'}],[base()],rng,uuid);s.phase='play';s.active='a';s.turn=1;for(const p of s.players){p.turns=1;p.field=p.hand.splice(0,2);for(const c of p.field){c.zone='field';c.ready_turn=0;c.placement=++s.placement;}}Object.assign(s.players[0].field[0].card,a);Object.assign(s.players[1].field[0].card,b);return s;}
const summon=s=>act(s,'a','summon',{card_id:s.players[0].hand[0].id},rng,uuid),attack=s=>act(s,'a','attack',{attacker_id:s.players[0].field[0].id,target_id:s.players[1].field[0].id},rng,uuid);
for(const props of [{},{duel_ability:'速攻'},{attribute_name:'風'}]){let s=createDuel([{id:'a',display_name:'A'},{id:'b',display_name:'B'}],[base(props)],rng,uuid);s=act(s,'a','initial',{card_id:s.players[0].hand[0].id},rng,uuid);s=act(s,'b','initial',{card_id:s.players[1].hand[0].id},()=>0,uuid);for(let i=0;i<2;i++){const p=s.players.find(p=>p.id===s.active);assert.equal(canAttack(s,p,p.field[0]),!!(props.duel_ability||props.attribute_name));s=act(s,p.id,'end_turn',{},rng,uuid);}assert.equal(canAttack(s,s.players[0],s.players[0].field[0]),true);}
let s=ready();s.players[0].field[0].buff_at=2;s=attack(summon(s));assert.equal(s.active,'b');assert.equal(s.turn,2);assert.equal(s.players[0].field[0].buff_at,0);assert.equal(s.players[1].hand.length,2);assert.equal(s.logs.filter(l=>l.type==='auto_turn_end').length,1);
s=summon(attack(ready()));assert.equal(s.active,'b');assert.equal(s.turn,2);
s=attack(ready());assert.equal(s.active,'a');assert.equal(s.turn,1);s=summon(ready());assert.equal(s.active,'a');
s=attack(summon(ready({}, {duel_ability:'護衛'})));assert.equal(s.phase,'block');assert.equal(s.turn,1);s=act(s,'b','block',{card_id:null},rng,uuid);assert.equal(s.active,'b');assert.equal(s.turn,2);
s=attack(summon(ready({duel_ability:'逆流'})));assert.equal(s.phase,'backflow');assert.equal(s.turn,1);s=act(s,'a','backflow',{return_card:false},rng,uuid);assert.equal(s.active,'b');assert.equal(s.turn,2);
s=attack(summon(ready({}, {duel_df:20})));assert.equal(s.last_result.damage,0);assert.equal(s.active,'b');
s=ready({duel_at:20},{duel_hp:5});s.players[1].field.length=1;s.players[1].field[0].hp=5;s=attack(summon(s));assert.equal(s.phase,'ended');assert.equal(s.turn,1);assert.equal(s.logs.filter(l=>l.type==='auto_turn_end').length,0);
for(const phase of ['initial','play','block','backflow']){s=ready();s.phase=phase;s.pending=phase==='block'?{by:'a',defender:'b'}:null;s=act(s,'b','surrender',{},rng,uuid);assert.equal(s.winner,'a');assert.equal(s.phase,'ended');assert.equal(s.pending,null);assert.equal(s.players.length,2);assert.throws(()=>act(s,'b','surrender',{},rng,uuid),/DUEL_ENDED/);const v=publicState(s,'b',1,[{id:'b',duel_losses:1}]);assert.equal(v.players[1].losses,1);}
console.log('DUEL FLOW: initial sickness for both sides and speed exceptions; summon/attack in either order, pending choices, 0-damage auto-turn, victory stop, surrender in every phase and retained losses passed');

// All-sick fields skip the attack slot, and a legal speed summon stays attackable.
for(const props of [{},{duel_ability:'速攻'},{attribute_name:'風'}]){
 let state=createDuel([{id:'a',display_name:'A'},{id:'b',display_name:'B'}],[base()],rng,uuid);
 state=act(state,'a','initial',{card_id:state.players[0].hand[0].id},rng,uuid);
 state=act(state,'b','initial',{card_id:state.players[1].hand[0].id},()=>0,uuid);
 assert.equal(publicState(state,'a').attacked,true);
 assert.equal(publicState(state,'a').attack_skipped_sickness,true);
 const incoming=state.players[0].hand[0];
 Object.assign(incoming.card,props);
 state=act(state,'a','summon',{card_id:incoming.id},rng,uuid);
 if(props.duel_ability||props.attribute_name){
  assert.equal(state.active,'a');
  assert.equal(publicState(state,'a').attacked,false);
  assert.equal(canAttack(state,state.players[0],state.players[0].field.at(-1)),true);
 }else{
  assert.equal(state.active,'b');
  assert.equal(state.turn,2);
  assert.ok(state.logs.some(x=>x.type==='auto_turn_end'&&x.message.includes('すべて召喚酔い')));
 }
}
{
 const state=ready();
 for(const c of state.players[0].field)c.stun_until=4;
 assert.equal(publicState(state,'a').attack_skipped_sickness,false);
 state.players[0].field.length=0;
 assert.equal(publicState(state,'a').attack_skipped_sickness,false);
}
console.log('DUEL FLOW: all-sick attack skipped, summon auto-end, speed/wind exceptions, stun and empty-field boundaries passed');
