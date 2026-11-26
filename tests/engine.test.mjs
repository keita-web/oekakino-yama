import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
process.on('uncaughtException',e=>{console.error(e.message, e.where || '', e.query || ''); process.exit(1);});
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../',import.meta.url));
const db=new PGlite();
const q=async(sql,args=[]) => (await db.query(sql,args)).rows;
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create table public.cards(id uuid primary key default gen_random_uuid(),name text not null,storage_path text not null unique,created_at timestamptz default now());
create table public.game_rooms(id uuid primary key default gen_random_uuid(),room_code text unique,host_player_id uuid,mode text,status text default 'lobby',phase text default 'lobby',revision bigint default 0,end_reason text,updated_at timestamptz default now());
create table public.room_players(id uuid primary key default gen_random_uuid(),room_id uuid references public.game_rooms(id),display_name text,player_token_hash text,presence_status text default 'active',seat_order integer,wins integer default 0);
alter table public.cards enable row level security; create policy cards_read on public.cards for select to anon,authenticated using(true);`);
for (const name of (await fs.readdir(root+'/supabase/migrations')).sort()) {
  await db.exec(await fs.readFile(root+'/supabase/migrations/'+name,'utf8'));
  console.log('Migration OK:',name);
}
let passed=0;
function ok(condition,label) { assert.ok(condition,label); console.log('PASS',++passed,label); }
const scalar=async(sql,args=[])=>Object.values((await q(sql,args))[0])[0];
const rpc=async(name,args)=>scalar(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')})`,args);
async function rejects(name,args,expected) { await assert.rejects(()=>rpc(name,args), new RegExp(expected)); passed++; console.log('PASS',passed,expected); }
let roomId,players=[];
async function room(n,cards=100) {
 await db.exec('delete from public.game_sessions; delete from public.room_players; delete from public.game_rooms; delete from public.cards;');
 roomId=await scalar(`insert into game_rooms(room_code) values('123456') returning id`); players=[];
 for(let i=0;i<n;i++) players.push(await scalar(`insert into room_players(room_id,display_name,player_token_hash,seat_order) values($1,$2,$3,$4) returning id`,[roomId,'P'+i,'token'+i,i]));
 await q('update game_rooms set host_player_id=$1 where id=$2',[players[0],roomId]);
 await q(`insert into cards(name,storage_path) select 'Card '||n,n||'.svg' from generate_series(1,$1::int)n`,[cards]);
}
const state=()=>rpc('get_game_state',['123456','token0']);
const raw=()=>scalar('select state from game_sessions where room_id=$1',[roomId]);
const action=(name,payload={},token='token0')=>rpc('game_action',['123456',token,name,payload]);
const start=(mode)=>rpc('start_game',['123456','token0',mode]);
// Reproduce the production drift, including its restrictive mode constraint.
await db.exec(await fs.readFile(root+'/tests/fixtures/legacy-game-contract.sql','utf8'));
await db.exec("alter table game_sessions drop constraint game_sessions_mode_check; alter table game_sessions add constraint game_sessions_mode_check check(mode in ('hand_poker','solo_hand_poker','table_poker','codenames'));");
await room(1);
await rejects('start_game',['123456','token0','solo_poker'],'INVALID_GAME_MODE');
await db.exec(await fs.readFile(root+'/supabase/migrations/202611160001_restore_game_contract.sql','utf8'));
const duelMigration=await fs.readFile(root+'/supabase/migrations/202611170001_drawing_duel.sql','utf8');
await db.exec(duelMigration.slice(duelMigration.indexOf('CREATE OR REPLACE FUNCTION public.start_game')));
await start('solo_poker');
ok((await state()).my_hand.length===5,'Repair restores canonical solo startup from production legacy contract');
const mk=(r,a=null)=>({group_order:r,group_points:11-r,attribute_id:a});
for(const [cards,total,groupMult,attrMult] of [
 [[1,2,3,4,5].map(x=>mk(x,'fire')),10000,10,5],
 [[2,3,4,5,6].map((x,i)=>mk(x,i<3?'fire':'water')),3150,3,6],
 [[1,3,5,7,10].map(x=>mk(x)),217,1.5,1],
 [[mk(10),mk(10)],3,1,1],
 [[mk(1,'fire'),mk(2,'fire'),mk(3,'water'),mk(4,'water'),mk(5)],8000,10,4],
 [[6,7,8,9,10].map(x=>mk(x)),225,3,1]
]) {
 const score=await rpc('poker_score',[cards]);
 // Non-integral scores are floored.
 assert.equal(score.total,Math.floor(total)); assert.equal(score.group_multiplier,groupMult);assert.equal(score.attribute_multiplier,attrMult); passed++;
}
console.log('PASS scoring cases',passed);
await room(2); await rejects('start_game',['123456','token0','solo_poker'],'SOLO_REQUIRES_ONE_PLAYER');
await q("update room_players set presence_status='absent' where id=$1",[players[1]]);
await rejects('start_game',['123456','token0','solo_poker'],'SOLO_REQUIRES_ONE_PLAYER');
await room(1,12); await start('solo_poker'); let s=await state();ok(s.my_hand.length===5,'Solo deals five');
const retained=s.my_hand.slice(2).map(x=>x.id), used=s.my_hand.slice(0,2).map(x=>x.id);
await action('no_exchange'); await action('submit_role',{role_name:'Test',card_ids:used});
s=await state();ok(s.phase==='reveal_ready'&&Object.keys(s.role_submissions).length===0,'Roles hidden until explicit reveal');
await action('reveal_roles');s=await state();ok(s.phase==='round_end'&&s.role_submissions[players[0]].score.total===3,'Solo reveal computes score and ends');
ok(s.players[0].wins===0,'Solo does not fabricate wins');
await rpc('continue_game_round',['123456','token0']);s=await state();
ok(s.my_hand.length===5&&retained.every(x=>s.my_hand.some(c=>c.id===x))&&!s.my_hand.some(c=>used.includes(c.id)),'Solo retains unused and excludes used cards');
await action('exchange',{card_ids:[s.my_hand[0].id]}); await rejects('game_action',['123456','token0','exchange',{card_ids:[s.my_hand[1].id]}],'INVALID_GAME_PHASE');
await rpc('reset_game_rounds',['123456','token0']);ok((await q('select * from game_sessions')).length===0,'Mid-game reset clears session');
await start('solo_poker');s=await state();ok(s.my_hand.length===5&&(await raw()).deck.length===7,'Reset restores full deck');
await room(1,5);await start('solo_poker');await action('no_exchange');s=await state();await action('submit_role',{role_name:'Five',card_ids:s.my_hand.map(c=>c.id)});await action('reveal_roles');s=await state();ok(!s.round_availability.can_continue,'Continue disabled when deck insufficient');await rejects('continue_game_round',['123456','token0'],'NOT_ENOUGH_CARDS');
await room(2,30);await start('hand_poker');await action('no_exchange');await action('no_exchange',{},'token1');
let s0=await state(),s1=await rpc('get_game_state',['123456','token1']);
await action('submit_role',{role_name:'One',card_ids:[s0.my_hand[0].id]});
s1=await rpc('get_game_state',['123456','token1']);ok(Object.keys(s1.role_submissions).length===0,'Opponent submission privacy during creation');
await action('submit_role',{role_name:'Two',card_ids:s1.my_hand.slice(0,5).map(c=>c.id)},'token1');
await rejects('game_action',['123456','token1','reveal_roles',{}],'HOST_ONLY');
await action('reveal_roles');s=await state();ok(Object.keys(s.role_submissions).length===2&&s.phase==='reveal','Multiplayer reveal scores all');
await action('choose_winner',{winner_player_id:players[0]});s=await state();ok(s.players[0].wins===1&&s.role_submissions[players[0]].score.total===1,'Host may choose lower score');
await rejects('game_action',['123456','token0','choose_winner',{winner_player_id:players[0]}],'ROUND_ALREADY_ENDED');
await rpc('continue_game_round',['123456','token0']);ok((await state()).players[0].wins===1,'Wins persist between rounds');
await rpc('reset_game_rounds',['123456','token0']);ok((await q('select wins from room_players')).every(p=>p.wins===0),'Reset clears wins');
await room(3,35);await start('table_poker');s=await state();ok(s.my_hand.length===2&&s.community.length===5,'Table deals two plus five');
const shared=s.community[0].id;
for(let i=0;i<3;i++) await action('no_exchange',{},'token'+i);
for(let i=0;i<3;i++) await action('submit_role',{role_name:'Shared',card_ids:[shared]},'token'+i);
await action('reveal_roles');await action('choose_winner',{winner_player_id:players[1]});
await rpc('continue_game_round',['123456','token0']);let r=await raw();
ok(r.discard.length===1&&r.discard[0].id===shared,'Shared table card discarded once');
const all=[...r.deck,...r.community,...Object.values(r.hands).flat()];ok(all.length===34&&new Set(all.map(x=>x.id)).size===34&&!all.some(x=>x.id===shared),'Table unused pool recycled without duplicates');
await room(3);await start('hand_poker');await action('no_exchange');await q("update room_players set presence_status='left' where id=$1",[players[1]]);await action('no_exchange',{},'token2');ok((await state()).phase==='role_creation','Poker departure preserves exchange progress');
s=await state();await action('submit_role',{role_name:'Done',card_ids:[s.my_hand[0].id]});await q("update room_players set presence_status='left' where id=$1",[players[2]]);ok((await state()).phase==='reveal_ready','Poker departure advances remaining submissions');
// Codenames map, turn limits, bonus semantics, wins, and redeal.
await room(4,60);await start('codenames');r=await raw();ok(r.map.filter(x=>x==='red').length===9&&r.map.filter(x=>x==='blue').length===8,'Codenames fixed red 9 / blue 8');
const tokens=Object.fromEntries(players.map((id,i)=>[id,'token'+i]));
const member=(team,role)=>Object.entries(r.roles).find(([id,v])=>v.team===team&&v.role===role)[0];
const team=r.turn_team, spy=member(team,'spy_master'),op=member(team,'operative'),otherSpy=member(team==='red'?'blue':'red','spy_master');
ok((await rpc('get_game_state',['123456',tokens[op]])).map===null,'Operative receives no hidden map');
ok((await rpc('get_game_state',['123456',tokens[spy]])).map.length===25,'Spy receives map');
ok(r.turn_team==='red'&&r.first_team==='red','Codenames always starts red');
await action('set_clue',{clue:'Own hint',number:'0'},tokens[spy]);let opposing=await rpc('get_game_state',['123456',tokens[otherSpy]]);ok(opposing.clue==='Own hint'&&opposing.clue_number===0,'Opposing spy receives clue and zero');
const otherOp=member('blue','operative');opposing=await rpc('get_game_state',['123456',tokens[otherOp]]);ok(opposing.clue==='Own hint'&&opposing.clue_number===0&&opposing.map===null,'Opposing operative receives public hint without hidden map');
await action('guess',{board_index:r.map.findIndex(x=>x===team)},tokens[op]);s=await state();ok(s.phase==='clue'&&s.turn_team!==team,'Zero gives exactly one bonus guess');
const spyView=await rpc('get_game_state',['123456',tokens[spy]]);const chosen=r.map.findIndex(x=>x===team);ok(spyView.board[chosen].revealed_color===team&&spyView.map.length===25,'Spy sees chosen card revealed while keeping secret map');
r=await raw();let t=r.turn_team;await rejects('game_action',['123456',tokens[member(t,'spy_master')],'set_clue',{clue:'Bad',number:t==='red'?'10':'9'}],'INVALID_CLUE_NUMBER');
await action('set_clue',{clue:'One',number:'1'},tokens[member(t,'spy_master')]);let idx=r.map.map((x,i)=>x===t?i:-1).filter(i=>i>=0);await action('guess',{board_index:idx[0]},tokens[member(t,'operative')]);ok((await raw()).bonus_available,'Normal count grants bonus');await action('guess',{board_index:idx[1]},tokens[member(t,'operative')]);ok((await state()).phase==='clue','Bonus consumed once');
r=await raw();t=r.turn_team;await action('set_clue',{clue:'Infinite',number:'∞'},tokens[member(t,'spy_master')]);idx=r.map.map((x,i)=>x===t&&!Object.hasOwn(r.revealed,String(i))?i:-1).filter(i=>i>=0);await action('guess',{board_index:idx[0]},tokens[member(t,'operative')]);await action('guess',{board_index:idx[1]},tokens[member(t,'operative')]);ok((await state()).phase==='guess','Infinity continues on own team');
await action('guess',{board_index:r.map.indexOf('black')},tokens[member(t,'operative')]);s=await state();ok(s.phase==='round_end'&&s.round_winner_team!==t,'Black immediately loses');
await rpc('continue_game_round',['123456','token0']);r=await raw();ok(r.turn_team==='red'&&r.first_team==='red','Next codenames round starts red');ok(r.board.length===25&&r.deck.length===10&&r.map.filter(x=>x==='red').length===9,'Codenames next round uses remaining cards and fixed map');
// Revealing the opponent's final card awards the opponent immediately.
r=await raw();
const attackTeam=r.turn_team, defendTeam=attackTeam==='red'?'blue':'red';
const defendingIndices=r.map.map((x,i)=>x===defendTeam?i:-1).filter(i=>i>=0);
const almost=Object.fromEntries(defendingIndices.slice(1).map(i=>[String(i),defendTeam]));
await q("update game_sessions set state=state||jsonb_build_object('revealed',$1::jsonb) where room_id=$2",[almost,roomId]);
await action('set_clue',{clue:'Last opponent',number:'∞'},tokens[member(attackTeam,'spy_master')]);
await action('guess',{board_index:defendingIndices[0]},tokens[member(attackTeam,'operative')]);
ok((await state()).round_winner_team===defendTeam,'Opponent final card gives that team victory');
ok(!(await state()).round_availability.can_continue,'Codenames needs 25 remaining cards');
await room(6,80);await start('codenames');r=await raw();
const tokenByPlayer=Object.fromEntries(players.map((id,i)=>[id,'token'+i]));
// A blue turn still has eight cards and may not choose nine.
await q("update game_sessions set state=state||jsonb_build_object('turn_team','blue') where room_id=$1",[roomId]);
await rejects('game_action',['123456',tokenByPlayer[member('blue','spy_master')],'set_clue',{clue:'Bad nine',number:'9'}],'INVALID_CLUE_NUMBER');
await action('set_clue',{clue:'Eight',number:'8'},tokenByPlayer[member('blue','spy_master')]);ok((await state()).clue_number===8 || (await state()).clue_number===null,'Blue may submit eight regardless of first team');
// Promotion retains current roster and does not leak colors after role change.
r=await raw();const oldSpy=Object.entries(r.roles).find(([id,v])=>v.team==='red'&&v.role==='spy_master')[0];
await q("update room_players set presence_status='left' where id=$1",[oldSpy]);r=await raw();ok(Object.entries(r.roles).some(([id,v])=>id!==oldSpy&&v.team==='red'&&v.role==='spy_master'),'Departing spy promotes operative');
const remainingRed=Object.entries(r.roles).find(([id,v])=>id!==oldSpy&&v.team==='red'&&v.role==='operative')[0];await q("update room_players set presence_status='left' where id=$1",[remainingRed]);ok((await q('select * from game_sessions')).length===0,'Team below two ends game');
// Public users can read catalog but cannot mutate or execute engine functions.
await db.exec('set role anon');await db.query('select * from card_catalog');await assert.rejects(()=>db.query("update card_groups set color='#ffffff'"),/permission denied/);await assert.rejects(()=>db.query("select poker_score('[]'::jsonb)"),/permission denied/);await db.exec('reset role');ok(true,'Public taxonomy read and write/RPC denial');

