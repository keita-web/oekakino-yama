// Authoritative duel rules. Runs only in the Edge Function; random/IDs injectable for tests.
export const ABILITIES=["加護", "根性", "反撃", "貫通", "魅了", "祝福", "追撃", "吸血", "祝詞", "手品", "いたずら", "渾身の一撃", "速攻", "護衛", "逆流", "帰宅", "総大将", "毒", "解毒", "スレイヤー", "崩壊", "起死回生", "ワイドレンジ", "爆弾", "猪突猛進", "被虐", "抹消", "蘇生", "バリア", "同族嫌悪", "下剋上", "敵討ち", "模倣", "最終兵器", "結界", "挑発", "呪子", "超再生", "回避", "アイドルマスター", "魔王", "女神", "ダビダンス"];
export const ATTRIBUTES=['アイドル','ツンデレ','メスガキ','光','夏','水','炎','花','闇','電気','風','土','毒','幻想','鋭利','格闘'];
export const BONUS=[1,1.2,1.4,1.8,2.4,3];
export const fail=code=>{throw Error(code)};
const copy=x=>structuredClone(x);
const other=(s,id)=>s.players.find(p=>p.id!==id);
const player=(s,id)=>s.players.find(p=>p.id===id)||fail('NOT_A_PARTICIPANT');
const rawAbilities=c=>[c?.card?.duel_ability,c?.card?.duel_ability2,c?.card?.duel_ability3,c?.card?.duel_ability4].filter(Boolean);
const rawAbilitySlots=c=>[c?.card?.duel_ability,c?.card?.duel_ability2,c?.card?.duel_ability3,c?.card?.duel_ability4].map(name=>name==='模倣'?(c?.copied_ability??null):name);
const ultimate=c=>rawAbilities(c).includes('最終兵器')||(rawAbilities(c).includes('模倣')&&c.copied_ability==='最終兵器');
const suppressed=c=>!!c.status?.sleep||!!c.erased;
function ability(c){
 if(suppressed(c))return null;
 const names=rawAbilities(c);
 return names[0]==='模倣'?(c.copied_ability??null):names[0]??null;
}
function abilityNames(c){
 if(!c||suppressed(c))return [];
 const names=rawAbilities(c);
 return names.map(name=>name==='模倣'?(c.copied_ability??null):name).filter(Boolean);
}
function hasAbility(c,name){return abilityNames(c).includes(name);}
function abilityCount(c,name){return abilityNames(c).filter(x=>x===name).length;}
function refreshMimic(p,s){
 const top=p.grave.at(-1);
 const candidates=rawAbilities(top).filter(name=>name&&name!=='模倣'&&ABILITIES.includes(name));
 for(const card of p.field)if(rawAbilities(card).includes('模倣')){
  const next=candidates.length?candidates[Math.floor(Math.random()*candidates.length)]:null;
  if(card.copied_ability!==next){card.damage_free_turns=0;card.ultimate_slot_counts=[0,0,0,0];card.ultimate_slot_fired=[];card.ultimate_slot_last_start_turn=[];}
  card.copied_ability=next;
  if(ultimate(card)&&(card.erased||Object.keys(card.status).length)){
   card.status={};card.erased=false;card.charm_blocked=false;
   log(s,'ultimate_immunity',`${card.card.name}が最終兵器を模倣し、状態異常と抹消を解除`,{card_id:card.id});
  }
 }
}
export const FIELD_STATES=['晴れ','雷雨','あべこべ','霧','毒霧','前前前世'];
const controller=(s,c)=>s.players.find(p=>p.field.some(x=>x.id===c.id));
const protectedSide=p=>!!p?.field.some(c=>hasAbility(c,'結界'));
const fieldApplies=(s,c,name)=>s?.field_state?.name===name&&!protectedSide(controller(s,c));
const attribute=(c,s)=>suppressed(c)||fieldApplies(s,c,'霧')?null:c.card.attribute_name;
const field=(p,id)=>p.field.find(c=>c.id===id)||fail('INVALID_TARGET');
export const capacity=p=>(p.base_limit??4)+p.field.filter(c=>hasAbility(c,'祝詞')).length;
export const speed=(c,s)=>hasAbility(c,'速攻')||attribute(c,s)==='風';
export const blocker=(c,s)=>!c.status?.evade&&(hasAbility(c,'護衛')||attribute(c,s)==='土');
const base=(c,key)=>Number(c.card['duel_'+key]??5);
const log=(s,type,message,extra={})=>{
 // Count *actual* HP changes (damage or effective healing), not status changes,
 // failed healing, or HP reset when a card returns to its hand/grave.
 if((typeof extra.before==='number'&&typeof extra.after==='number'&&extra.before!==extra.after)||
    (type==='collapse'&&(extra.attacker_before!==0||extra.target_before!==0))){s.last_hp_change_turn=s.turn;s.hp_unchanged_turns=0;}
 s.logs.push({turn:s.turn,type,message,...extra});
};
function roll(s,rng,ability,chance,card){const r=rng(),success=r<chance;log(s,'random',`${card.card.name}の${ability}：${success?'成功':'失敗'}`,{ability,chance,success,roll:r,card_id:card.id});return success;}
function choose(list,rng){return list[Math.min(list.length-1,Math.floor(rng()*list.length))];}
function clean(c,zone){c.zone=zone;c.hp=base(c,'hp');c.status={};c.stun_until=0;c.charm_blocked=false;c.buff_at=0;c.ready_turn=0;c.placement=0;c.drowsy=false;c.erased=false;c.damage_free_turns=0;c.ultimate_slot_counts=[0,0,0,0];c.ultimate_slot_fired=[];c.ultimate_slot_last_start_turn=[];c.last_damage_turn=0;delete c.copied_ability;delete c.ultimate_last_start_turn;delete c.summon_available_turn;delete c.preserve_hand_hp;delete c.field_exchange_id;return c;}
function draw(s,p,rng,id,pool=s.pool){if(p.id===s.first_player_id&&p.turns===1){log(s,'draw_skip',`${p.name}：先攻の1ターン目のためドローなし`,{player:p.id,reason:'first_turn'});return false;}if(p.hand.length>=7){log(s,'draw_skip',`${p.name}：手札が7枚以上のためドローなし`);return false;}const personal=Array.isArray(p.deck_remaining);const source=personal?p.deck_remaining:pool;if(!source.length)fail(personal?'DUEL_DECK_EMPTY':'NOT_ENOUGH_CARDS');const index=Math.min(source.length-1,Math.floor(rng()*source.length));const card=copy(source[index]);if(personal)source.splice(index,1);const c=clean({id:id(),source_id:card.id,owner:p.id,card},'hand');p.hand.push(c);log(s,'draw',`${p.name}が1枚ドロー（手札${p.hand.length}枚）`,{player:p.id,hand_count:p.hand.length,deck_remaining:personal?source.length:null});return true;}
function heal(s,c,n,ability){const before=c.hp;c.hp=Math.min(base(c,'hp'),c.hp+n);log(s,'heal',`${c.card.name}：${ability}でHP ${before}→${c.hp}（回復${c.hp-before}）`,{card_id:c.id,before,after:c.hp,amount:c.hp-before,ability});}
function damageHP(s,c,n,type,message,extra={}){const before=c.hp;let amount=Math.max(0,n);c.hp-=amount;if(amount>0){c.damage_free_turns=0;c.ultimate_slot_counts=[0,0,0,0];c.last_damage_turn=s.turn;}if(amount>0&&c.status?.sleep){delete c.status.sleep;log(s,'status_clear',`${c.card.name}がダメージで寝落ちから回復`,{card_id:c.id,status:'sleep'});}if(amount>0&&c.drowsy){c.drowsy=false;log(s,'drowsy_clear',`${c.card.name}の眠気がダメージで解除`,{card_id:c.id});}log(s,type,message+`、ダメージ${amount}（HP ${before}→${c.hp}）`,{...extra,card_id:c.id,before,after:c.hp,damage:amount});return amount;}
function transfer(s,p,c,zone,reason,preserveHP=false){
 const remainingHP=c.hp,destination=player(s,c.owner);
 // 帰宅 applies whenever an active card would enter the grave, not only on destruction.
 const actualZone=zone==='grave'&&hasAbility(c,'帰宅')?'hand':zone;
 const actualReason=actualZone==='hand'&&zone==='grave'?'帰宅':reason;
 for(const side of s.players)for(const kind of ['field','hand','grave'])side[kind]=side[kind].filter(x=>x.id!==c.id);
 clean(c,actualZone);
 if(preserveHP){c.hp=remainingHP;c.preserve_hand_hp=true;c.summon_available_turn=destination.turns+2;}
 destination[actualZone].push(c);
 for(const side of s.players)refreshMimic(side,s);
 log(s,'move',`${c.card.name}を${actualZone==='hand'?'手札':'墓地'}へ（${actualReason}）`,{card_id:c.id,player:destination.id,zone:actualZone,reason:actualReason});
}
function destroy(s,p,c,killer,rng,reason,cause=null,effects=[]){if(c.hp>0)return false;const deathAbilities=abilityNames(c);let survived=false;for(let n=0;n<deathAbilities.filter(name=>name==='根性').length;n++)if(roll(s,rng,'根性',.2,c)){survived=true;break;}if(survived){c.hp=1;c.drowsy=false;log(s,'survive',`${c.card.name}がHP1で生存`,{card_id:c.id});return false;}const deathAbility=deathAbilities.includes('帰宅')?'帰宅':null;if(p.last_card_destroyed_turn!==s.turn){
 p.previous_card_destroyed_turn=p.last_card_destroyed_turn;
 p.last_card_destroyed_turn=s.turn;
}log(s,'destroy',`${c.card.name}が破壊された（${reason}）`,{card_id:c.id,reason});transfer(s,p,c,deathAbility==='帰宅'?'hand':'grave',deathAbility==='帰宅'?'帰宅':reason);if(killer){const k=player(s,killer);k.kills++;log(s,'kill',`${k.name}の撃破数：${k.kills}`,{player:k.id,kills:k.kills});}for(const name of deathAbilities)if(name==='スレイヤー'||name==='爆弾')effects.push({owner:p.id,card:c,source:cause,ability:name});return true;}
function shrink(s){for(const p of s.players){let limit=capacity(p);if(p.limit!==limit){log(s,'capacity',`${p.name}のバトルゾーン上限：${limit}`,{player:p.id,limit});p.limit=limit;}while(p.field.length>capacity(p)){const last=[...p.field].sort((a,b)=>b.placement-a.placement)[0];transfer(s,p,last,'grave','祝詞による上限超過（撃破数は増えない）');limit=capacity(p);if(p.limit!==limit){p.limit=limit;log(s,'capacity',`${p.name}のバトルゾーン上限：${limit}`,{player:p.id,limit});}}}}
function flushDeaths(s,effects,rng,attackEvent=false){let budget=1000;while(effects.length&&s.phase!=='ended'){if(--budget<0)fail('EFFECT_LIMIT');const effect=effects.shift(),p=player(s,effect.owner),q=other(s,p.id);if(effect.ability==='爆弾'){log(s,'bomb',`${effect.card.card.name}の爆弾：相手全体に1ダメージ`);const victims=[...q.field];for(const target of victims)damageHP(s,target,1,'bomb_damage','爆弾で1ダメージ',{source:effect.card.id});for(const target of victims)if(q.field.includes(target))destroy(s,q,target,p.id,rng,'爆弾',effect.card.id,effects);shrink(s);if(!attackEvent)victory(s);continue;}const target=q.field.find(c=>c.id===effect.source);if(!target){log(s,'slayer_skip',`${effect.card.card.name}のスレイヤー：原因のカードが場にいないため不発`);continue;}if(roll(s,rng,'スレイヤー',.4,effect.card)){const before=target.hp;target.hp=0;log(s,'slayer',`${effect.card.card.name}のスレイヤー：道連れ（撃破数なし）`,{card_id:target.id,before,after:0,source:effect.card.id});destroy(s,q,target,null,rng,'スレイヤー',effect.card.id,effects);shrink(s);if(!attackEvent)victory(s);}}}
function finishDraw(s){
 s.phase='ended';s.winner=null;s.reason='双方のHPが10ターン連続で変動しなかったため引き分け';s.pending=null;
 log(s,'draw_result',s.reason,{stagnant_turns:10,kills:s.players.map(p=>({id:p.id,kills:p.kills}))});
}
function finish(s,winner,reason){s.phase='ended';s.winner=winner;s.reason=reason;s.pending=null;log(s,'victory',`${player(s,winner).name}の勝利：${reason}`,{winner,reason,kills:s.players.map(p=>({id:p.id,kills:p.kills}))});}
function victory(s,attackEvent=false){if(s.phase==='initial'||s.phase==='ended')return;const candidates=s.players.filter(p=>p.kills>=3||other(s,p.id).field.length===0);if(!candidates.length)return;const winner=candidates.length===2&&attackEvent?s.last_attacker:candidates[0].id;const p=player(s,winner);finish(s,winner,candidates.length===2&&attackEvent?'同一攻撃イベントの同時勝利：最後の攻撃者を優先':p.kills>=3?'相手カードを3枚撃破':'相手バトルゾーンが0枚');}
export function stats(s,p,c,target=null,abilityMultiplier=1){const op=other(s,p.id);let addition=c.erased?0:(c.buff_at||0);const raceNames=Array.isArray(c.card.race_names)?c.card.race_names.map(r=>typeof r==='string'?r:r?.name).filter(Boolean):[];if(raceNames.includes('アイドル'))addition+=p.field.reduce((sum,x)=>sum+abilityCount(x,'アイドルマスター'),0);if(raceNames.includes('勇者'))addition+=p.field.reduce((sum,x)=>sum+abilityCount(x,'女神'),0);if(c.card.group_name==='S+')addition+=p.field.reduce((sum,x)=>sum+abilityCount(x,'魔王'),0);if(hasAbility(c,'被虐'))addition+=Math.max(0,base(c,'hp')-c.hp)*abilityCount(c,'被虐');if(hasAbility(c,'同族嫌悪')&&target&&c.card.attribute_id&&c.card.attribute_id===target.card.attribute_id)addition+=2*abilityCount(c,'同族嫌悪');if(!hasAbility(c,'呪子'))addition+=p.field.filter(x=>attribute(x,s)==='炎').length;if(fieldApplies(s,c,'晴れ'))addition+=1;
 const waterPenalty=op.field.filter(x=>attribute(x,s)==='水').length;const darkPenalty=op.field.filter(x=>attribute(x,s)==='闇').length;const dancePenalty=attribute(c,s)==='炎'?op.field.reduce((sum,x)=>sum+abilityCount(x,'ダビダンス')*2,0):0;
 if(hasAbility(c,'下剋上')&&['S+','S','S-'].includes(target?.card.group_name))addition+=3*abilityCount(c,'下剋上');
 const previousTurn=s.turn-1;
 if(hasAbility(c,'敵討ち')&&(p.last_card_destroyed_turn===previousTurn||p.previous_card_destroyed_turn===previousTurn))addition+=3*abilityCount(c,'敵討ち');
if(attribute(c,s)==='ツンデレ'&&c.hp<base(c,'hp'))addition+=3;if(hasAbility(c,'総大将'))addition+=p.grave.length*2*abilityCount(c,'総大将');if(target&&hasAbility(c,'追撃')&&target.hp<base(target,'hp'))addition+=2*abilityCount(c,'追撃');
 const ac=c.card.attribute_id?p.field.filter(x=>x.id!==c.id&&x.card.attribute_id===c.card.attribute_id).length:0;const gc=c.card.genre_id?p.field.filter(x=>x.id!==c.id&&x.card.genre_id===c.card.genre_id).length:0;
 const clutchMultiplier=hasAbility(c,'起死回生')&&c.hp>0&&c.hp*100<=base(c,'hp')*25?Math.pow(2,abilityCount(c,'起死回生')):1;const at1=Math.max(0,base(c,'at')+addition),at2=Math.floor(at1*BONUS[Math.min(ac,5)]),at3=Math.floor(at2*BONUS[Math.min(gc,5)]);const result={at:Math.max(0,Math.floor(at3*(c.status?.sleep ? .5 : 1)*abilityMultiplier*clutchMultiplier)-waterPenalty-dancePenalty),water_penalty:waterPenalty,df:Math.max(0,Math.floor((base(c,'df')+(!hasAbility(c,'呪子')?p.field.filter(x=>attribute(x,s)==='光').length:0)+(c.card.group_name==='S+'?p.field.reduce((sum,x)=>sum+abilityCount(x,'魔王'),0):0)+(hasAbility(c,'バリア')&&c.hp===base(c,'hp')?2*abilityCount(c,'バリア'):0))*(c.status?.sleep ? .5 : 1))-(c.drowsy?1:0)-darkPenalty),hp:c.hp,max_hp:base(c,'hp'),at1,at2,at3,attribute_matches:ac,genre_matches:gc,attribute_multiplier:BONUS[Math.min(ac,5)],genre_multiplier:BONUS[Math.min(gc,5)],ability_multiplier:abilityMultiplier*clutchMultiplier,clutch:hasAbility(c,'起死回生')&&c.hp>0&&c.hp*100<=base(c,'hp')*25,addition};
 result.modifiers=[];
 const modifier=(label,stat,amount,temporary=false)=>{if(amount)result.modifiers.push({label,stat,amount,temporary});};
 modifier('祝福','AT',c.erased?0:c.buff_at||0,true);
 if(hasAbility(c,'バリア')&&c.hp===base(c,'hp'))modifier('バリア','DF',2*abilityCount(c,'バリア'));
 if(hasAbility(c,'被虐'))modifier('被虐','AT',Math.max(0,base(c,'hp')-c.hp)*abilityCount(c,'被虐'));
 if(hasAbility(c,'同族嫌悪')&&target&&c.card.attribute_id&&c.card.attribute_id===target.card.attribute_id)modifier('同族嫌悪','AT',2*abilityCount(c,'同族嫌悪'),true);
 if(hasAbility(c,'下剋上')&&['S+','S','S-'].includes(target?.card.group_name))modifier('下剋上','AT',3*abilityCount(c,'下剋上'),true);
 if(hasAbility(c,'敵討ち')&&(p.last_card_destroyed_turn===previousTurn||p.previous_card_destroyed_turn===previousTurn))modifier('敵討ち','AT',3*abilityCount(c,'敵討ち'),true);
 if(attribute(c,s)==='ツンデレ'&&c.hp<base(c,'hp'))modifier('ツンデレ','AT',3);
 if(hasAbility(c,'総大将'))modifier('総大将','AT',p.grave.length*2*abilityCount(c,'総大将'));
 if(target&&hasAbility(c,'追撃')&&target.hp<base(target,'hp'))modifier('追撃','AT',2*abilityCount(c,'追撃'),true);
 modifier('炎','AT',p.field.filter(x=>attribute(x,s)==='炎').length);
 modifier('光','DF',p.field.filter(x=>attribute(x,s)==='光').length);
 modifier('水','AT',-waterPenalty);modifier('ダビダンス','AT',-dancePenalty);modifier('魔王','AT',c.card.group_name==='S+'?p.field.reduce((sum,x)=>sum+abilityCount(x,'魔王'),0):0);modifier('女神','AT',raceNames.includes('勇者')?p.field.reduce((sum,x)=>sum+abilityCount(x,'女神'),0):0);modifier('眠気','DF',c.drowsy?-1:0);modifier('魔王','DF',c.card.group_name==='S+'?p.field.reduce((sum,x)=>sum+abilityCount(x,'魔王'),0):0);
 if(fieldApplies(s,c,'晴れ'))modifier('晴れ','AT',1);
 if(fieldApplies(s,c,'あべこべ')){[result.at,result.df]=[result.df,result.at];result.stats_swapped=true;}
 return result;
}
const readyTurn=c=>c.ready_turn===1&&c.placement>0&&c.placement<=2?2:c.ready_turn;
const summonSick=(p,c,s)=>p.turns<readyTurn(c)&&!speed(c,s);
const allSummonSick=s=>s.phase==='play'&&player(s,s.active).field.length>0&&player(s,s.active).field.every(c=>summonSick(player(s,s.active),c,s));
export function canAttack(s,p,c){const taunted=p.field.filter(x=>x.status?.taunt);return s.phase==='play'&&s.active===p.id&&!s.attacked&&(!taunted.length||taunted.some(x=>x.id===c.id))&&(!c.charm_blocked)&&!(c.stun_until&&p.turns<=c.stun_until)&&(speed(c,s)||p.turns>=readyTurn(c));}
function fieldRoll(s,rng,label,chance){const value=rng(),success=value<chance;log(s,'field_random',`${label}：${success?'成功':'失敗'}`,{ability:label,chance,roll:value,success});return success;}
function adjustControllerTurns(c,from,to){
 const remainingSickness=Math.max(0,readyTurn(c)-from.turns);
 const remainingStun=c.stun_until&&c.stun_until>=from.turns?c.stun_until-from.turns:null;
 c.ready_turn=to.turns+remainingSickness;
 c.stun_until=remainingStun===null?0:to.turns+remainingStun;
}
function restoreExchange(s){
 const f=s.field_state;if(!f?.exchange)return;
 const moves=f.exchange.map(record=>{const side=s.players.find(p=>p.field.some(c=>c.id===record.card_id));const card=side?.field.find(c=>c.id===record.card_id&&c.field_exchange_id===f.started_turn);return card?{side,card,to:player(s,record.from)}:null;}).filter(Boolean);
 for(const {side,card} of moves)side.field=side.field.filter(c=>c.id!==card.id);
 for(const {side,card,to} of moves){adjustControllerTurns(card,side,to);delete card.field_exchange_id;to.field.push(card);log(s,'field_return',`${card.card.name}が${to.name}の場へ戻った（HP・状態を維持）`,{card_id:card.id,player:to.id});}
 f.exchange=[];
 for(const p of s.players)refreshMimic(p,s);
}
function beginField(s,rng){
 if(!s.field_effects)return;
 if(!s.field_state&&fieldRoll(s,rng,'フィールド発動',.03)){
  const name=choose(FIELD_STATES,rng);s.field_state={name,started_turn:s.turn,exchange:[]};
  log(s,'field_start',`フィールド「${name}」が発動`,{field:name});
  if(name==='前前前世'){
   if(s.players.some(protectedSide))log(s,'field_guard','結界により前前前世の入れ替えなし');
   else if(s.players.every(p=>p.field.length)){
    const [p,q]=s.players,a=choose(p.field,rng),b=choose(q.field,rng);
    s.field_state.exchange=[{card_id:a.id,from:p.id},{card_id:b.id,from:q.id}];
    p.field=p.field.filter(c=>c.id!==a.id);q.field=q.field.filter(c=>c.id!==b.id);
    for(const [c,from,to] of [[a,p,q],[b,q,p]]){adjustControllerTurns(c,from,to);c.field_exchange_id=s.turn;c.placement=++s.placement;to.field.push(c);log(s,'field_exchange',`${c.card.name}が${to.name}の場へ移動（HP・状態を維持）`,{card_id:c.id,player:to.id});}
    for(const side of s.players)refreshMimic(side,s);
   }
  }
 }
 const f=s.field_state;if(!f)return;
 if(f.name==='前前前世'&&s.players.some(protectedSide))restoreExchange(s);
 if(f.name==='雷雨'){
  const targets=s.players.flatMap(p=>p.field),c=choose(targets,rng);if(!c)return;
  const p=controller(s,c);if(protectedSide(p)){log(s,'field_guard',`${c.card.name}は結界で雷雨を無効`,{card_id:c.id});return;}
  const effects=[];damageHP(s,c,1,'field_damage',`${c.card.name}が雷雨のダメージ`,{field:f.name});
  destroy(s,p,c,other(s,p.id).id,rng,'雷雨',null,effects);shrink(s);victory(s);if(s.phase==='ended')return;flushDeaths(s,effects,rng);
 }
 if(f.name==='毒霧')for(const p of s.players)for(const c of p.field){
  if(protectedSide(p)||ultimate(c)){log(s,'field_guard',`${c.card.name}は毒霧を無効`,{card_id:c.id});continue;}
  if(fieldRoll(s,rng,`${c.card.name}の毒霧`,.15))addStatus(s,c,'poison',other(s,p.id).id);
 }
 shrink(s);victory(s);
}
function begin(s,p,rng,id){s.turn++;p.turns++;s.active=p.id;s.phase='play';s.summoned=false;s.attacked=false;s.attack_from_full_field=false;s.pending=null;log(s,'turn',`${s.turn}ターン目：${p.name}のターン開始`,{player:p.id});
 for(const pl of s.players)for(const c of pl.field){c.erased=false;c.buff_at=0;delete c.status.evade;}
 resolveUltimate(s,p,rng);if(s.phase==='ended')return;
 beginField(s,rng);if(s.phase==='ended')return;
 for(const side of s.players)for(const c of side.field){let evaded=false;for(let n=0;n<abilityCount(c,'回避')+(attribute(c,s)==='幻想'?1:0);n++)if(roll(s,rng,'回避',.2,c))evaded=true;if(evaded){c.status.evade=true;log(s,'evade',`${c.card.name}はこのターン通常攻撃の対象にならない`,{card_id:c.id});}}
 const alreadyDrowsy=p.field.filter(c=>c.drowsy);
 for(const c of p.field){
  c.charm_blocked=false;
  if(c.hp===base(c,'hp')&&!c.status.sleep&&!c.drowsy&&roll(s,rng,'眠気',.1,c)){
   c.drowsy=true;
   log(s,'drowsy',`${c.card.name}が眠気（DF-1）`,{card_id:c.id});
  }
 }

 for(const c of alreadyDrowsy){
  if(c.hp===base(c,'hp')&&!c.status.sleep&&!ultimate(c)&&roll(s,rng,'寝落ち',.2,c)){
   c.drowsy=false;
   c.status.sleep={by:null};
   log(s,'sleep',`${c.card.name}が寝落ち（AT・DF半減、能力無効）`,{card_id:c.id});
  }
 }
 const erasers=s.players.flatMap(pl=>pl.field.flatMap(c=>Array.from({length:abilityCount(c,'抹消')},()=>({pl,c}))));for(const {pl,c} of erasers){if(!roll(s,rng,'抹消',.8,c))continue;const targets=other(s,pl.id).field;if(targets.length){const t=choose(targets,rng);if(ultimate(t)){log(s,'ultimate_immunity',`${t.card.name}は最終兵器により抹消を無効`,{card_id:t.id,source:c.id});continue;}t.erased=true;t.buff_at=0;log(s,'erase',`${c.card.name}の抹消：${t.card.name}の能力と一時AT+をこのターン無効`,{card_id:t.id,source:c.id});}}shrink(s);victory(s);if(s.phase==='ended')return;

 // Drowsiness, sleep, and erase resolve before the turn-start abilities below.
 for(const c of [...p.field])for(let n=0;n<abilityCount(c,'超再生');n++)if(c.hp<base(c,'hp'))heal(s,c,1,'超再生');
 for(const c of [...p.field])if(hasAbility(c,'解毒')){log(s,'ability',`${c.card.name}の解毒`);for(const t of p.field){for(const name of ['poison','charm','sleep'])if(t.status[name]){log(s,'status_clear',`${t.card.name}の${name==='poison'?'毒':name==='sleep'?'寝落ち':'魅了'}解除（解毒）`,{card_id:t.id,status:name});delete t.status[name];}}}
 for(const c of [...p.field])for(let n=0;n<abilityCount(c,'祝福');n++)if(p.field.some(t=>!hasAbility(t,'呪子'))&&roll(s,rng,'祝福',.8,c)){const eligible=p.field.filter(t=>!hasAbility(t,'呪子'));const t=choose(eligible,rng);if(!t.erased)t.buff_at+=2;log(s,'buff',`${c.card.name}の祝福：${t.card.name}のAT+2（このターン）`,{card_id:t.id,source:c.id,amount:2});}
 for(const c of [...p.field]){if(attribute(c,s)==='アイドル'&&p.field.length&&roll(s,rng,'アイドル',.7,c))heal(s,choose(p.field,rng),2,'アイドル');if(attribute(c,s)==='花'&&roll(s,rng,'花',.3,c))for(const t of p.field)heal(s,t,1,'花');}
 for(const c of [...p.field])if(p.turns%2===0)for(let n=0;n<abilityCount(c,'蘇生')&&p.grave.length;n++)if(roll(s,rng,'蘇生',.7,c)){const t=choose(p.grave,rng);transfer(s,p,t,'hand','蘇生（手札上限の例外）');shrink(s);victory(s);if(s.phase==='ended')return;}
 const firstTurnNoDraw=p.id===s.first_player_id&&p.turns===1;
 if(!firstTurnNoDraw)for(const c of [...p.field])if(attribute(c,s)==='夏'&&roll(s,rng,'夏',.5,c))draw(s,p,rng,id);
 for(const c of [...p.field])if(p.field.includes(c)&&c.status.poison){const by=c.status.poison.by,source=c.status.poison.source_id;damageHP(s,c,1,'poison',`${c.card.name}が毒ダメージ`,{by});const effects=[];destroy(s,p,c,by,rng,'毒',source,effects);shrink(s);victory(s);if(s.phase==='ended')return;flushDeaths(s,effects,rng);if(s.phase==='ended')return;}
 for(const c of p.field)if(c.status.charm)c.charm_blocked=roll(s,rng,'魅了の攻撃不可判定',.5,c);
 for(const c of p.field)for(const status of Object.keys(c.status).filter(name=>['poison','charm','sleep'].includes(name)))if(roll(s,rng,`${status==='poison'?'毒':status==='sleep'?'寝落ち':'魅了'}の自然回復`,.3,c)){delete c.status[status];log(s,'status_clear',`${c.card.name}の${status==='poison'?'毒':status==='sleep'?'寝落ち':'魅了'}が自然回復`,{card_id:c.id,status});}
 for(const c of p.field)if(c.drowsy&&roll(s,rng,'眠気の自然回復',.05,c)){
  c.drowsy=false;
  log(s,'drowsy_clear',`${c.card.name}の眠気が自然回復`,{card_id:c.id});
 }
 for(const c of p.field)if(c.stun_until&&p.turns>c.stun_until){c.stun_until=0;log(s,'stun_clear',`${c.card.name}のスタン解除`,{card_id:c.id});}
 if(firstTurnNoDraw)log(s,'draw_skip',`${p.name}：先攻の1ターン目のためドローなし`,{player:p.id,reason:'first_turn'});else draw(s,p,rng,id);if(p.field.length>=capacity(p)){s.summoned=true;log(s,'summon_unavailable','場が満杯のため召喚済み扱い');}
}
function resolveUltimate(s,p,rng){
 for(const c of [...p.field]){
  const slots=rawAbilitySlots(c);
  if(!Array.isArray(c.ultimate_slot_counts))c.ultimate_slot_counts=slots.map(name=>name==='最終兵器'?(c.damage_free_turns??0):0);
  if(slots.filter(name=>name==='最終兵器').length===1){const only=slots.indexOf('最終兵器');c.ultimate_slot_counts[only]=Math.max(c.ultimate_slot_counts[only]||0,c.damage_free_turns||0);}
  c.ultimate_slot_fired=c.ultimate_slot_fired||[];
  c.ultimate_slot_last_start_turn=c.ultimate_slot_last_start_turn||[];
  for(let slot=0;slot<slots.length;slot++){
   if(slots[slot]!=='最終兵器'||!p.field.includes(c)||c.ultimate_slot_fired[slot])continue;
   const lastDamage=c.last_damage_turn??0,lastStart=c.ultimate_slot_last_start_turn[slot]??0;
   c.ultimate_slot_counts[slot]=lastDamage>lastStart?0:(c.ultimate_slot_counts[slot]??0)+1;
   c.ultimate_slot_last_start_turn[slot]=s.turn;
   c.damage_free_turns=Math.max(...c.ultimate_slot_counts);
   log(s,'ultimate_count',`${c.card.name}の最終兵器（${slot+1}枠目）：無傷${c.ultimate_slot_counts[slot]}/10回`,{card_id:c.id,count:c.ultimate_slot_counts[slot],slot:slot+1});
   if(c.ultimate_slot_counts[slot]<10)continue;
   c.ultimate_slot_fired[slot]=true;
   c.ultimate_fired=slots.every((name,index)=>name!=='最終兵器'||c.ultimate_slot_fired[index]);
   const q=other(s,p.id),effects=[];
   log(s,'ultimate',`${c.card.name}の最終兵器（${slot+1}枠目）：相手の場の全カードを破壊`,{card_id:c.id,player:p.id,slot:slot+1});
   for(const target of [...q.field]){const before=target.hp;target.hp=0;log(s,'ultimate_destroy',`${target.card.name}を最終兵器で破壊判定`,{card_id:target.id,before,after:0,source:c.id});destroy(s,q,target,p.id,rng,'最終兵器',c.id,effects);}
   shrink(s);victory(s);if(s.phase==='ended')return;
   flushDeaths(s,effects,rng);if(s.phase==='ended')return;
  }
 }
}
function end(s,rng,id){if(s.phase==='ended')return;const p=player(s,s.active);for(const c of p.field){delete c.status.evade;}for(const c of p.field)if(c.status?.taunt){delete c.status.taunt;log(s,'status_clear',`${c.card.name}の挑発状態が解除`,{card_id:c.id,status:'taunt'});}for(const c of p.field)if(c.buff_at){log(s,'buff_end',`${c.card.name}のターン限定AT強化を解除`,{card_id:c.id,amount:c.buff_at});c.buff_at=0;}for(const pl of s.players)for(const c of pl.field)c.erased=false;shrink(s);victory(s);if(s.phase==='ended')return;log(s,'turn_end',`${p.name}がターン終了`);
 // Only a completed turn counts. Pending block/backflow decisions are resolved
 // before end() is invoked; turn-start healing/poison is attributed to that turn.
 s.hp_unchanged_turns=s.last_hp_change_turn===s.turn?0:(s.hp_unchanged_turns??0)+1;
 if(s.field_state&&s.field_effects){if(fieldRoll(s,rng,'フィールド解除',.15)){restoreExchange(s);log(s,'field_end',`${s.field_state.name}が終了`);s.field_state=null;shrink(s);victory(s);if(s.phase==='ended')return;}}
 if(s.hp_unchanged_turns>=10){finishDraw(s);return;}
 begin(s,other(s,p.id),rng,id);}
