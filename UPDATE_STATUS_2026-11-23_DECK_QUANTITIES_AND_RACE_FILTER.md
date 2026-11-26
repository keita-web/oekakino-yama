# Update status — deck quantities and race filter (2026-11-23)

## Implemented
- Added `quantity` to `public.card_deck_assignments`, default 1 and constrained to 1–99.
- Updated `duel_context` to expand each deck assignment into the configured number of independent card copies in the match snapshot.
- Updated admin-images to validate and persist per-deck quantities.
- Added per-deck quantity inputs to each card's admin assignment section.
- Deck management totals now count copies, not unique card types.
- Added multi-select race filters with OR/AND switching and a no-race filter.
- Added automated checks for quantity validation/persistence and repeated physical copies.

## Production changes already applied
- Supabase migration `deck_assignment_quantities` applied to project `lfhqvxizsmxhwzivtgvu`.
- Verified `card_deck_assignments.quantity` exists with default 1.
- Verified `duel_context` contains the quantity expansion using `generate_series`.
- Supabase Edge Function `admin-images` deployed as version 18 (ACTIVE), retaining `verify_jwt=false`.

## Frontend remaining
Deploy the updated static frontend to Vercel. This ZIP does not include `.vercel` credentials or `.env.local`; copy the `.vercel` folder from the existing linked project folder into the extracted `oekakino_work` folder before running `npx.cmd vercel --prod`.

## Tests
- `node tests/admin-deck-quantity.test.mjs` passed.
- `node tests/admin-names.test.mjs` passed.
- `node tests/duel-decks.test.mjs` passed, including duplicate-copy behavior.
- `node --check admin.js` passed.
- Full `npm test` was not run because `npm ci` could not complete in this environment and `@electric-sql/pglite` is not present. Run `npm.cmd ci` then `npm.cmd test` locally before Vercel deployment.