// Display names never expose upload filenames through the public catalog.
await room(4,80);let namedCard=await scalar('select id from cards limit 1');
ok((await scalar('select name from card_catalog where id=$1',[namedCard]))==='名前未設定','Unassigned display names hide filenames');
await q('update cards set display_name=$1 where id=$2',['ひかりの山',namedCard]);
ok((await scalar('select name from card_catalog where id=$1',[namedCard]))==='ひかりの山','Custom display name is returned by catalog');
await start('codenames');let namedBoard=(await state()).board;ok(namedBoard.every(c=>c.name==='名前未設定'||c.name==='ひかりの山'),'New game snapshots contain display names only');
await assert.rejects(()=>q('update cards set display_name=$1 where id=$2',['あ'.repeat(41),namedCard]),/cards_display_name_length/);ok(true,'Database rejects overlong display names');

await room(1,6);const removedId=await scalar('select id from cards limit 1');
await q('update cards set deleted_at=now() where id=$1',[removedId]);
ok(Number(await scalar('select count(*) from cards'))===6&&Number(await scalar('select count(*) from card_catalog'))===5,'Removed card leaves shared catalog while preserving backing image metadata');
await start('solo_poker');s=await state();ok(s.my_hand.every(c=>c.id!==removedId),'New games never deal removed cards');
await q('update cards set deleted_at=null where id=$1',[removedId]);ok(Number(await scalar('select count(*) from card_catalog'))===6,'Undo restores card to shared catalog');
console.log(`ENGINE TESTS PASSED: ${passed}`);
await db.close();
