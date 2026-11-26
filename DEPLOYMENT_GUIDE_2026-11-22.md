# Deployment guide — 2026-11-22 update

This ZIP is a development update, not yet approved for production deployment.

## Required migration order
The production database must already have these migrations applied:
1. `202611210001_duel_second_ability.sql`
2. `202611210002_duel_pool_second_ability.sql`
3. `202611210003_card_races_and_taxonomy_delete.sql`

Then apply:
4. `202611220001_duel_four_abilities_and_idol_master.sql`

The fourth migration adds `ability3` and `ability4`, expands the ability allow-list, and updates `duel_context` to include all four ability slots in the duel pool. It does not create the race tables or the `card_catalog` view; migration 3 is a prerequisite.

## Code to deploy after validation
- Static files: `duel-ui.js`, `duel-admin.js` (and any changed static assets in the ZIP)
- Supabase Edge Function: `duel-api` (both `index.ts` and `engine.mjs`, plus `cpu.mjs`)

Do not deploy `admin-images` solely for this update.

## Required tests before production
- Admin can save all four ability slots and reload them.
- Each slot triggers its ability; duplicate abilities stack as specified.
- Mimic randomly selects one ability from slots 1–4 of the latest graveyard card.
- Idol Master stacks across multiple copies and applies only to cards with race `アイドル`.
- Card detail displays all assigned races.
- Simultaneous ability ordering is still outstanding; do not mark this release complete until implemented and tested.
- Duplicate Final Weapon counters need explicit design and test coverage.
