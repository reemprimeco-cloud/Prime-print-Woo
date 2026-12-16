# Test site: where it lives and how it is deployed

**Purpose:** the connected test site (real catalogue from the database, real orders, fake payment). Not the public site. Nothing here touches primekw.net or the live WordPress store.

## Pieces
| Piece | Where | Notes |
|---|---|---|
| Database | Supabase project `prime-store-test` (ref `dudtnwgyghxafkbwgnol`, region ap-south-1), org "My Apps" | Tables are in the private schema `store`, not exposed through Supabase's public API (anon and authenticated roles have no access). The app connects as the role `app_user` through the pooler. |
| API + both sites | Vercel project `prime-store-test` (team `reemora`), function region `bom1` | Build: `redesign/backend/scripts/build-vercel.mjs` creates a Vercel Build Output folder (static storefront, static admin at `/admin/`, API as one function). |
| Source | GitHub `reemprimeco-cloud/prime-print-woo`, branch `claude/redesign-prototypes`, root directory `redesign` | The Vercel project needs the GitHub integration installed once (a person must do that). |

## Status (2026-12-16)
Live on Vercel (project `prime-store-test`, id `prj_0JqVi8bFutGW2MHvJgHfS5H5CWJv`), production alias `https://prime-store-test.vercel.app`, protected by Vercel Authentication. Checked: `/health/db` returns the database user `app_user` and 15 products; `/products` returns the catalogue in both languages; the function runs in `bom1`. Redeploy by pushing to `claude/redesign-prototypes` and creating a deployment from that ref, or from the Vercel dashboard.
The admin at `/admin/` is still the preview with sample data (not yet wired to the API), so staff cannot see real orders in it yet.

## Vercel project settings
- Root directory `redesign`; framework: none.
- Install: `cd app && npm ci && cd ../backend && npm ci`
- Build: `cd app && npm run build:connected && cd ../backend && node scripts/build-vercel.mjs`
- Protection: Vercel Authentication on everything (only team members can open it).
- Environment variables (names only; values are set in Vercel, never in Git): `DATABASE_URL` (pooler, port 6543, user `app_user.<ref>`), `DATABASE_SSL=1`, `CODE_PEPPER` (long random), `TEST_MODE=1`, `MAIL_MODE=log`.
  `TEST_MODE=1` turns on the fake payment button. It must never be set on the real site.

## Known limits of this test deployment
- Rate limiting is per function instance (in memory), so it is weaker than on a single server. Fine for a test; production needs a shared counter.
- The pooler connection does not verify the server certificate (`DATABASE_SSL=1` uses `rejectUnauthorized: false`). Production must verify the Supabase CA.
- `/health/db` is a test-only endpoint that shows the database user and the product count. Remove it before launch.
- Sign-in codes are written to the Vercel runtime log (`MAIL_MODE=log`) until the real email sender (Resend) is connected.
- Test staff accounts `owner@test.local` and `staff@test.local` exist only in this test database.

## Admin connected (2026-12-16)
The connected admin (`/admin/`) now asks staff to sign in (`POST /staff/login`, role comes from the server, the "view as" switch is hidden) and reads real orders from `GET /staff/board` (refreshed every 30 s while the tab is open).
Connected: **Home and Orders**: stage moves (server guards shown as messages), notes, driver assignment and send-out, proof (file name only, no upload yet), cancel with a required reason (owner), "record payment received" with a reason (owner).
Still sample data (a banner says so): Products, Customers, Offers, Reports, Integrations, Settings. Customers in the connected admin are derived from order contacts until the import creates real customer records.
Not real yet: customer notifications (no email/WhatsApp sender), refunds (cancel only marks the order; refund by hand in the gateway), proof/file storage.
