import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs/promises';import {stripTypeScriptTypes} from 'node:module';import vm from 'node:vm';import assert from 'node:assert/strict';import {webcrypto,createHash} from 'node:crypto';import * as engine from '../supabase/functions/duel-api/engine.mjs';
import * as cpuEngine from '../supabase/functions/duel-api/cpu.mjs';
const root=new URL('../',import.meta.url),read=n=>fs.readFile(new URL(n,root),'utf8');const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create table cards(id uuid primary key default gen_random_uuid(),name text not null,storage_path text not null unique,created_at timestamptz default now());create table game_rooms(id uuid primary key default gen_random_uuid(),room_code text unique,host_player_id uuid,mode text,status text default 'lobby',phase text default 'lobby',revision bigint default 0,end_reason text,updated_at timestamptz default now(),all_absent_since timestamptz);create table room_players(id uuid primary key default gen_random_uuid(),room_id uuid references game_rooms(id) on delete cascade,display_name text,player_token_hash text,presence_status text default 'active',seat_order int,wins int default 0,last_seen_at timestamptz default now(),left_at timestamptz);alter table cards enable row level security;create policy cards_read on cards for select to anon,authenticated using(true);`);
for(const file of (await fs.readdir(new URL('supabase/migrations/',root))).sort())await db.exec(await read('supabase/migrations/'+file));
const q=async(sql,args=[])=> (await db.query(sql,args)).rows;const rpc=async(name,args)=>{const names=Object.keys(args);try{return {data:(await q(`select ${name}(${names.map((n,i)=>n+'=> $'+(i+1)).join(',')}) result`,Object.values(args)))[0].result,error:null};}catch(e){return {data:null,error:{message:e.message}}}};
const tokenA='a'.repeat(64),tokenB='b'.repeat(64),hash=t=>createHash('sha256').update(t).digest('hex');
const room=(await q("insert into game_rooms(room_code) values('123456') returning id"))[0].id;
const players=[];for(const [i,t] of [tokenA,tokenB].entries())players.push((await q('insert into room_players(room_id,display_name,player_token_hash,seat_order) values($1,$2,$3,$4) returning id',[room,'QA'+i,hash(t),i]))[0].id);await q('update game_rooms set host_player_id=$1 where id=$2',[players[0],room]);const cid=(await q("insert into cards(name,storage_path) values('private source','test.png') returning id"))[0].id;
const client={rpc,from:()=>({upsert:async x=>{try{await q(`insert into card_duel_settings(card_id,attack,defense,hp,ability,description) values($1,$2,$3,$4,$5,$6) on conflict(card_id) do update set attack=excluded.attack,defense=excluded.defense,hp=excluded.hp,ability=excluded.ability,description=excluded.description`,[x.card_id,x.attack,x.defense,x.hp,x.ability,x.description]);return {error:null};}catch(e){return {error:{message:e.message}}}}})};let handler;
const source=stripTypeScriptTypes((await read('supabase/functions/duel-api/index.ts')).replace(/^import .*;\n/gm,''));vm.runInNewContext(source,{...engine,...cpuEngine,createClient:()=>client,Deno:{serve:fn=>handler=fn,env:{get:n=>({SUPABASE_URL:'https://qa.test',SERVICE_ROLE_KEY:'qa',ADMIN_TOKEN:'admin'})[n]}},crypto:webcrypto,Request,Response,URL,Uint32Array,Uint8Array,TextEncoder,console});
const request=(action,body={},token=tokenA,extra={})=>handler(new Request('https://qa.test/'+action,{method:'POST',headers:{'Content-Type':'application/json','x-player-token':token,...extra},body:JSON.stringify({room_code:'123456',...body})}));const send=async(...args)=>{const r=await request(...args);return {status:r.status,...await r.json()}};const op=()=>webcrypto.randomUUID();
assert.equal((await request('get-game-state',{},'fake')).status,401);assert.equal((await send('start-game',{operation_id:op()},tokenB)).status,400);
for(const [attack,defense,hp] of [[0,5,5],[5,0,5],[5,5,0],[21,5,5],[5,21,5],[5,5,21],[1.5,5,5],[5,1.5,5],[5,5,1.5]])assert.equal((await send('admin-save',{card_id:cid,attack,defense,hp,ability:null,description:''},tokenA,{'x-admin-token':'admin'})).status,400);
assert.equal((await send('admin-save',{card_id:cid,attack:20,defense:5,hp:5,ability:null,description:'QA'},tokenA,{'x-admin-token':'wrong'})).status,403);
for(const value of [1,4,20]){assert.equal((await send('admin-save',{card_id:cid,attack:value,defense:value,hp:value,ability:null,description:'range check'},tokenA,{'x-admin-token':'admin'})).status,200);assert.deepEqual((await q('select attack,defense,hp from card_duel_settings where card_id=$1',[cid]))[0],{attack:value,defense:value,hp:value});}
for(const column of ['attack','defense','hp'])for(const value of [0,21])await assert.rejects(()=>q(`update card_duel_settings set ${column}=$1 where card_id=$2`,[value,cid]),/check constraint/);

for(const ability of ['スレイヤー','崩壊','起死回生','ワイドレンジ','爆弾','猪突猛進','被虐','抹消','蘇生','バリア','同族嫌悪','下剋上','敵討ち','模倣','最終兵器','結界'])assert.equal((await send('admin-save',{card_id:cid,attack:20,defense:5,hp:5,ability,description:'new ability'},tokenA,{'x-admin-token':'admin'})).status,200);
for(const ability of ['スレイヤー','崩壊','起死回生','ワイドレンジ','爆弾','猪突猛進','被虐','抹消','蘇生','バリア','同族嫌悪','下剋上','敵討ち','模倣','最終兵器','結界'])assert.equal((await send('admin-save',{card_id:cid,attack:20,defense:5,hp:5,ability,description:'new ability'},tokenA,{'x-admin-token':'admin'})).status,200);
assert.equal((await send('admin-save',{card_id:cid,attack:20,defense:5,hp:5,ability:null,description:'QA'},tokenA,{'x-admin-token':'admin'})).status,200);
assert.equal((await send('start-game',{operation_id:op(),mode:'drawing_duel_cpu'})).status,400);
let out=await send('start-game',{operation_id:op()});assert.equal(out.status,200,out.error);let state=out.game_state;assert.equal(state.players[0].hand.length,3);assert.deepEqual(state.players[1].hand,[]);assert.equal(state.players[0].hand[0].card.duel_at,20);
// Reject direct client access to authoritative storage and service-only RPCs.
await db.exec('set role anon');for(const sql of ['select * from duel_sessions','select * from duel_requests',"select duel_context('123456','x',null)","update card_duel_settings set attack=20"])await assert.rejects(()=>db.exec(sql),/permission denied/);await db.exec('reset role');
const doAction=async(token,action,payload,rev=state.revision,operation_id=op())=>send('game-action',{game_action:action,payload,revision:rev,operation_id},token);
let operation=op();out=await doAction(tokenA,'initial',{card_id:state.players[0].hand[0].id},state.revision,operation);assert.equal(out.status,200);const rev=out.game_state.revision;out=await doAction(tokenA,'initial',{card_id:'not-a-card'},0,operation);assert.equal(out.status,200);assert.equal(out.game_state.revision,rev);
let b=(await send('get-game-state',{},tokenB)).game_state;assert.deepEqual(b.players[0].field,[]);assert.equal((await doAction(tokenB,'initial',{card_id:b.players[1].hand[0].id},0)).status,409);out=await doAction(tokenB,'initial',{card_id:b.players[1].hand[0].id},b.revision);assert.equal(out.status,200);state=out.game_state;
// Persisted state survives a completely new handler/read, opponent cannot force a turn.
assert.ok((await send('get-game-state')).game_state.turn===1);const currentToken=state.active===players[0]?tokenA:tokenB,otherToken=currentToken===tokenA?tokenB:tokenA;
assert.equal((await doAction(otherToken,'end_turn',{})).status,400);
// Initial cards are sick during the first personal turn; skip both first turns.
for(let i=0;i<2;i++){out=await doAction(state.active===players[0]?tokenA:tokenB,'end_turn',{});assert.equal(out.status,200);state=out.game_state;}
// Two independent operations on same revision: at most one commits.
const own=state.players.find(p=>p.id===state.active),target=state.players.find(p=>p.id!==state.active);out=await doAction(currentToken,'attack',{attacker_id:own.field[0].id,target_id:target.field[0].id,at:99999,damage:99999});assert.equal(out.status,200);assert.equal(out.game_state.last_result.at,own.field[0].current.at);assert.equal(out.game_state.last_result.damage,Math.max(0,own.field[0].current.at-target.field[0].current.df));assert.equal(out.game_state.phase,'ended');const winner=out.game_state.winner;assert.equal((await q('select wins from room_players where id=$1',[winner]))[0].wins,1);assert.equal((await doAction(currentToken,'attack',{},state.revision)).status,409);
let ctx=await rpc('duel_context',{p_room_code:'123456',p_token_hash:hash(tokenA),p_operation_id:null});assert.equal(ctx.data.state.phase,'ended');const oldRound=ctx.data.state.round_id;out=await send('continue-round',{operation_id:op()},tokenB);assert.equal(out.status,200);assert.notEqual(out.game_state.round_id,oldRound);assert.equal(out.game_state.players.find(p=>p.id===winner).wins,1);assert.ok(out.game_state.players.every(p=>p.kills===0&&p.grave.length===0));
// Absent players / expired all-absent timer preserve duel. Explicit exit forfeits once.
await q("update room_players set last_seen_at=now()-interval '5 minutes'");await q("update game_rooms set all_absent_since=now()-interval '5 minutes'");await q('select process_inactive_game_players()');assert.equal((await q('select count(*) n from duel_sessions'))[0].n,1);
// Leaving an active duel cannot manufacture a win or remove a participant.
let denied=await rpc('leave_game_room',{p_room_code:'123456',p_token_hash:hash(tokenA)});assert.match(denied.error.message,/DUEL_SURRENDER_FIRST/);
state=(await send('get-game-state')).game_state;operation=op();out=await doAction(tokenA,'surrender',{},state.revision,operation);assert.equal(out.status,200);assert.equal(out.game_state.winner,players[1]);assert.equal(out.game_state.players.find(p=>p.id===players[0]).losses,players[0]===winner?1:2);assert.equal((await q("select count(*) n from room_players where presence_status<>'left'"))[0].n,2);
const winsAfter=(await q('select wins from room_players where id=$1',[players[1]]))[0].wins;assert.equal((await doAction(tokenA,'surrender',{},state.revision,operation)).status,200);assert.equal((await q('select wins from room_players where id=$1',[players[1]]))[0].wins,winsAfter);
// The non-host can immediately continue; losses stay in the same room.
out=await send('continue-round',{operation_id:op()},tokenB);assert.equal(out.status,200);assert.equal(out.game_state.phase,'initial');assert.ok(out.game_state.players.find(p=>p.id===players[0]).losses>=1);
state=(await send('get-game-state')).game_state;out=await doAction(tokenB,'surrender',{},state.revision);assert.equal(out.status,200);assert.equal(out.game_state.winner,players[0]);
await q("update room_players set presence_status='active'");const left=await rpc('leave_game_room',{p_room_code:'123456',p_token_hash:hash(tokenA)});assert.equal(left.error,null);assert.equal((await q('select host_player_id from game_rooms'))[0].host_player_id,players[1]);out=await send('lobby',{operation_id:op()},tokenB);assert.equal(out.status,200);assert.equal((await q('select mode,status from game_rooms'))[0].status,'lobby');
// CPU starts only in a solo room. The same API, privacy filter and CAS protect the match.
const onlineTotals = await q('select wins,duel_losses from room_players where id=$1',[players[1]]);
assert.equal((await send('start-game',{operation_id:op()},tokenB)).status,400);
out=await send('start-game',{operation_id:op(),mode:'drawing_duel_cpu'},tokenB);
assert.equal(out.status,200,out.error);
state=out.game_state;
const human=players[1], bot=state.players.find(p=>p.id!==human).id;
assert.equal(state.cpu_match,true);
assert.equal(state.players.find(p=>p.id===human).hand.length,3);
assert.deepEqual(state.players.find(p=>p.id===bot).hand,[]);
assert.deepEqual(state.players.find(p=>p.id===bot).field,[]);
assert.equal(state.players.find(p=>p.id===bot).initial_ready,true);
assert.equal((await q('select count(*) n from room_players'))[0].n,2);
const cpuAction=async(action,payload,operationId=op())=>{
  const result=await doAction(tokenB,action,payload,state.revision,operationId);
  assert.equal(result.status,200,result.error);
  state=result.game_state;
};
await cpuAction('initial',{card_id:state.players.find(p=>p.id===human).hand[0].id});
assert.equal(state.active,human);
assert.ok(state.players.find(p=>p.id===bot).field.length>=1);
for(let n=0;n<4 && state.phase!=='ended' && !state.logs.some(x=>x.type==='attack'&&x.attacker_player===bot);n++){
  await cpuAction('end_turn',{});
  assert.ok(state.phase==='ended'||state.active===human);
}
assert.ok(state.logs.some(x=>x.type==='attack'&&x.attacker_player===bot));
assert.ok(state.logs.some(x=>x.type==='summon'&&x.player===bot));
const persisted=(await send('get-game-state',{},tokenB)).game_state;
assert.equal(persisted.revision,state.revision);
assert.deepEqual(persisted.players.find(p=>p.id===bot).hand,[]);
if(state.phase!=='ended')await cpuAction('surrender',{});
assert.equal(state.players.find(p=>p.id===bot).wins,1);
assert.equal(state.players.find(p=>p.id===human).losses,1);
assert.deepEqual(await q('select wins,duel_losses from room_players where id=$1',[human]),onlineTotals);
const replay=op();
out=await send('continue-round',{operation_id:replay},tokenB);
assert.equal(out.status,200,out.error);
state=out.game_state;
assert.equal(state.players.find(p=>p.id===bot).wins,1);
assert.equal((await send('continue-round',{operation_id:replay},tokenB)).game_state.round_id,state.round_id);
await cpuAction('surrender',{});
assert.equal(state.players.find(p=>p.id===bot).wins,2);
assert.equal((await send('lobby',{operation_id:op()},tokenB)).status,200);
assert.deepEqual(await q('select wins,duel_losses from room_players where id=$1',[human]),onlineTotals);
console.log('CPU API: solo guard, private setup, automatic turns and attacks, recovery, surrender, rematch, independent scores and lobby passed');
console.log('DUEL API / SQL: real PostgreSQL migration, admin validation, service-only auth/RLS, initial privacy, server damage, CAS/replay, win-once/rematch, disconnect retention, forfeit/host transfer/lobby passed');await db.close();
