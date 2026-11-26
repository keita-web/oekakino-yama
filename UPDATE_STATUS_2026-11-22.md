# Update status — 2026-11-22

## Included in this work ZIP
- Added ability slots 3 and 4 to the duel settings editor, admin-save Edge Function payload, duel context pool, engine ability lookup/counting, UI display, and CPU evaluation.
- Added the unique ability `アイドルマスター`: each active copy on the owner's field grants AT+1 to each owned field card whose `race_names` contains `アイドル`. Duplicate copies stack, including duplicate slots on one card. The bonus disappears when the source leaves the field or is suppressed.
- Changed `模倣` to choose one random non-`模倣` ability from all populated ability slots on the latest card in the owner's graveyard.
- Expanded detail UI to show ability slots 1–4; the race line reads the `race_names` returned by `card_catalog`.
- Added SQL migration `202611220001_duel_four_abilities_and_idol_master.sql`.

## Important incomplete items
- The agreed rule that simultaneous unique abilities resolve in Japanese syllabary order is **not yet fully implemented**. Existing engine event handlers still have explicit per-effect processing order; this ZIP must not be treated as complete for that rule.
- Duplicate `最終兵器` instances on the same card still require dedicated independent-counter design and verification.
- Full browser/UI integration tests and PostgreSQL migration execution have not been run in this environment. `happy-dom` and `@electric-sql/pglite` dependencies are not installed here.
- The migration assumes migrations through `202611210003_card_races_and_taxonomy_delete.sql` have already been applied. It adds columns and updates `duel_context`, but does not create race tables or replace `card_catalog`.

## Validation performed
- Node syntax checks passed for `engine.mjs`, `cpu.mjs`, `duel-admin.js`, and `duel-ui.js`.
- Passed: duel engine 25 scenario groups, new ability suite 19 groups (including 4-slot / Idol Master stacking), duel flow, draw, balance, CPU, ultimate/discard, field effects, and deck sorting tests.
- Not run: PGlite database tests, happy-dom UI tests, Edge Function type-check/deploy, SQL execution against Supabase, end-to-end production tests.

## Deployment warning
This is a development/update ZIP, not a production-ready release. Do not apply the SQL or deploy the frontend/Edge Function until the remaining ability-order and duplicate Final Weapon cases are resolved and the migration is tested against a backup.
