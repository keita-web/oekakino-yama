import {createClient} from 'npm:@supabase/supabase-js@2';
import {createDuel} from './engine.mjs';
import {createCpuDuel,actWithCpu,getDuelView,chooseCpuDeck} from './cpu.mjs';
const abilities=["加護", "根性", "反撃", "貫通", "魅了", "祝福", "追撃", "吸血", "祝詞", "手品", "いたずら", "渾身の一撃", "速攻", "護衛", "逆流", "帰宅", "総大将", "毒", "解毒", "スレイヤー", "崩壊", "起死回生", "ワイドレンジ", "爆弾", "猪突猛進", "被虐", "抹消", "蘇生", "バリア", "同族嫌悪", "下剋上", "敵討ち", "模倣", "最終兵器", "結界", "挑発", "呪子", "超再生", "回避", "アイドルマスター", "魔王", "女神", "ダビダンス"];
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type, x-player-token, x-admin-token','Access-Control-Allow-Methods':'POST, OPTIONS'};
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
const random=()=>crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
const digest=async(token:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
const messages:Record<string,string>={DISCARD_REQUIRES_SEVEN:'手札を捨てられるのは7枚以上あるときだけです。',CARD_RETURN_COOLDOWN:'逆流で戻されたカードは、元の持ち主の次のターン終了まで召喚できません。',DUEL_CPU_REQUIRES_ONE_PLAYER:'CPU対戦は部屋に1人のときだけ開始できます。',DUEL_REQUIRES_TWO_PLAYERS:'デュエルは部屋にちょうど2人いる場合のみ開始できます。',NOT_YOUR_TURN:'現在はあなたの操作を待つ段階ではありません。',CANNOT_ATTACK:'このカードは現在攻撃できません。攻撃回数・召喚酔い・状態を確認してください。',FIELD_FULL:'バトルゾーンが上限に達しています。',ALREADY_SUMMONED:'このターンはすでに召喚しています。',INVALID_PHASE:'現在の段階ではその操作はできません。',DUEL_ENDED:'この試合は終了しました。',STALE_REVISION:'対戦状態が更新されました。最新の画面を確認して操作してください。',HOST_ONLY:'この操作ができるのはホストだけです。',GAME_NOT_STARTED:'まだゲームは始まっていません。',INVALID_TARGET:'そのカードは対象に選べません。',CARD_NOT_IN_HAND:'そのカードは手札にありません。',NOT_A_BLOCKER:'ブロッカーを選択してください。',TAUNT_REQUIRED:'挑発状態のカードで攻撃してください。',NOT_ENOUGH_CARDS:'有効なカードが登録されていません。',DUEL_DECK_EMPTY:'選択したデッキのカードがなくなりました。デッキの枚数を確認してください。',DECK_SELECTION_ONLY_FOR_DUEL:'デッキ選択はお絵描きデュエルでのみ使用できます。',DECK_SELECTION_LOCKED:'試合中はデッキを変更できません。',INVALID_DECK:'選択できないデッキです。',NO_CPU_DECKS:'CPU対戦に使用できるデッキがありません。先にカードが登録されたデッキを作成してください。'};
Deno.serve(async(req)=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});if(req.method!=='POST')return response({error:'METHOD_NOT_ALLOWED'},405);
 try{
  const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SERVICE_ROLE_KEY');if(!url||!key)return response({error:'SERVER_CONFIGURATION_ERROR'},500);
  const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}),body=await req.json();
  if(!body||typeof body!=='object'||Array.isArray(body))return response({error:'INVALID_BODY'},400);
  const action=new URL(req.url).pathname.split('/').filter(Boolean).at(-1);
  if(action==='admin-save'){
   const expected=Deno.env.get('ADMIN_TOKEN');if(!expected||req.headers.get('x-admin-token')!==expected)return response({error:'管理者キーが正しくありません。'},403);
   const {card_id,attack,defense,hp,ability,ability2,ability3,ability4,description}=body;
   if(typeof card_id!=='string'||![attack,defense,hp].every(x=>Number.isInteger(x)&&x>=1&&x<=20)||(ability!==null&&!abilities.includes(ability))||[ability2,ability3,ability4].some(x=>x!==undefined&&x!==null&&!abilities.includes(x))||typeof description!=='string')return response({error:'AT・DF・HPは1〜20の整数、能力は一覧から選択してください。'},400);
   const {error}=await db.from('card_duel_settings').upsert({card_id,attack,defense,hp,ability,ability2:ability2??null,ability3:ability3??null,ability4:ability4??null,description,updated_at:new Date().toISOString()});if(error)return response({error:'デュエル設定を保存できませんでした。'},400);return response({ok:true});
  }
  const token=req.headers.get('x-player-token');if(!token||!/^[0-9a-f]{64}$/i.test(token))return response({error:'INVALID_PLAYER_TOKEN'},401);
  if(typeof body.room_code!=='string'||!/^\d{6}$/.test(body.room_code))return response({error:'INVALID_ROOM_CODE'},400);
  const hash=await digest(token),readOnly=['get-game-state','lobby-data'].includes(action);
  if(!readOnly&&(typeof body.operation_id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.operation_id)))return response({error:'INVALID_OPERATION'},400);
  const context=async()=>{const {data,error}=await db.rpc('duel_context',{p_room_code:body.room_code,p_token_hash:hash,p_operation_id:readOnly?null:body.operation_id});if(error)throw Error(error.message);return data;};
  let ctx=await context();
  const view=()=>{if(!ctx.state)throw Error('GAME_NOT_STARTED');return response({success:true,game_state:getDuelView(ctx.state,ctx.my_id,ctx.revision,ctx.roster||ctx.players)});};
  if(action==='lobby-data')return response({success:true,decks:ctx.decks||[],selections:ctx.selections||{},my_deck_id:ctx.selections?.[ctx.my_id]||null});
  if(action==='select-deck'){
   if(ctx.mode&&ctx.mode!=='drawing_duel')throw Error('DECK_SELECTION_ONLY_FOR_DUEL');
   if(ctx.status!=='lobby'&&!(ctx.mode==='drawing_duel'&&ctx.state?.phase==='ended'))throw Error('DECK_SELECTION_LOCKED');
   const deckId=body.deck_id??null;
   if(deckId!==null&&(typeof deckId!=='string'||!(ctx.decks||[]).some((deck:any)=>deck.id===deckId&&Array.isArray(deck.cards)&&deck.cards.length>0)))throw Error('INVALID_DECK');
   const {error}=await db.from('player_duel_deck_selections').upsert({room_id:ctx.room_id,player_id:ctx.my_id,deck_id:deckId,updated_at:new Date().toISOString()},{onConflict:'room_id,player_id'});
   if(error)throw Error(error.message);
   return response({success:true,deck_id:deckId});
  }
  if(ctx.applied&&!ctx.state)return response({success:true,lobby:true});
  if(readOnly||ctx.applied)return view();
  let next,transition='action';
  if(action==='start-game'){
   if(ctx.host!==ctx.my_id)throw Error('HOST_ONLY');
   if(ctx.state&&ctx.state.phase!=='ended')throw Error('GAME_ALREADY_STARTED');
   const cpu=body.mode==='drawing_duel_cpu';
   if(cpu&&ctx.players.length!==1)throw Error('DUEL_CPU_REQUIRES_ONE_PLAYER');
   if(!cpu&&ctx.players.length!==2)throw Error('DUEL_REQUIRES_TWO_PLAYERS');
   const baseLimit=ctx.host===ctx.my_id&&Number.isInteger(body.base_limit)?Math.max(3,Math.min(7,body.base_limit)):4;
   const deckPools:Record<string,any[]>={},deckNames:Record<string,string>={};
   const deckById=new Map((ctx.decks||[]).map((deck:any)=>[deck.id,deck]));
   for(const player of ctx.players){const deckId=ctx.selections?.[player.id];const deck=deckId?deckById.get(deckId):null;if(deck&&deck.cards?.length){deckPools[player.id]=deck.cards;deckNames[player.id]=deck.name;}}
   const deckOptions:any={base_limit:baseLimit,deck_pools:deckPools,deck_names:deckNames};
   if(cpu){
    const chosen=chooseCpuDeck(ctx.decks||[],random);
    deckOptions.cpu_deck_pool=chosen.cards;deckOptions.cpu_deck_name=chosen.name;deckOptions.cpu_deck_id=chosen.id;
   }
   next=cpu?createCpuDuel(ctx.players[0],ctx.pool,null,random,undefined,deckOptions):createDuel(ctx.players,ctx.pool,random,undefined,deckOptions);
   transition='start';
  }else if(action==='continue-round'){
   if(!ctx.state||ctx.state.phase!=='ended')throw Error('ROUND_NOT_ENDED');
   const ready=new Set(Array.isArray(ctx.state.ready_players)?ctx.state.ready_players:[]);
   ready.add(ctx.my_id);
   const cpu=!!ctx.state.cpu_id;
   if(!cpu&&ready.size<2){
    next={...ctx.state,ready_players:[...ready]};
    transition='ready';
   }else{
    const baseLimit=Math.max(3,Math.min(7,Number.isInteger(ctx.state.base_limit)?ctx.state.base_limit:4));
    const deckPools:Record<string,any[]>={},deckNames:Record<string,string>={};
    const deckById=new Map((ctx.decks||[]).map((deck:any)=>[deck.id,deck]));
    for(const player of ctx.players){const deckId=ctx.selections?.[player.id];const deck=deckId?deckById.get(deckId):null;if(deck&&deck.cards?.length){deckPools[player.id]=deck.cards;deckNames[player.id]=deck.name;}}
    const deckOptions:any={base_limit:baseLimit,deck_pools:deckPools,deck_names:deckNames};
    if(cpu){
     const chosen=(ctx.decks||[]).find((deck:any)=>deck.id===ctx.state.cpu_deck_id&&Array.isArray(deck.cards)&&deck.cards.length)
       || chooseCpuDeck(ctx.decks||[],random);
     deckOptions.cpu_deck_pool=chosen.cards;deckOptions.cpu_deck_name=chosen.name;deckOptions.cpu_deck_id=chosen.id;
     next=createCpuDuel(ctx.players[0],ctx.pool,ctx.state,random,undefined,deckOptions);
    }else next=createDuel(ctx.players,ctx.pool,random,undefined,deckOptions);
    transition='start';
   }
  }else if(action==='lobby'){
   if(ctx.host!==ctx.my_id)throw Error('HOST_ONLY');if(!ctx.state||ctx.state.phase!=='ended')throw Error('ROUND_NOT_ENDED');transition='lobby';next=null;
  }else if(action==='game-action'){
   if(!ctx.state)throw Error('GAME_NOT_STARTED');if(!Number.isInteger(body.revision)||body.revision!==ctx.revision)throw Error('STALE_REVISION');
   if(typeof body.game_action!=='string'||!body.payload||typeof body.payload!=='object'||Array.isArray(body.payload))throw Error('INVALID_ACTION');
   next=actWithCpu(ctx.state,ctx.my_id,body.game_action,body.payload,random);
  }else return response({error:'INVALID_ACTION'},400);
  const {error}=await db.rpc('duel_commit',{p_room_code:body.room_code,p_token_hash:hash,p_revision:ctx.revision,p_operation_id:body.operation_id,p_state:next,p_transition:transition});if(error)throw Error(error.message);
  if(transition==='lobby')return response({success:true,lobby:true});ctx=await context();return view();
 }catch(e){const code=Object.keys(messages).find(k=>String(e.message).includes(k));return response({error:code?messages[code]:String(e.message||'DUEL_ERROR')},code==='STALE_REVISION'?409:400);}
});
