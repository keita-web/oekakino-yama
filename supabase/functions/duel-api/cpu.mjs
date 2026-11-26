import {act, createDuel, publicState, stats} from './engine.mjs';

export function chooseCpuDeck(decks, rng=Math.random) {
  const choices = (decks || []).filter(deck =>
    deck?.name?.trim() !== '未選択' && Array.isArray(deck.cards) && deck.cards.length > 0
  );
  if (!choices.length) throw Error('NO_CPU_DECKS');
  return choices[Math.floor(rng() * choices.length)];
}

export function getDuelView(state, viewer, revision, roster) {
  const view = publicState(state, viewer, revision, roster);
  if (!state.cpu_id) return view;
  view.cpu_match = true;
  view.cpu_deck_name = state.cpu_deck_name ?? null;
  for (const player of view.players) {
    player.wins = state.cpu_score[player.id]?.wins ?? 0;
    player.losses = state.cpu_score[player.id]?.losses ?? 0;
  }
  return view;
}

export function createCpuDuel(human, pool, previous, rng=Math.random, id=()=>crypto.randomUUID(), options={}) {
  const cpuId = previous?.cpu_id ?? id();
  const cpuDeckPool = options.cpu_deck_pool ?? null;
  const deckPools = {...(options.deck_pools || {})};
  const deckNames = {...(options.deck_names || {})};
  if (Array.isArray(cpuDeckPool) && cpuDeckPool.length) {
    deckPools[cpuId] = cpuDeckPool;
    deckNames[cpuId] = options.cpu_deck_name || previous?.cpu_deck_name || null;
  }
  const state = createDuel([human, {id: cpuId, display_name: 'CPU（ふつう）'}], pool, rng, id, {...options, deck_pools:deckPools, deck_names:deckNames});
  state.cpu_id = cpuId;
  state.cpu_score = previous?.cpu_score ?? {};
  state.cpu_deck_id = options.cpu_deck_id ?? previous?.cpu_deck_id ?? null;
  state.cpu_deck_name = options.cpu_deck_name ?? previous?.cpu_deck_name ?? null;
  return advanceCpu(state, rng, id);
}

function best(items, score) {
  let choice = null;
  let highest = -Infinity;
  for (const item of items) {
    const value = score(item);
    if (value > highest) {
      choice = item;
      highest = value;
    }
  }
  return choice;
}

const attackAbility = new Set(['貫通', 'ワイドレンジ', '崩壊', '吸血', '毒', '逆流']);
const defenseAbility = new Set(['加護', '根性', '護衛', 'バリア', '反撃', 'スレイヤー', '爆弾']);
const supports = new Set(['炎', '水', '光', 'アイドル', '花']);

function cardValue(card, allies=[]) {
  const c = card.card;
  const abilities = [card.effective_ability, c.duel_ability2, c.duel_ability3, c.duel_ability4].filter(Boolean);
  const synergy = allies.reduce((value, ally) => value +
    (c.attribute_id && c.attribute_id === ally.card.attribute_id ? 2 : 0) +
    (c.genre_id && c.genre_id === ally.card.genre_id ? 2 : 0), 0);
  return (c.duel_at ?? 5) * 1.2 + (c.duel_df ?? 5) + card.hp * .85 +
    (abilities.some(x => attackAbility.has(x)) ? 3 : 0) + (abilities.some(x => defenseAbility.has(x)) ? 3 : 0) +
    (supports.has(c.attribute_name) ? 4 : 0) + synergy;
}

function predictedDamage(view, attacker, target) {
  const attackerSide = view.players.find(p => p.field.some(c => c.id === attacker.id));
  const abilities = [attacker.effective_ability, attacker.card.duel_ability2, attacker.card.duel_ability3, attacker.card.duel_ability4].filter(Boolean);
  const defense = abilities.includes('貫通') ? 0 : target.current.df;
  const targetAbilities = [target.effective_ability, target.card.duel_ability2, target.card.duel_ability3, target.card.duel_ability4];
  const barrier = targetAbilities.includes('バリア') && target.hp === target.current.max_hp ? 2 : 0;
  const damage = multiplier => Math.max(0, stats(view, attackerSide, attacker, target, multiplier).at - defense - barrier);
  return abilities.includes('渾身の一撃') ? damage(1) * .7 + damage(1.5) * .3 : damage(1);
}

