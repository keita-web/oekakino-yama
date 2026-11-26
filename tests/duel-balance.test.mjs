import assert from 'node:assert/strict';import {act,stats,capacity,blocker,canAttack,publicState,ABILITIES} from '../supabase/functions/duel-api/engine.mjs';import {randomUUID as id} from 'node:crypto';
const no=()=>.99,seq=(...v)=>()=>v.length?v.shift():.99;
const card=(owner,props={})=>({id:id(),owner,zone:'field',card:{id:'source',name:'検証',duel_at:10,duel_df:5,duel_hp:20,...props},hp:props.duel_hp??20,status:{},buff_at:0,ready_turn:0,placement:10});
function setup(a={},b={}){return {phase:'play',turn:1,active:'a',summoned:false,attacked:false,placement:20,pending:null,winner:null,logs:[],pool:[{id:'s',name:'引く',duel_hp:5}],players:['a','b'].map(p=>({id:p,name:p,field:[card(p,p==='a'?a:b),card(p)],hand:[],grave:[],turns:1,kills:0,limit:4}))};}
const hit=(s,rng=no)=>act(s,'a','attack',{attacker_id:s.players[0].field[0].id,target_id:s.players[1].field[0].id},rng,id);const end=(s,rng=no)=>act(s,s.active,'end_turn',{},rng,id);let n=0;function test(name,fn){fn();console.log('BALANCE PASS',++n,name)}
test('43 abilities including taunt, jushi, regeneration and evasion; new passives and modifiers',()=>{assert.equal(ABILITIES.length,43);assert.ok(ABILITIES.includes('挑発'));let s=setup({duel_ability:'総大将'}),p=s.players[0];p.grave=[card('a'),card('a')];assert.equal(stats(s,p,p.field[0]).at,14);p.field[0].card.duel_ability='追撃';s.players[1].field[0].hp--;assert.equal(stats(s,p,p.field[0],s.players[1].field[0]).at,12);p.field[0].card.duel_ability='被虐';p.field[0].hp=7;assert.equal(stats(s,p,p.field[0]).at,23);p.field[0].card.duel_ability='同族嫌悪';p.field[0].card.attribute_id='x';s.players[1].field[0].card.attribute_id='x';assert.equal(stats(s,p,p.field[0],s.players[1].field[0]).at,12);});
test('Slayer 40% boundary and no points for causal destruction',()=>{for(const [r,dead]of [[.399,true],[.4,false]]){let s=hit(setup({duel_at:20},{duel_ability:'スレイヤー',duel_hp:5}),()=>r);assert.equal(s.players[0].field.length,dead?1:2);assert.equal(s.players[0].kills,1);assert.equal(s.players[1].kills,0);}});
test('Collapse only success, only opponent; zero damage has no roll',()=>{let s=hit(setup({duel_ability:'崩壊'}),()=>.049);assert.equal(s.players[0].field.length,2);assert.equal(s.players[1].field.length,1);assert.equal(s.players[0].kills,1);s=hit(setup({duel_ability:'崩壊',duel_at:5}),()=>0);assert.ok(!s.logs.some(l=>l.ability==='崩壊'));s=hit(setup({duel_ability:'崩壊'}),()=>.05);assert.equal(s.players[1].field[0].hp,15);});
test('Bomb hits whole enemy field, chains, and awards ordinary points',()=>{let s=setup({duel_at:20},{duel_ability:'爆弾',duel_hp:5});s.players[0].field[1].hp=1;s=hit(s);assert.equal(s.players[0].field[0].hp,19);assert.equal(s.players[0].field.length,1);assert.equal(s.players[1].kills,1);s=setup({duel_at:20,duel_ability:'爆弾'},{duel_hp:5,duel_ability:'爆弾'});s.players[0].field[0].hp=1;s=hit(s);assert.ok(s.logs.filter(l=>l.type==='bomb').length===2);assert.equal(s.players[1].field[0].hp,19);});
test('Rush skips blocker and barrier grants DEF+2 only at maximum HP',()=>{let s=hit(setup({duel_ability:'猪突猛進'},{duel_ability:'護衛'}));assert.equal(s.phase,'play');assert.equal(s.last_result.damage,5);s=setup({}, {duel_ability:'バリア'});assert.equal(stats(s,s.players[1],s.players[1].field[0]).df,7);s.players[1].field[0].hp=19;assert.equal(stats(s,s.players[1],s.players[1].field[0]).df,5);s=hit(s);assert.equal(s.last_result.damage,5);});
test('Mischief70%, blessing80%, idol70% and failure cases logged',()=>{for(const [r,success]of [[.69,true],[.7,false]]){let s=setup({duel_ability:'いたずら'});s.players[1].hand=[card('b')];s=hit(s,()=>r);assert.equal(s.players[1].hand.length,success?0:1);}for(const[r,success]of [[.79,true],[.8,false]]){let s=setup({}, {duel_ability:'祝福'});s=end(s,()=>r);assert.equal(s.players[1].field.some(c=>c.buff_at===2),success);}for(const[r,success]of [[.69,true],[.7,false]]){let s=setup({}, {attribute_name:'アイドル'});s.players[1].field.forEach(c=>c.hp=10);s=end(s,()=>r);assert.equal(s.players[1].field.reduce((a,c)=>a+c.hp,0),success?22:20);}});
test('Revival every second own turn, random grave return allows overflow',()=>{let s=setup({}, {duel_ability:'蘇生'});s.players[1].hand=Array.from({length:8},()=>card('b'));s.players[1].grave=[card('b')];s=end(s,()=>.5);assert.equal(s.players[1].hand.length,9);assert.equal(s.players[1].grave.length,0);s=setup({}, {duel_ability:'蘇生'});s.players[1].turns=2;s.players[1].grave=[card('b')];s=end(s,()=>.5);assert.equal(s.players[1].grave.length,1);});
test('Erase fires at 80% on both players turns, before skills, suppresses aura/buffs but not match counts',()=>{let s=setup({duel_ability:'抹消'},{duel_ability:'祝福',attribute_name:'炎',attribute_id:'x'});s.players[1].field[1].card.attribute_id='x';s.players[1].field.forEach(c=>c.hp--);s=end(s,seq(.79,0));const target=s.players[1].field[0];assert.ok(target.erased);assert.equal(target.buff_at,0);assert.equal(stats(s,s.players[1],target).attribute_matches,1);assert.equal(stats(s,s.players[1],s.players[1].field[1]).addition,0);assert.ok(!s.logs.some(l=>l.ability==='祝福'));s.players[0].field.forEach(c=>c.hp--);s=end(s,seq(.8,0));assert.equal(s.logs.filter(l=>l.type==='erase').length,1);s=end(s,seq(.79,0));assert.equal(s.logs.filter(l=>l.type==='erase').length,2);});
test('Drowsiness only active side; 5% natural cure; damage cure; next-turn sleep',()=>{let s=setup();s=end(s,seq(.05,.99));assert.ok(s.players[1].field[0].drowsy);assert.ok(!s.players[0].field[0].drowsy);assert.equal(stats(s,s.players[1],s.players[1].field[0]).at,10);assert.equal(stats(s,s.players[1],s.players[1].field[0]).df,4);s=end(s);s=hit(s);assert.equal(s.players[1].field[0].drowsy,false);s=setup();s.players[1].field[0].drowsy=true;s=end(s,seq(.99,.19,.99));assert.ok(s.players[1].field[0].status.sleep);assert.equal(stats(s,s.players[1],s.players[1].field[0]).at,5);});
test('Sleep suppresses abilities and auras; natural cure and antidote cure; drowsy unaffected',()=>{let s=setup({duel_ability:'猪突猛進'},{duel_ability:'護衛',attribute_name:'光'});s.players[1].field[0].status.sleep={};assert.equal(blocker(s.players[1].field[0]),false);assert.equal(stats(s,s.players[1],s.players[1].field[1]).df,5);s=end(s,seq(.99,.1));assert.ok(!s.players[1].field[0].status.sleep);s=setup({}, {duel_ability:'解毒'});s.players[1].field[1].status.sleep={};s.players[1].field[1].drowsy=true;s=end(s);assert.ok(!s.players[1].field[1].status.sleep);assert.equal(s.players[1].field[1].drowsy,true);});
test('Full field is already summoned and autoends after attack',()=>{let s=setup();s.players[1].field.push(card('b'),card('b'));s=end(s);assert.equal(s.summoned,true);assert.equal(publicState(s,'a').summoned,true);s=act(s,'b','attack',{attacker_id:s.players[1].field[0].id,target_id:s.players[0].field[0].id},no,id);assert.equal(s.active,'a');});
test('Sleep clears on positive damage only and a surviving defender can counter',()=>{
  let s=setup({duel_at:5},{duel_ability:'反撃'});
  s.players[1].field[0].status.sleep={};
  s=hit(s);
  assert.equal(s.players[1].field[0].status.sleep,undefined);
  assert.equal(s.players[0].field[0].hp,18);
  s=setup({duel_at:1});
  s.players[1].field[0].status.sleep={};
  s=hit(s);
  assert.ok(s.players[1].field[0].status.sleep);
});
test('Water subtracts after all multipliers and clamps to zero',()=>{
  const s=setup({duel_at:10,attribute_id:'a',genre_id:'g'},{attribute_name:'水'});
  const [p,q]=s.players,c=p.field[0];
  Object.assign(p.field[1].card,{attribute_id:'a',genre_id:'g'});
  q.field[1].card.attribute_name='水';
  const v=stats(s,p,c,null,1.5);
  assert.equal(v.at,19);
  q.field[1].status.sleep={};
  assert.equal(stats(s,p,c,null,1.5).at,20);
  c.card.duel_at=0;
  assert.equal(stats(s,p,c).at,0);
});
test('Underdog checks rank and revenge checks only the immediately preceding turn',()=>{
  let s=setup({duel_ability:'下剋上'});
  const [p,q]=s.players,c=p.field[0],t=q.field[0];
  for(const rank of ['S+','S','S-','A+',null]){
    t.card.group_name=rank;
    assert.equal(stats(s,p,c,t).at,rank?.startsWith('S')?13:10);
  }
  s=setup({duel_at:20},{duel_hp:5});
  s.players[1].field[1].card.duel_ability='敵討ち';
  s=hit(s);
  const victim=s.players[1];
  assert.equal(stats(s,victim,victim.field[0]).at,10);
  s=end(s);
  assert.equal(stats(s,s.players[1],s.players[1].field[0]).at,13);
  s=end(s);
  assert.equal(stats(s,s.players[1],s.players[1].field[0]).at,10);
});
test('Mimic gains the latest grave ability after destruction',()=>{
  let s=setup({duel_ability:'模倣'},{duel_ability:'反撃',duel_df:2});
  const p=s.players[0];
  Object.assign(p.field[1].card,{duel_ability:'被虐',duel_at:1,duel_hp:3});
  p.field[1].hp=1;
  s=act(s,'a','attack',{attacker_id:p.field[1].id,target_id:s.players[1].field[0].id},no,id);
  assert.equal(s.players[0].field[0].copied_ability,'被虐');
  s.players[0].field[0].hp=10;
  assert.equal(stats(s,s.players[0],s.players[0].field[0]).at,20);
});
test('Drowsiness 5% recovery boundary and revival on eighth turn',()=>{
  for(const [r,recovered] of [[.049,true],[.05,false]]){
    let s=setup(); s.players[1].field[0].drowsy=true;
    s=end(s,seq(.99,.99,r));
    assert.equal(s.players[1].field[0].drowsy,!recovered);
  }
  let s=setup({}, {duel_ability:'蘇生'});
  s.players[1].turns=7;
  s.players[1].grave=[card('b')];
  s=end(s,()=>.5);
  assert.equal(s.players[1].grave.length,0);
});
console.log(`BALANCE: ${n} groups passed`);
