# Cutover runbook: primekw.net from WordPress.com to the new store

Target: go/no-go **20 Jan**, cutover **24–27 Jan**, WordPress.com plan ends **1 Feb 2027**. Do the cutover early in the day, in Kuwait time, not on a weekend of heavy orders.
Never touch MX records (Google Workspace) or the Resend records (`resend._domainkey`, `send`, `rsend`, `_dmarc`).

## Already done
- [x] Domain `primekw.net` and `www.primekw.net` (308 to the main domain) added to the Vercel project. DNS still points to WordPress.
- [x] Database TLS verified, `/health/db` removed, Vercel and Supabase on Pro.
- [x] Old WordPress addresses redirect (301): products, categories, pages, `/ar/...`.
- [x] Resend domain verified, sign-in emails working.

## A. Before the day (can be done now)
1. Real payment tests are done **after** the switch (step B7), because the gateways can only call the webhooks on the public domain. Until B7 passes, do not announce the new store, do not run ads, and keep the rollback (section C) ready.
2. Publish or keep as draft the 23 draft products (their old links go to the shop until published).
3. Backup: Jetpack backup of the WordPress site, and keep the export XML offline. Do not cancel or let WordPress lapse until 1 week after cutover.
4. Lower the TTL of the DNS records for `@` and `www` to 5 minutes (GoDaddy) **a day before**, so a rollback is quick.
5. Admin team: make sure the real owner account works; delete `owner@test.local` and `staff@test.local` from Team.
6. Send yourself one order of each type (delivery, pickup, digital) on the test site and check the emails.

## B. Switch day, in this order
1. **Vercel**: change environment variables on the project
   - `SITE_URL` = `https://primekw.net`
   - `TEST_MODE` = delete it, or set to `0`
   - keep `MAIL_MODE`, keys and `CRON_SECRET` as they are.
2. **Vercel protection**: Project Settings, Deployment Protection. Standard protection must cover previews only; production must be public (today it is set to all deployments, which would ask visitors to sign in to Vercel). Then redeploy production.
3. **GoDaddy DNS** (domain `primekw.net`):
   - delete the two `A` records for `@`: `192.0.78.175` and `192.0.78.244`
   - add `A` `@` → `216.150.1.1` and `A` `@` → `216.150.16.1`
   - `www` stays a CNAME to `primekw.net.`
4. Wait for HTTPS: Vercel issues the certificate by itself, usually within minutes. Open `https://primekw.net` on the phone and in a private tab.
5. **Deema dashboard**: change the webhook from `https://primekw.net/wc-api/wc_deema/` to `https://primekw.net/payments/deema/webhook`.
6. **UPayments dashboard**: check that the return and notification addresses use `primekw.net` if any are set there.
7. **Payment and smoke test on the real domain, first hour** (smallest product, one order per gateway, then refund by hand in each dashboard; check the order turns paid by the webhook too, not only on return): UPayments, Deema, sign-in code email, order confirmation email, track page, admin login, an old link such as `https://primekw.net/product/bag/`.
8. Meta Pixel: confirm the pixel id in Integrations and that a PageView arrives (Meta Events Manager).
9. Google Search Console: add the property if missing, submit nothing new (old URLs redirect). Check Coverage after a few days.

## C. Rollback (if something is wrong in the first hours)
1. GoDaddy: delete the two Vercel `A` records, add back `192.0.78.175` and `192.0.78.244`. With the 5 minute TTL it takes minutes.
2. Deema dashboard: put the webhook back to `https://primekw.net/wc-api/wc_deema/`.
3. Orders placed on the new store in the meantime stay in the new admin; handle them from there.

## D. First week
- Watch Vercel runtime errors and Supabase logs daily; check the daily cron jobs ran (`/internal/purge-files`, `/internal/send-notifications`).
- Check the sign-in emails are not going to junk; move DMARC to `quarantine` when mail is clean for a week.
- After 7 quiet days: let the WordPress plan lapse (auto-renew is already off), keep a final export.
