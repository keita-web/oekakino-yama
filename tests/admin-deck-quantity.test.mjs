import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';

const source = await fs.readFile(new URL('../supabase/functions/admin-images/index.ts', import.meta.url), 'utf8');
let handler;
let insertedAssignments = null;
let updatedCard = null;
const client = {
  from(table) {
    return {
      update(values) {
        if (table === 'cards') updatedCard = values;
        return { eq: () => ({ select: () => ({ single: async () => ({ data: { id: 'card-1' }, error: null }) }) }) };
      },
      delete() { return { eq: async () => ({ error: null }) }; },
      insert(rows) {
        if (table === 'card_deck_assignments') insertedAssignments = rows;
        return Promise.resolve({ error: null });
      }
    };
  }
};
const env = { ADMIN_TOKEN: 'test-admin', SUPABASE_URL: 'https://example.invalid', SERVICE_ROLE_KEY: 'test-service' };
vm.runInNewContext(stripTypeScriptTypes(source.replace(/^import .*;\n/, '')), {
  createClient: () => client,
  Deno: { env: { get: key => env[key] }, serve: fn => handler = fn },
  Request, Response, File, console
});
const base = { kind: 'card', id: 'card-1', group_id: null, attribute_id: null, genre_id: null, race_ids: [] };
const call = body => handler(new Request('https://example.invalid/admin-images', {
  method: 'PATCH', headers: { 'x-admin-token': 'test-admin', 'Content-Type': 'application/json' }, body: JSON.stringify(body)
}));

let response = await call({ ...base, deck_ids: ['deck-1', 'deck-2'], deck_quantities: { 'deck-1': 3, 'deck-2': 99 } });
assert.equal(response.status, 200);
assert.equal(JSON.stringify(insertedAssignments), JSON.stringify([
  { card_id: 'card-1', deck_id: 'deck-1', quantity: 3 },
  { card_id: 'card-1', deck_id: 'deck-2', quantity: 99 }
]));
response = await call({ ...base, deck_ids: ['deck-1'], deck_quantities: { 'deck-1': 100 } });
assert.equal(response.status, 400);
response = await call({ ...base, deck_ids: ['deck-1'], deck_quantities: { 'deck-2': 2 } });
assert.equal(response.status, 400);
console.log('ADMIN DECK QUANTITY: persists per-deck copy counts and rejects values outside 1-99 or mismatched assignments');
