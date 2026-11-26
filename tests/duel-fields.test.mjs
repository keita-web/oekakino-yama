import assert from 'node:assert/strict';
import {act,stats,publicState,FIELD_STATES,blocker,canAttack,createDuel} from '../supabase/functions/duel-api/engine.mjs';
import {randomUUID as id} from 'node:crypto';
const no=()=>.99,seq=(...values)=>()=>values.length?values.shift():.99;
const card=(owner,props={})=>({id:id(),owner,zone:'field',card:{id:'same-image',name:'検証',duel_at:10,duel_df:5,duel_hp:20,...props},hp:19,status:{},ready_turn:0,placement:3,buff_at:0});
function setup(name=null){return {phase:'play',field_effects:true,field_state:name?{name,started_turn:1,exchange:[]}:null,round_id:id(),turn:1,active:'a',summoned:false,attacked:false,placement:8,pending:null,winner:null,logs:[],pool:[{id:'s',name:'ドロー',duel_at:5,duel_df:5,duel_hp:20}],players:['a','b'].map(p=>({id:p,name:p,field:[card(p),card(p)],hand:[],grave:[],turns:1,kills:0,limit:4}))};}
const end=(s,rng=no)=>act(s,s.active,'end_turn',{},rng,id);
let count=0;const test=(label,fn)=>{fn();console.log('FIELD PASS',++count,label);};
test('Six states; 3% activation boundary, no replacement while active, 15% end boundary',()=>{
 assert.equal(FIELD_STATES.length,6);
 let s=end(setup(),seq(.029,0));assert.equal(s.field_state.name,'晴れ');assert.equal(s.field_state.started_turn,2);
 s=end(setup(),seq(.03));assert.equal(s.field_state,null);
 s=end(setup('晴れ'),seq(.15));assert.equal(s.field_state.name,'晴れ');assert.ok(!s.logs.some(x=>x.ability==='フィールド発動'));
 s=end(setup('晴れ'),seq(.149));assert.equal(s.field_state,null);
});
test('Sun +1 before matching multipliers; reverse swaps final values after water, drowsiness and modifiers',()=>{
 const s=setup('晴れ'),[p,q]=s.players,c=p.field[0];c.card.attribute_id='x';p.field[1].card.attribute_id='x';
 assert.equal(stats(s,p,c).at,13);assert.ok(stats(s,p,c).modifiers.some(m=>m.label==='晴れ'));
 s.field_state.name='あべこべ';c.buff_at=2;c.drowsy=true;q.field[0].card.attribute_name='水';
 const v=stats(s,p,c);assert.equal(v.at,4);assert.equal(v.df,13);assert.ok(v.stats_swapped);assert.equal(v.attribute_multiplier,1.2);
 p.field[1].card.duel_ability='結界';assert.equal(stats(s,p,c).at,13);assert.equal(stats(s,p,c).df,4);
});
test('Fog suppresses all attribute skills and auras, leaves matching counts and unique skills intact',()=>{
 let s=setup('霧'),[p,q]=s.players,c=p.field[0];c.card.attribute_name='風';c.ready_turn=5;
 assert.equal(canAttack(s,p,c),false);c.card.duel_ability='速攻';assert.equal(canAttack(s,p,c),true);
 c.card.attribute_name='闇';assert.equal(blocker(c,s),false);c.card.duel_ability='護衛';assert.equal(blocker(c,s),true);
 c.card.duel_ability=null;c.card.attribute_id='x';p.field[1].card.attribute_id='x';p.field[1].card.attribute_name='炎';q.field[0].card.attribute_name='水';
 assert.equal(stats(s,p,c).at,12);assert.equal(stats(s,p,c).attribute_multiplier,1.2);
 p.field[1].card.duel_ability='結界';assert.equal(stats(s,p,c).at,13);
 s.players[1].field[0].card.attribute_name='アイドル';s.players[1].field[1].card.attribute_name='夏';s=end(s);
 assert.ok(!s.logs.some(l=>['アイドル','夏'].includes(l.ability)));
});
test('Thunder picks among both fields before other skills, awards opposite player, roots/home/deaths follow normal flow',()=>{
 let s=setup('雷雨');const victim=s.players[0].field[0];victim.hp=1;
 s=end(s,seq(.99,0));assert.equal(s.players[1].kills,1);assert.equal(s.players[0].grave[0].id,victim.id);
 assert.ok(s.logs.findIndex(l=>l.type==='field_damage')<s.logs.findIndex(l=>l.type==='draw'));
 s=setup('雷雨');s.players[0].field[0].hp=1;s.players[0].field[0].card.duel_ability='根性';s=end(s,seq(.99,0,.1));assert.equal(s.players[0].field[0].hp,1);assert.equal(s.players[1].kills,0);
 s=setup('雷雨');s.players[0].field[0].hp=1;s.players[0].field[0].card.duel_ability='帰宅';s=end(s,seq(.99,0));assert.equal(s.players[0].hand.length,1);assert.equal(s.players[1].kills,1);
 s=setup('雷雨');s.players[0].field[1].card.duel_ability='結界';s=end(s,seq(.99,0));assert.equal(s.players[0].field[0].hp,19);
});
test('Poison fog rolls independently for all cards; antidote is later; 15% boundary; ultimate and barrier immunity',()=>{
 let s=setup('毒霧');s=end(s,seq(.99,.149,.15,.149,.15));
 assert.equal(s.players[0].field[0].status.poison.by,'b');assert.ok(!s.players[0].field[1].status.poison);
 assert.equal(s.players[1].field[0].status.poison.by,'a');assert.equal(s.players[1].field[0].hp,18);
 s=setup('毒霧');s.players[1].field[0].card.duel_ability='解毒';s=end(s,seq(.99,.99,.99,.1,.1));assert.ok(!s.players[1].field.some(c=>c.status.poison));assert.equal(s.players[1].field[1].hp,19);
 s=setup('毒霧');s.players[0].field[0].card.duel_ability='最終兵器';s.players[1].field[1].card.duel_ability='結界';s=end(s,seq(.99,.1));assert.ok(!s.players[0].field[0].status.poison);assert.ok(!s.players[1].field.some(c=>c.status.poison));
 s=setup('毒霧');s.players[1].field[0].hp=1;s=end(s,seq(.99,.99,.99,0,.99));assert.equal(s.players[0].kills,1);
});
test('Exchange preserves HP/status/unique identities; expiry restores surviving cards; owners do not change',()=>{
 let s=setup(),a=s.players[0].field[0],b=s.players[1].field[0];a.hp=17;b.hp=13;a.status.charm={by:'b'};
 s=end(s,seq(0,.99,0,0));const pa=s.players[0],pb=s.players[1];assert.equal(s.field_state.name,'前前前世');assert.equal(pa.field[1].id,b.id);assert.equal(pb.field[1].id,a.id);assert.equal(pb.field[1].hp,17);assert.equal(pb.field[1].owner,'a');assert.ok(pb.field[1].status.charm);
 const view=publicState(s,'b');assert.equal(view.players[0].hand.length,0);assert.equal(view.players[1].field.find(c=>c.id===a.id).controller_id,'b');
 s=end(s,seq(0,.99));assert.equal(s.field_state,null);assert.ok(s.players[0].field.some(c=>c.id===a.id&&c.hp===17));assert.ok(s.players[1].field.some(c=>c.id===b.id&&c.hp===13));
});
test('Exchange is prevented by either side barrier; later barrier restores pair',()=>{
 let s=setup();s.players[1].field[0].card.duel_ability='結界';const ids=s.players.map(p=>p.field.map(c=>c.id));s=end(s,seq(0,.99));assert.deepEqual(s.players.map(p=>p.field.map(c=>c.id)),ids);
 s=setup();s=end(s,seq(0,.99,0,0));s.players[1].field[0].card.duel_ability='結界';s=act(s,s.active,'end_turn',{},no,id);assert.equal(s.field_state.exchange.length,0);
});
test('Borrowed cards return to original owner on death/home/backflow; no expired resurrection from hand',()=>{
 let s=setup();s.players[0].field[0].card.duel_ability='帰宅';s.players[0].field[0].hp=1;s=end(s,seq(0,.99,0,0));
 const borrowed=s.players[1].field.find(c=>c.owner==='a');s.active='a';s.players[0].turns=5;s.players[0].field[0].ready_turn=0;
 s=act(s,'a','attack',{attacker_id:s.players[0].field[0].id,target_id:borrowed.id},no,id);assert.ok(s.players[0].hand.some(c=>c.id===borrowed.id));assert.equal(s.players[1].hand.length,1);assert.equal(s.players[0].kills,1);
 s=end(s,seq(0));assert.ok(!s.players[0].field.some(c=>c.id===borrowed.id));
 s=setup();s=end(s,seq(0,.99,0,0));s.active='a';s.players[0].turns=5;const attacker=s.players[0].field[0];attacker.card.duel_ability='逆流';attacker.card.duel_at=6;attacker.ready_turn=0;const target=s.players[1].field.find(c=>c.owner==='a');
 s=act(s,'a','attack',{attacker_id:attacker.id,target_id:target.id},no,id);assert.equal(s.phase,'backflow');s=act(s,'a','backflow',{return_card:true},no,id);assert.ok(s.players[0].hand.some(c=>c.id===target.id));
});
test('Home immediately returns a card to hand whenever it would enter the grave',()=>{
 let s=setup();const home=card('a');home.card.duel_ability='帰宅';home.placement=99;const homeId=home.id;s.players[0].field.push(card('a'),card('a'),home);s=act(s,'a','end_turn',{},no,id);const p=s.players[0];assert.ok(p.hand.some(c=>c.id===homeId));assert.ok(!p.grave.some(c=>c.id===homeId));assert.ok(!p.field.some(c=>c.id===homeId));assert.ok(s.logs.some(line=>line.type==='move'&&line.card_id===homeId&&line.zone==='hand'&&line.reason==='帰宅'));
});
test('Expiry capacity shrinks with no points; final state remains filtered and rematches reset field',()=>{
 let s=setup();s=end(s,seq(0,.99,0,0));const p=s.players[0],borrowed=p.field.find(c=>c.owner==='b');borrowed.card.duel_ability='祝詞';p.field.push(card('a'),card('a'),card('a'));s.players[1].field.find(c=>c.owner==='a').card.duel_ability='祝詞';
 s=end(s,seq(0));assert.ok(s.players.every(p=>p.field.length<=p.limit));assert.ok(s.players.every(p=>p.kills===0));
 const fresh=createDuel([{id:'a',display_name:'A'},{id:'b',display_name:'B'}],[{id:'x'}],no,id);assert.equal(fresh.field_state,null);assert.ok(fresh.field_effects);
});
test('Field damage victory stops later skills and draw; disabled legacy rounds preserve previous RNG order',()=>{
 let s=setup('雷雨');s.players[1].kills=2;s.players[0].field[0].hp=1;s.players[1].field[0].card.duel_ability='祝福';s=end(s,seq(.99,0));assert.equal(s.phase,'ended');assert.equal(s.winner,'b');assert.ok(!s.logs.some(l=>l.ability==='祝福'));assert.ok(!s.logs.some(l=>l.type==='draw'));
 s=setup();delete s.field_effects;s=end(s,seq(0,0));assert.equal(s.field_state,null);assert.ok(!s.logs.some(l=>l.type==='field_random'));
});
console.log('FIELD EFFECTS:',count,'groups passed');
