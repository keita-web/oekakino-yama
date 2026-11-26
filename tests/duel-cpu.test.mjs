import assert from 'node:assert/strict';
import {createCpuDuel,actWithCpu,getDuelView,chooseCpuAction,chooseCpuDeck} from '../supabase/functions/duel-api/cpu.mjs';
import {capacity} from '../supabase/functions/duel-api/engine.mjs';

const rng = () => .9;
let counter = 0;
const id = () => `card-${++counter}`;
const profile = {id:'source',name:'テスト',duel_at:15,duel_df:5,duel_hp:20};
function match(active) {
  const state = createCpuDuel({id:'human',display_name:'プレイヤー'}, [profile], null, rng, id);
  const [human,cpu] = state.players;
  state.phase = 'play';
  state.active = active === 'human' ? human.id : cpu.id;
  state.turn = 5;
  for (const side of state.players) {
    side.turns = 3;
    side.field.push(...side.hand.splice(0));
    for (const card of side.field) card.zone = 'field';
  }
  return state;
}

{
  const state = match('human');
  const [human,cpu] = state.players;
  const target = cpu.field[0];
  target.hp = 4;
  const guard = cpu.field[1];
  guard.card.duel_ability = '護衛';
  guard.card.duel_df = 16;
  const next = actWithCpu(state,human.id,'attack',{attacker_id:human.field[0].id,target_id:target.id},rng,id);
  assert.equal(next.phase,'play');
  assert.equal(next.last_result.target,guard.id);
  assert.equal(next.last_result.damage,0);
  assert.equal(next.players[1].field[0].hp,4);
  assert.equal(next.logs.at(-2).type,'attack');
  assert.ok(next.logs.some(event => event.type==='block'));
}

{
  const state = match('human');
  const [human,cpu] = state.players;
  human.field.length = 1;
  for (const card of cpu.field) card.card.duel_ability = '逆流';
  const next = actWithCpu(state,human.id,'end_turn',{},rng,id);
  assert.equal(next.phase,'ended');
  assert.equal(next.winner,cpu.id);
  assert.ok(next.logs.some(event => event.type==='move' && event.reason.startsWith('逆流')));
  assert.equal(next.players[1].kills,0);
  assert.equal(getDuelView(next,human.id).players[1].wins,1);
}

{
  const state = match('human');
  const [human,cpu] = state.players;
  human.field[0].card.duel_ability = '護衛';
  const next = actWithCpu(state,human.id,'end_turn',{},rng,id);
  assert.equal(next.phase,'block');
  assert.equal(next.pending.defender,human.id);
  assert.deepEqual(getDuelView(next,human.id).players[1].hand,[]);
  const resolved = actWithCpu(next,human.id,'block',{card_id:null},rng,id);
  assert.ok(resolved.phase==='ended'||resolved.active===human.id);
}
const limited=createCpuDuel({id:'human',display_name:'Player'},[profile],null,rng,id,{base_limit:6});assert.equal(capacity(limited.players[0]),6);assert.equal(capacity(limited.players[1]),6);
console.log('CPU DUEL: defensive redirection, backflow win, human response and shared host limit preserved');

{
 const state=match('cpu');
 const cpu=state.players[1];
 const locked=structuredClone(cpu.field[0]);
 locked.id='locked-return';locked.zone='hand';locked.hp=2;locked.preserve_hand_hp=true;locked.summon_available_turn=cpu.turns+1;
 cpu.hand=[locked];
 let view=getDuelView(state,cpu.id);
 assert.notEqual(chooseCpuAction(view)[0],'summon');
 cpu.turns++;
 view=getDuelView(state,cpu.id);
 assert.deepEqual(chooseCpuAction(view),['summon',{card_id:locked.id}]);
}
console.log('CPU DUEL: returned cards obey summon lock and retain injured-card valuation');

{
  const deck = Array.from({length:8},(_,i)=>({...profile,id:`cpu-deck-${i}`,name:`CPUデッキ${i}`}));
  const state = createCpuDuel({id:'human',display_name:'プレイヤー'}, [profile], null, rng, id, {
    cpu_deck_pool:deck,cpu_deck_name:'CPU用デッキ',cpu_deck_id:'deck-1'
  });
  assert.equal(state.cpu_deck_name,'CPU用デッキ');
  assert.equal(state.cpu_deck_id,'deck-1');
  assert.ok(state.players[1].deck_remaining.length < deck.length);
  assert.equal(getDuelView(state,'human').cpu_deck_name,'CPU用デッキ');
}

{
  const decks=[
    {id:'skip',name:'未選択',cards:[profile]},
    {id:'empty',name:'空デッキ',cards:[]},
    {id:'one',name:'一番目',cards:[profile]},
    {id:'two',name:'二番目',cards:[profile]}
  ];
  assert.equal(chooseCpuDeck(decks,()=>0).id,'one');
  assert.equal(chooseCpuDeck(decks,()=>.999).id,'two');
  assert.throws(()=>chooseCpuDeck(decks.slice(0,2),()=>0),/NO_CPU_DECKS/);
}