function addStatus(s,c,type,by,source_id=null){if(ultimate(c)){log(s,'ultimate_immunity',`${c.card.name}は最終兵器により状態異常を無効`,{card_id:c.id,status:type});return;}if(c.status[type]){log(s,'status_skip',`${c.card.name}の${type==='poison'?'毒':'魅了'}は重複しない`,{card_id:c.id});return;}c.status[type]={by,source_id};log(s,'status_add',`${c.card.name}が${type==='poison'?'毒':'魅了'}状態になった`,{card_id:c.id,status:type,by});}
function resolveAttack(s,targetId,rng,id){const pending=s.pending,p=player(s,pending.by),q=other(s,p.id),a=field(p,pending.attacker),t=field(q,targetId);s.pending=null;s.phase='play';s.last_attacker=p.id;const atkAbility=ability(a),defAbility=ability(t),effects=[];log(s,'attack',`${s.turn}ターン目：${p.name}の${a.card.name}が${q.name}の${t.card.name}へ攻撃`,{attacker_player:p.id,defender_player:q.id,attacker:a.id,target:t.id});
 let mult=1;for(let n=0;n<abilityCount(a,'渾身の一撃')+(attribute(a,s)==='鋭利'?1:0);n++)if(roll(s,rng,'渾身の一撃',.3,a))mult*=1.5;
 const attack=stats(s,p,a,t,mult),defense=stats(s,q,t);if(attack.clutch)log(s,'ability',`${a.card.name}の起死回生：最大HPの25％以下のためAT2倍`);let damage=Math.max(0,attack.at-(hasAbility(a,'貫通')?0:defense.df));if(hasAbility(a,'貫通'))log(s,'ability',`${a.card.name}の貫通：DFを無視`);
 for(let n=0;n<abilityCount(t,'加護');n++)if(roll(s,rng,'加護',.1,t))damage=0;
 damage=damageHP(s,t,damage,'damage',`最終AT${attack.at}、DF${defense.df}`,{...attack,df:defense.df,piercing:hasAbility(a,'貫通'),attacker:a.id,target:t.id});s.last_result={attacker:a.id,target:t.id,damage,at:attack.at,df:defense.df,turn:s.turn};
 let collapsed=false;for(let n=0;n<abilityCount(a,'崩壊')&&damage>0&&t.hp>0;n++)if(roll(s,rng,'崩壊',.05,a))collapsed=true;if(collapsed){const before=t.hp;t.hp=0;log(s,'collapse',`${a.card.name}の崩壊：対象を破壊`,{card_id:t.id,before,after:0});}
 const dead=destroy(s,q,t,p.id,rng,'攻撃',a.id,effects);
 if(damage>0){
  for(let n=0;n<abilityCount(a,'吸血');n++)heal(s,a,2,'吸血');if(attribute(a,s)==='メスガキ')heal(s,a,Math.floor(attack.at/2),'メスガキ');
  for(let n=0;n<abilityCount(a,'手品');n++){log(s,'ability',`${a.card.name}の手品`);draw(s,p,rng,id);}
  for(let n=0;n<abilityCount(a,'いたずら')&&q.hand.length;n++)if(roll(s,rng,'いたずら',.7,a)){const discarded=choose(q.hand,rng);transfer(s,q,discarded,'grave','いたずら（撃破数は増えない）');}
  if(!dead&&q.field.includes(t)){
   for(let n=0;n<abilityCount(a,'毒');n++)addStatus(s,t,'poison',p.id,a.id);
   if(attribute(a,s)==='毒'&&roll(s,rng,'毒付与',.7,a))addStatus(s,t,'poison',p.id,a.id);
   for(let n=0;n<abilityCount(a,'挑発');n++)if(roll(s,rng,'挑発',.3,a)){t.status.taunt={by:p.id,source_id:a.id};log(s,'taunt',`${t.card.name}が挑発状態になった`,{card_id:t.id,source:a.id});}
   if(attribute(a,s)==='電気'&&roll(s,rng,'電気',.3,a)){if(!t.stun_until){t.stun_until=q.turns+1;log(s,'stun',`${t.card.name}がスタン（次の自分のターンは攻撃不可）`,{card_id:t.id,until:t.stun_until});}else log(s,'stun_skip',`${t.card.name}のスタンは重複しない`);}
   // Confirmed: reactions require actual damage and a surviving defender. Healing is earlier.
   if(hasAbility(t,'魅了'))addStatus(s,a,'charm',q.id);
   for(let n=0;n<abilityCount(t,'反撃')+(attribute(t,s)==='格闘'?1:0);n++){damageHP(s,a,2,'counter',`${t.card.name}の反撃`,{source:t.id});destroy(s,p,a,q.id,rng,'反撃',t.id,effects);}
  }
 }
 flushDeaths(s,effects,rng,true);shrink(s);
 if(damage>0&&!dead&&q.field.includes(t)&&hasAbility(a,'逆流')){s.phase='backflow';s.pending={by:p.id,target:t.id,owner:q.id,attacker:a.id};log(s,'backflow_wait',`${p.name}が${t.card.name}の逆流を選択中`);return;}
 victory(s,true);
}
function resolveWide(s,targetIds,rng,id){const pending=s.pending,p=player(s,pending.by),q=other(s,p.id),a=field(p,pending.attacker);s.pending=null;s.phase='play';s.last_attacker=p.id;const effects=[];let mult=1;for(let n=0;n<abilityCount(a,'渾身の一撃')+(attribute(a,s)==='鋭利'?1:0);n++)if(roll(s,rng,'渾身の一撃',.3,a))mult*=1.5;const attack=stats(s,p,a,null,mult);const hits=targetIds.map(targetId=>{const t=field(q,targetId);const defense=stats(s,q,t);let damage=Math.max(0,attack.at-defense.df);for(let n=0;n<abilityCount(t,'加護');n++)if(roll(s,rng,'加護',.1,t))damage=0;return {t,damage,df:defense.df};});log(s,'attack',`${p.name}の${a.card.name}がワイドレンジで${hits.length}体へ同時攻撃`,{attacker:a.id,targets:targetIds});
 for(const hit of hits){hit.damage=damageHP(s,hit.t,hit.damage,'damage',`最終AT${attack.at}、DF${hit.df}`,{...attack,df:hit.df,attacker:a.id,target:hit.t.id});}
 s.last_result={kind:'wide',attacker:a.id,targets:targetIds,damage:hits.reduce((n,h)=>n+h.damage,0),turn:s.turn,hits:hits.map(h=>({target:h.t.id,damage:h.damage,at:attack.at,df:h.df}))};
 for(const t of new Set(hits.map(h=>h.t)))destroy(s,q,t,p.id,rng,'ワイドレンジ',a.id,effects);
 for(const hit of hits)if(hit.damage>0&&attribute(a,s)==='メスガキ'&&p.field.includes(a))heal(s,a,Math.floor(attack.at/2),'メスガキ');
 for(const hit of hits)if(hit.damage>0&&q.field.includes(hit.t)){const t=hit.t;for(let n=0;n<abilityCount(a,'毒');n++)addStatus(s,t,'poison',p.id,a.id);if(attribute(a,s)==='毒'&&roll(s,rng,'毒付与',.7,a))addStatus(s,t,'poison',p.id,a.id);for(let n=0;n<abilityCount(a,'挑発');n++)if(roll(s,rng,'挑発',.3,a)){t.status.taunt={by:p.id,source_id:a.id};log(s,'taunt',`${t.card.name}が挑発状態になった`,{card_id:t.id,source:a.id});}if(attribute(a,s)==='電気'&&roll(s,rng,'電気',.3,a)){if(!t.stun_until){t.stun_until=q.turns+1;log(s,'stun',`${t.card.name}がスタン（次の自分のターンは攻撃不可）`,{card_id:t.id,until:t.stun_until});}else log(s,'stun_skip',`${t.card.name}のスタンは重複しない`);}if(hasAbility(t,'魅了')&&p.field.includes(a))addStatus(s,a,'charm',q.id,t.id);for(let n=0;n<abilityCount(t,'反撃')&&p.field.includes(a);n++){damageHP(s,a,2,'counter',`${t.card.name}の反撃`,{source:t.id});destroy(s,p,a,q.id,rng,'反撃',t.id,effects);}}
 flushDeaths(s,effects,rng,true);shrink(s);victory(s,true);
}
function resolveDeclared(s,targets,rng,id){const p=player(s,s.pending.by),a=field(p,s.pending.attacker);if(hasAbility(a,'ワイドレンジ'))resolveWide(s,targets,rng,id);else resolveAttack(s,targets[0],rng,id);}
export function createDuel(players,pool,rng=Math.random,id=()=>crypto.randomUUID(),options={}) {if(players.length!==2)fail('DUEL_REQUIRES_TWO_PLAYERS');if(!pool.length)fail('NOT_ENOUGH_CARDS');const baseLimit=Math.max(3,Math.min(7,Number.isInteger(options.base_limit)?options.base_limit:4));const deckPools=options.deck_pools||{};const deckNames=options.deck_names||{};const s={version:2,base_limit:baseLimit,field_effects:true,field_state:null,round_id:id(),pool:copy(pool),players:players.map(p=>({id:p.id,name:p.display_name,base_limit:baseLimit,hand:[],field:[],grave:[],kills:0,turns:0,limit:baseLimit,initial_ready:false,...(Array.isArray(deckPools[p.id])?{deck_remaining:copy(deckPools[p.id]),deck_name:deckNames[p.id]||null}:{})})),phase:'initial',turn:0,hp_unchanged_turns:0,last_hp_change_turn:0,active:null,summoned:false,attacked:false,placement:0,pending:null,winner:null,reason:null,last_attacker:null,last_result:null,logs:[]};for(const p of s.players)for(let n=0;n<3;n++)draw(s,p,rng,id);log(s,'setup','初期手札3枚から1枚ずつ初期配置を選んでください');return s;}
function step(input,actor,action,payload={},rng=Math.random,id=()=>crypto.randomUUID()){const s=copy(input),p=player(s,actor),q=other(s,actor);if(s.phase==='ended')fail('DUEL_ENDED');
 if(action==='surrender'){log(s,'surrender',`${p.name}が降参（部屋に残ります）`,{player:actor});finish(s,q.id,'相手の降参');return s;}
 if(action==='initial'){if(s.phase!=='initial'||p.initial_ready)fail('INVALID_PHASE');const c=p.hand.find(x=>x.id===payload.card_id)||fail('CARD_NOT_IN_HAND');p.hand=p.hand.filter(x=>x.id!==c.id);c.zone='field';c.ready_turn=2;c.placement=++s.placement;p.field.push(c);refreshMimic(p,s);p.initial_ready=true;log(s,'initial',`${p.name}が初期配置を確定（両者確定まで非公開）`,{player:p.id});if(s.players.every(x=>x.initial_ready)){for(const pl of s.players)log(s,'initial_reveal',`${pl.name}の初期配置：${pl.field[0].card.name}`,{card_id:pl.field[0].id});const first=choose(s.players,rng);s.first_player_id=first.id;log(s,'first',`先攻抽選：${first.name}`,{player:first.id});shrink(s);begin(s,first,rng,id);}return s;}
 if(s.phase==='initial')fail('INVALID_PHASE');
 if(action==='block'){if(s.phase!=='block'||s.pending.defender!==actor)fail('NOT_YOUR_TURN');const pending=s.pending,targets=pending.targets||[pending.target],index=pending.block_index||0,original=targets[index],target=payload.card_id?field(p,payload.card_id):field(p,original);if(payload.card_id&&!blocker(target,s))fail('NOT_A_BLOCKER');if(target.id!==original)log(s,'block',`${p.name}が${target.card.name}でブロック：攻撃対象を変更`,{target:target.id,original});pending.blocked_targets=pending.blocked_targets||[];pending.blocked_targets.push(target.id);pending.block_index=index+1;if(pending.block_index<targets.length){pending.target=targets[pending.block_index];log(s,'block_wait',`${p.name}の${pending.block_index+1}体目のブロッカー選択待ち`);return s;}resolveDeclared(s,pending.blocked_targets,rng,id);return s;}
 if(action==='backflow'){if(s.phase!=='backflow'||s.pending.by!==actor||typeof payload.return_card!=='boolean')fail('INVALID_PHASE');const pending=s.pending,t=field(q,pending.target);if(payload.return_card)transfer(s,q,t,'hand','逆流（HP引き継ぎ・次の自分のターンから召喚可・手札上限の例外・撃破数なし）',true);else log(s,'backflow_skip',`${p.name}は逆流で手札へ戻さなかった`);s.pending=null;s.phase='play';shrink(s);victory(s,true);return s;}
 if(s.phase!=='play')fail('INVALID_PHASE');if(s.active!==actor)fail('NOT_YOUR_TURN');
 if(action==='discard'){
  if(p.hand.length<7)fail('DISCARD_REQUIRES_SEVEN');
  const card=p.hand.find(c=>c.id===payload.card_id)||fail('CARD_NOT_IN_HAND');
  p.hand=p.hand.filter(c=>c.id!==card.id);
  log(s,'discard',`${p.name}が手札を1枚捨てた（残り${p.hand.length}枚・墓地には置かない）`,{player:p.id,hand_count:p.hand.length});
  return s;
 }
 if(action==='summon'){if(s.summoned)fail('ALREADY_SUMMONED');if(p.field.length>=capacity(p))fail('FIELD_FULL');const c=p.hand.find(x=>x.id===payload.card_id)||fail('CARD_NOT_IN_HAND');if(p.turns<(c.summon_available_turn??0))fail('CARD_RETURN_COOLDOWN');const remainingHP=c.hp,preserveHP=c.preserve_hand_hp;p.hand=p.hand.filter(x=>x.id!==c.id);clean(c,'field');if(preserveHP)c.hp=remainingHP;c.ready_turn=p.turns+1;c.placement=++s.placement;p.field.push(c);refreshMimic(p,s);s.summoned=true;log(s,'summon',`${p.name}が${c.card.name}を召喚`,{player:p.id,card_id:c.id,ready_turn:c.ready_turn});shrink(s);return s;}
 if(action==='attack'){const a=field(p,payload.attacker_id);if(!canAttack(s,p,a))fail(p.field.some(c=>c.status?.taunt)?'TAUNT_REQUIRED':'CANNOT_ATTACK');const targets=Array.isArray(payload.target_ids)?payload.target_ids:[payload.target_id],maximum=hasAbility(a,'ワイドレンジ')?2:1;if(!targets.length||targets.length>maximum||new Set(targets).size!==targets.length)fail('INVALID_TARGET');for(const target of targets){const chosen=field(q,target);if(chosen.status?.evade)fail('INVALID_TARGET');}s.attacked=true;s.attack_from_full_field=p.field.length>=capacity(p);if(s.attack_from_full_field)s.summoned=true;s.pending={by:actor,attacker:a.id,target:targets[0],targets,defender:q.id,block_index:0,blocked_targets:[]};if(!hasAbility(a,'猪突猛進')&&q.field.some(c=>blocker(c,s))){s.phase='block';log(s,'block_wait',`${q.name}のブロッカー選択待ち`,{attacker:a.id,targets});}else resolveDeclared(s,targets,rng,id);return s;}
 if(action==='end_turn'){end(s,rng,id);return s;}fail('INVALID_ACTION');}
