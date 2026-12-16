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

## Digital and simple products (2026-12-16)
- `products.kind` = simple | variable | digital. Simple: one price (first tier) × quantity 1–1000, no options. Digital: one price, quantity 1, no artwork, no address, no delivery.
- A cart of only downloads becomes an order with `delivery_method = 'digital'` (flow: new → delivered). When it is paid (gateway, test button or owner's "record payment"), the order closes itself and one download link per item is issued (`downloads` table: random 48-hex token, download limit, expiry; defaults 5 downloads / 30 days from `products.digital`).
- Mixed carts (digital + printed) keep the normal flow and still need delivery or pickup; digital items never block the artwork check.
- `GET /downloads/:token` streams the file (404 bad token, 410 expired or limit reached, 503 file not available). Files are read from `DIGITAL_DIR` (the file `products.digital.storageKey` inside it). **Real file storage is not built**, so on Vercel the link answers 503 until storage exists. Links show on the confirmation page and the order tracking page; no email yet (no mail sender).
- Admin editor already has the type selector; saving products to the API is not wired yet (the products section is sample data), so digital products are created in the database for now.

## Digital product file storage (2026-12-16)
- Files live in a **private** Supabase Storage bucket `digital-files` (created, 200 MB limit). Never public: customers reach a file only through `/downloads/:token` (counts the download, then redirects to a signed URL valid 60 s).
- Upload (owner only): admin → Products → "Digital product files". The browser asks the server for a one-time upload address (`POST /staff/products/:id/digital-file/prepare`), uploads straight to the bucket (so the 4.5 MB serverless body limit does not apply), then confirms (`/commit`). Allowed types: pdf, zip, images, psd/ai/eps, mp4/mov, mp3/wav, office files, txt/csv. Replacing a file deletes the old one.
- Server settings: `SUPABASE_URL` (public) and **`SUPABASE_SERVICE_KEY` (secret, service_role)**, optional `SUPABASE_BUCKET`. Without them the server falls back to `DIGITAL_DIR` (a local folder) or reports storage as missing.
- Still open: virus scanning of uploads, signed upload for staff-only proof/customer artwork files (same driver can serve them), emailing the download link.

## Integrations keys and real payments (UPayments, Deema)

- Admin → Integrations (owner only) saves keys into `integration_settings`, encrypted with AES-256-GCM (key derived from `SETTINGS_KEY`, or `CODE_PEPPER` if unset; **do not change it afterwards or saved keys become unreadable**). The browser only ever receives "saved" plus the last 4 characters. Changes are written to `audit_log` (field names only).
- Needs env `SITE_URL` (public address of the site, no trailing slash); without it online payment stays off.
- Flow: checkout creates the order, then `POST /orders/:n/pay` creates the gateway checkout and the browser is redirected. The return page and the webhook only say where to look: the server asks the gateway (UPayments `get-payment-status`, Deema order lookup by merchant id), checks our reference and the exact amount, then marks paid (`settleFromGateway`, idempotent). A late payment on a cancelled order is recorded and flagged "refund due".
- UPayments sends our webhook address with every charge; Deema's webhook URL must be pasted in the Deema merchant dashboard (shown in the admin page).
- The test site is behind Vercel sign-in, so providers cannot call webhooks there; payment is confirmed on the customer's return. On the real domain webhooks work.
- Deema `authorized` is treated as paid; confirm with Deema whether captures are automatic.
- Not done yet: refunds through the gateways, Resend sending.

## Customer artwork and automatic deletion

- Customers upload designs on the tracking page (`/orders/:n/items/:id/files/prepare|commit`, tracking link required). Files go straight to the private bucket `order-files` (Supabase) or to `DIGITAL_DIR` in development. Allowed: pdf, png, jpg, svg, ai, psd, eps, tif, zip; up to 200 MB; 10 files per item; only while the order is at new / artwork / proof.
- Each file expires `FILE_RETENTION_DAYS` (default 90) after upload. A daily Vercel Cron call to `/internal/purge-files` (needs env `CRON_SECRET`) deletes expired files, but **only for orders already delivered or cancelled**. The database row stays, marked purged.
- Original artwork on the old WordPress site is not migrated, by decision.
- Not done: previews of uploaded files (admin, invoice), virus scan, staff download of customer files.

## Email (Resend)

- Key and "send from" are saved in Admin → Integrations → Resend (use a key limited to sending for `primekw.net`). Prime uses its own Resend account, separate from other projects.
- Sign-in codes: emailed when a key is saved; without a key they are printed to the log on the test site only, and fail in production.
- Order emails (payment received, proof ready, ready, out for delivery, delivered) are queued in `notifications` by the order flow and sent right after the action that queued them; a daily cron (`/internal/send-notifications`) retries anything missed. Failures are recorded on the row, never thrown at the customer.
- DNS (GoDaddy): only the records Resend lists (`resend._domainkey`, `send`, `rsend`). Never touch the root MX records (Google Workspace).
- WhatsApp-opt-in orders are emailed too until WhatsApp automation exists.
