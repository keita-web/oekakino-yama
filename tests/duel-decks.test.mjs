import assert from 'node:assert/strict';
import { createDuel } from '../supabase/functions/duel-api/engine.mjs';

const players = [{ id: 'p1', display_name: 'P1' }, { id: 'p2', display_name: 'P2' }];
const allCards = Array.from({ length: 8 }, (_, i) => ({ id: `all-${i}`, name: `All ${i}`, duel_at: 5, duel_df: 5, duel_hp: 5 }));
const deckOne = allCards.slice(0, 4);
const deckTwo = allCards.slice(4, 8);
const fixedRandom = () => 0;
const fixedId = (() => { let n = 0; return () => `instance-${++n}`; })();

let state = createDuel(players, allCards, fixedRandom, fixedId, {
  deck_pools: { p1: deckOne, p2: deckOne },
  deck_names: { p1: '共通デッキ', p2: '共通デッキ' }
});
const p1 = state.players.find(p => p.id === 'p1');
const p2 = state.players.find(p => p.id === 'p2');
assert.equal(p1.hand.length, 3);
assert.equal(p2.hand.length, 3);
assert.deepEqual(p1.hand.map(c => c.source_id), ['all-0', 'all-1', 'all-2']);
assert.deepEqual(p2.hand.map(c => c.source_id), ['all-0', 'all-1', 'all-2']);
assert.equal(p1.deck_remaining.length, 1);
assert.equal(p2.deck_remaining.length, 1);
assert.notEqual(p1.deck_remaining, p2.deck_remaining);
assert.equal(p1.deck_name, '共通デッキ');

state = createDuel(players, allCards, fixedRandom, fixedId, {
  deck_pools: { p1: deckTwo },
  deck_names: { p1: 'P1専用' }
});
assert.deepEqual(state.players.find(p => p.id === 'p1').hand.map(c => c.source_id), ['all-4', 'all-5', 'all-6']);
assert.deepEqual(state.players.find(p => p.id === 'p2').hand.map(c => c.source_id), ['all-0', 'all-0', 'all-0']);
assert.equal(state.players.find(p => p.id === 'p2').deck_remaining, undefined);

state = createDuel(players, [allCards[0]], fixedRandom, fixedId);
assert.deepEqual(state.players[0].hand.map(c => c.source_id), ['all-0', 'all-0', 'all-0']);
// Repeated catalog entries represent separate physical copies in a selected deck.
const duplicateCardDeck = [allCards[0], allCards[0], allCards[0], allCards[1]];
state = createDuel(players, allCards, fixedRandom, fixedId, { deck_pools: { p1: duplicateCardDeck } });
assert.deepEqual(state.players.find(p => p.id === 'p1').hand.map(c => c.source_id), ['all-0', 'all-0', 'all-0']);
assert.deepEqual(state.players.find(p => p.id === 'p1').deck_remaining.map(c => c.id), ['all-1']);

console.log('DUEL DECKS: independent player-specific piles, no duplicate draws within a selected deck, and legacy repeat draws passed');