export function act(input,actor,action,payload={},rng=Math.random,id=()=>crypto.randomUUID()){
 const s=step(input,actor,action,payload,rng,id);
 if(s.field_state?.name==='前前前世'&&s.players.some(protectedSide)){restoreExchange(s);shrink(s);victory(s);}
 const sicknessSkip=allSummonSick(s);
 if(s.phase==='play'&&(s.attacked||sicknessSkip)&&(s.summoned||s.attack_from_full_field)){
  const reason=sicknessSkip&&!s.attacked
   ?'場のカードがすべて召喚酔いのため攻撃済み扱い。召喚も完了したため自動でターン終了'
   :s.summoned?'召喚と攻撃を使用したため自動でターン終了':'攻撃開始時にバトルゾーンが満杯だったため自動でターン終了';
  log(s,'auto_turn_end',reason);
  end(s,rng,id);
 }
 return s;
}
export function publicState(s,viewer,revision=0,roomPlayers=[]){const me=player(s,viewer);return {mode:'drawing_duel',features:{hand_discard:true,backflow_hp:true,ultimate:true,field_effects:!!s.field_effects,base_limit:s.base_limit??4},field_state:s.field_state?{name:s.field_state.name,started_turn:s.field_state.started_turn}:null,phase:s.phase,revision,round_id:s.round_id,my_player_id:viewer,turn:s.turn,hp_unchanged_turns:s.hp_unchanged_turns??0,active:s.active,summoned:s.summoned||(s.phase==='play'&&player(s,s.active).field.length>=capacity(player(s,s.active))),attacked:s.attacked||allSummonSick(s),attack_skipped_sickness:!s.attacked&&allSummonSick(s),winner:s.winner,reason:s.reason,ready_players:copy(s.ready_players||[]),last_attacker:s.last_attacker,last_result:s.last_result,pending:s.pending,logs:copy(s.logs),players:s.players.map(p=>({id:p.id,display_name:p.name,wins:roomPlayers.find(x=>x.id===p.id)?.wins||0,losses:roomPlayers.find(x=>x.id===p.id)?.duel_losses||0,presence_status:roomPlayers.find(x=>x.id===p.id)?.presence_status||'active',is_host:roomPlayers.find(x=>x.id===p.id)?.is_host||false,kills:p.kills,turns:p.turns,forced_attacker:null,hand_count:p.hand.length,initial_ready:p.initial_ready,limit:capacity(p),hand:p.id===me.id?p.hand.map(c=>({...copy(c),summon_locked:p.turns<(c.summon_available_turn??0)})):[],field:s.phase==='initial'&&p.id!==me.id?[]:p.field.map(c=>({...copy(c),current:stats(s,p,c),effective_ability:ability(c),field_immune:protectedSide(p),effective_attribute:attribute(c,s),controller_id:p.id,attackable:canAttack(s,p,c),blocker:blocker(c,s),taunted:!!c.status?.taunt,clutch_active:stats(s,p,c).clutch,stunned:!!(c.stun_until&&p.turns<=c.stun_until),summon_sick:summonSick(p,c,s)})),grave:copy(p.grave)}))};}
