import assert from 'node:assert/strict';
import {stats,act} from '../supabase/functions/duel-api/engine.mjs';
import {randomUUID as id} from 'node:crypto';
const card=(owner,props={})=>({id:id(),source_id:'source',owner,zone:'field',card:{id:'source',name:'カード',duel_at:10,duel_df:5,duel_hp:20,...props},hp:20,status:{},buff_at:0});
function setup(a,b){return {phase:'play',turn:1,players:[{id:'a',field:a,hand:[],grave:[],kills:0,turns:1,limit:7},{id:'b',field:b,hand:[],grave:[],kills:0,turns:1,limit:7}]};}
let s=setup([card('a',{duel_ability:'魔王'}),card('a',{group_name:'S+'})],[card('b')]);
assert.equal(stats(s,s.players[0],s.players[0].field[1]).at,11);
assert.equal(stats(s,s.players[0],s.players[0].field[1]).df,6);
s=setup([card('a',{duel_ability:'女神'}),card('a',{race_names:[{name:'勇者'}]})],[card('b')]);
assert.equal(stats(s,s.players[0],s.players[0].field[1]).at,11);
s=setup([card('a',{duel_ability:'ダビダンス'}),card('a')],[card('b',{attribute_name:'炎'})]);
assert.equal(stats(s,s.players[1],s.players[1].field[0]).at,9);
s.players[0].field.push(card('a',{duel_ability2:'ダビダンス'}));
assert.equal(stats(s,s.players[1],s.players[1].field[0]).at,7);
console.log('NEW ABILITIES: 3 scenario groups passed');

// Duplicate probabilistic slots are evaluated once per slot, including death triggers.
{
  const make=(owner,props={})=>({id:id(),source_id:'s',owner,zone:'field',card:{id:'s',name:'カード',duel_at:20,duel_df:5,duel_hp:20,...props},hp:props.duel_hp??20,status:{},buff_at:0,ready_turn:0,placement:10});
  let state={phase:'play',turn:1,active:'a',summoned:false,attacked:false,placement:10,pending:null,winner:null,logs:[],pool:[{id:'s',name:'引く',duel_hp:5}],players:[
    {id:'a',name:'A',field:[make('a'),make('a')],hand:[],grave:[],kills:0,turns:1,limit:4},
    {id:'b',name:'B',field:[make('b',{duel_hp:5,duel_ability:'根性',duel_ability2:'根性'}),make('b')],hand:[],grave:[],kills:0,turns:1,limit:4}
  ]};
  const target=state.players[1].field[0];
  state=act(state,'a','attack',{attacker_id:state.players[0].field[0].id,target_id:target.id},(()=>{const rolls=[.25,.15];return()=>rolls.shift()??.99;})(),id);
  assert.equal(state.players[1].field[0].hp,1);
  assert.equal(state.logs.filter(x=>x.ability==='根性').length,2);
}
{
  const make=(owner,props={})=>({id:id(),source_id:'s',owner,zone:'field',card:{id:'s',name:'カード',duel_at:20,duel_df:5,duel_hp:20,...props},hp:props.duel_hp??20,status:{},buff_at:0,ready_turn:0,placement:10});
  let state={phase:'play',turn:1,active:'a',summoned:false,attacked:false,placement:10,pending:null,winner:null,logs:[],pool:[{id:'s',name:'引く',duel_hp:5}],players:[
    {id:'a',name:'A',field:[make('a'),make('a')],hand:[],grave:[],kills:0,turns:1,limit:4},
    {id:'b',name:'B',field:[make('b',{duel_hp:5,duel_ability:'爆弾',duel_ability2:'爆弾'}),make('b')],hand:[],grave:[],kills:0,turns:1,limit:4}
  ]};
  state=act(state,'a','attack',{attacker_id:state.players[0].field[0].id,target_id:state.players[1].field[0].id},()=>.99,id);
  assert.equal(state.logs.filter(x=>x.type==='bomb').length,2);
}
console.log('DUPLICATE PROBABILITY: independent root checks and duplicate bomb triggers passed');

// A duplicated Ultimate Weapon owns an independent ten-start counter per slot.
{
  const make=(owner,props={})=>({id:id(),source_id:'s',owner,zone:'field',card:{id:'s',name:'最終兵器カード',duel_at:10,duel_df:5,duel_hp:20,...props},hp:20,status:{},buff_at:0,ready_turn:0,placement:10});
  let state={phase:'play',turn:1,active:'a',summoned:false,attacked:false,placement:10,pending:null,winner:null,logs:[],pool:[{id:'s',name:'引く',duel_hp:5}],players:[
    {id:'a',name:'A',field:[make('a',{duel_ability:'最終兵器',duel_ability2:'最終兵器'})],hand:[],grave:[],kills:0,turns:1,limit:4},
    {id:'b',name:'B',field:[make('b'),make('b')],hand:[],grave:[],kills:0,turns:1,limit:4}
  ]};
  const pass=()=>.99;
  for(let n=0;n<9;n++){state.last_hp_change_turn=state.turn;state=act(state,'a','end_turn',{},pass,id);state.last_hp_change_turn=state.turn;state=act(state,'b','end_turn',{},pass,id);}
  assert.deepEqual(state.players[0].field[0].ultimate_slot_counts,[9,9,0,0]);
  state.last_hp_change_turn=state.turn;state=act(state,'a','end_turn',{},pass,id);state.last_hp_change_turn=state.turn;state=act(state,'b','end_turn',{},pass,id);
  assert.equal(state.players[0].field[0].ultimate_slot_fired[0],true);
  assert.equal(state.players[0].field[0].ultimate_slot_counts[1],9);
  assert.equal(state.logs.filter(x=>x.type==='ultimate').length,1);
}
console.log('DUPLICATE ULTIMATE: per-slot counters and activation passed');
