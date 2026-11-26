import { stripTypeScriptTypes } from 'node:module';
import fs from 'node:fs/promises';import vm from 'node:vm';import assert from 'node:assert/strict';
let handler,fields,calls=0,found=true,fail=false;
const client = {
  from() {
    return {
      update(f) {
        fields=f; calls++;
        return { eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: found ? {id:'card'} : null, error: fail ? {message:'DB down'} : null }) }) }) };
      }
    };
  }
};
const source=await fs.readFile(new URL('../supabase/functions/admin-images/index.ts',import.meta.url),'utf8');
vm.runInNewContext(stripTypeScriptTypes(source.replace(/^import .*;\n/,'')),{createClient:()=>client,Deno:{env:{get:n=>({ADMIN_TOKEN:'qa',SUPABASE_URL:'https://example.test',SERVICE_ROLE_KEY:'qa'})[n]},serve:f=>handler=f},Response,Request,File,console});
const req=(method,body,token='qa')=>handler(new Request('https://example.test',{method,headers:{'x-admin-token':token,'Content-Type':'application/json'},body:JSON.stringify(body)}));
assert.equal((await req('DELETE',{id:'card'},'wrong')).status,403);assert.equal(calls,0);
assert.equal((await req('DELETE',{id:'card'})).status,200);assert.ok(Date.parse(fields.deleted_at));
assert.equal((await req('PATCH',{kind:'restore_card',id:'card'})).status,200);assert.equal(fields.deleted_at,null);
found=false;assert.equal((await req('DELETE',{id:'missing'})).status,404);
found=true;fail=true;assert.equal((await req('DELETE',{id:'card'})).status,400);
assert.equal((await req('DELETE',{})).status,400);
console.log('Admin deletion checks passed: auth, atomic archive, undo, missing card and DB failure; no Storage operation');
