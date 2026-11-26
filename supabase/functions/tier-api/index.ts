import { createClient } from "npm:@supabase/supabase-js@2";
const cors = {
 "Access-Control-Allow-Origin":"*",
 "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-admin-token",
 "Access-Control-Allow-Methods":"POST, OPTIONS"
};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:cors});
 if(req.method!=='POST')return json({error:'METHOD_NOT_ALLOWED'},405);
 const expected=Deno.env.get('ADMIN_TOKEN');
 if(!expected||req.headers.get('x-admin-token')!==expected)return json({error:'管理者キーが正しくありません。'},403);
 try {
  const body=await req.json();
  if(typeof body.group_id!=='string'||!Array.isArray(body.card_ids)||body.card_ids.length>10000||!body.card_ids.every((id:unknown)=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))||!Number.isInteger(body.revision)||body.revision<0)return json({error:'並び順の指定が不正です。'},400);
  const url=Deno.env.get('SUPABASE_URL');const key=Deno.env.get('SERVICE_ROLE_KEY');
  if(!url||!key)return json({error:'サーバー設定が不足しています。'},500);
  const db=createClient(url,key);
  const {data,error}=await db.rpc('save_tier_group',{p_group_id:body.group_id,p_card_ids:body.card_ids,p_expected_revision:body.revision});
  if(error){
   if(error.message.includes('TIER_ORDER_CONFLICT'))return json({error:'別の管理者が並び順を保存しました。「再読み込み」で最新の表を確認してください。'},409);
   if(error.message.includes('TIER_CARDS_CHANGED'))return json({error:'カードの追加・削除・グループ変更がありました。「再読み込み」で最新の表を確認してください。'},409);
   return json({error:'並び順を保存できませんでした。'},400);
  }
  return json({ok:true,order:data});
 }catch{return json({error:'リクエストを処理できませんでした。'},400);}
});