function hitValue(view, attacker, target, attackingSide, defendingSide) {
  const abilities = [attacker.effective_ability, attacker.card.duel_ability2, attacker.card.duel_ability3, attacker.card.duel_ability4].filter(Boolean);
  const damage = predictedDamage(view, attacker, target);
  if (damage >= target.hp) {
    const canWin = attackingSide.kills >= 2 || defendingSide.field.length === 1;
    return (canWin ? 1000 : 50) + cardValue(target) * .2;
  }
  if (damage <= 0) return 0;
  if (abilities.includes('逆流') && defendingSide.field.length === 1) return 1000;
  const backlash = [target.effective_ability,target.card.duel_ability2,target.card.duel_ability3,target.card.duel_ability4].includes('反撃') ? (attacker.hp <= 2 ? 80 : 3) : 0;
  return Math.min(damage, target.hp) * 2 + cardValue(target) * .1 +
    (abilities.includes('毒') ? 4 : 0) - backlash;
}

// The policy receives the same filtered view a player receives, including only its own hand.
export function chooseCpuAction(view) {
  const cpu = view.players.find(p => p.id === view.my_player_id);
  const opponent = view.players.find(p => p.id !== cpu.id);
  const pending = view.pending;

  if (view.phase === 'initial' && !cpu.initial_ready) {
    return ['initial', {card_id:best(cpu.hand, c => cardValue(c)).id}];
  }
  if (view.phase === 'block' && pending.defender === cpu.id) {
    const attacker = opponent.field.find(c => c.id === pending.attacker);
    const original = cpu.field.find(c => c.id === pending.target);
    const choices = cpu.field.filter(c => c.id !== original.id && c.blocker);
    const target = best([original, ...choices], c => -hitValue(view, attacker, c, opponent, cpu));
    return ['block', {card_id:target.id === original.id ? null : target.id}];
  }
  if (view.phase === 'backflow' && pending.by === cpu.id) {
    const target = opponent.field.find(c => c.id === pending.target);
    return ['backflow', {return_card:opponent.field.length === 1 ||
      target.hp * 2 >= target.current.max_hp || !cpu.field.length}];
  }
  if (view.phase !== 'play' || view.active !== cpu.id) return null;
  const summonable = cpu.hand.filter(card => !card.summon_locked);
  if (!view.summoned && cpu.field.length < cpu.limit && summonable.length) {
    return ['summon', {card_id:best(summonable, c => cardValue(c, cpu.field)).id}];
  }

  let attack = null;
  let highest = 0;
  for (const attacker of cpu.field.filter(c => c.attackable)) {
    const targets = opponent.field.map(target => ({
      target, value:hitValue(view, attacker, target, cpu, opponent)
    })).sort((a, b) => b.value - a.value);
    const selected = targets.filter(x => x.value > 0)
      .slice(0, [attacker.effective_ability,attacker.card.duel_ability2,attacker.card.duel_ability3,attacker.card.duel_ability4].includes('ワイドレンジ') ? 2 : 1);
    const score = selected.reduce((value, x) => value + x.value, 0);
    if (score > highest) {
      highest = score;
      attack = ['attack', {attacker_id:attacker.id, target_ids:selected.map(x => x.target.id)}];
    }
  }
  return attack ?? ['end_turn', {}];
}

export function advanceCpu(state, rng=Math.random, id=()=>crypto.randomUUID(), previousPhase=state.phase) {
  if (!state.cpu_id) return state;
  for (let n = 0; n < 12; n++) {
    if (state.phase === 'ended') {
      if (previousPhase !== 'ended' && state.winner) {
        const loser = state.players.find(p => p.id !== state.winner).id;
        const winnerScore = state.cpu_score[state.winner] ?? {wins:0, losses:0};
        const loserScore = state.cpu_score[loser] ?? {wins:0, losses:0};
        state.cpu_score = {...state.cpu_score,
          [state.winner]:{...winnerScore, wins:winnerScore.wins + 1},
          [loser]:{...loserScore, losses:loserScore.losses + 1}};
      }
      return state;
    }
    const choice = chooseCpuAction(publicState(state, state.cpu_id));
    if (!choice) return state;
    state = act(state, state.cpu_id, ...choice, rng, id);
  }
  throw Error('CPU_ACTION_LIMIT');
}

export function actWithCpu(state, actor, action, payload, rng=Math.random, id=()=>crypto.randomUUID()) {
  const next = act(state, actor, action, payload, rng, id);
  if (!next.cpu_id) return next;
  return advanceCpu(next, rng, id, state.phase);
}
