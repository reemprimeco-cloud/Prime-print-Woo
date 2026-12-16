# Database design: standalone Prime Printing store

Status: **design only**. `db/schema.sql` loads cleanly into PostgreSQL 16 (40 tables), `db/seed-reference.sql` adds the starting countries, carriers and zones, and `db/constraints-test.sql` passes. Nothing here touches the live WooCommerce store.

## Principles
- **KWD with 3 decimals**: `NUMERIC(10,3)` everywhere. `orders.total = subtotal − discount + delivery_fee` is enforced by the database.
- **Arabic and English side by side** (`name_en`/`name_ar`). English is the source. Arabic is produced on save from the glossary plus translation, with `ar_status` = auto / reviewed / edited. The storefront reads stored Arabic only and never translates at view time.
- **Orders are snapshots.** An order keeps the product name, spec, address and prices as the customer saw them (`product_name_*`, `spec`, `address_snapshot`), so later edits or deletions of products never change history. `order_items.config` keeps the exact inputs so "Order again" rebuilds the same line.
- **Files are private**: object storage with signed URLs. Max 200 MB per file is enforced in the table.
- **Secrets are not in the database**: gateway keys and API tokens live in environment variables.

## An open, worldwide store
- **The store is public. Accounts are optional.** Guests check out with an email and phone (`orders.guest_email`, `contact_name`, `contact_phone`, `customer_id` NULL). Each order has an `access_token` for a tracking link that needs no sign-in. A customer who registers later gets their past guest orders attached after email verification.
- **Where we sell is a switch.** `countries.enabled` is the source of truth. The admin offers three presets: *Kuwait only*, *Gulf (GCC)*, *Worldwide*, which turn countries on or off in bulk (`settings.selling.preset`). Checkout offers only enabled countries.
- **A country can check out only if it has an enabled shipping rate.** International rates stay empty until a carrier agreement exists, so opening a country without a rate cannot create an order that cannot be shipped.
- **Shipping:** `carriers` (own drivers, pickup, DHL, FedEx, Aramex…) → `shipping_zones` (Kuwait, Gulf, Rest of world) → `shipping_rates` (flat, weight table, or live carrier rate with a markup). Own drivers stay for Kuwait. Carriers serve everywhere else, per the agreement with each one. One order can ship in several parcels (`shipments`: tracking, label, what the customer paid vs what the carrier billed, customs data).
- **Products know how to ship:** unit weight, packed size, HS code, and a *Kuwait only* flag for bulky or fragile items.
- **Addresses:** Kuwait keeps the structured fields (governorate → area → block / street / house…). Other countries use generic lines (street, city, region, postcode). The database enforces the right set per country. Phones are any valid international number.
- **Currency by country (built in, switched off).** Prices are stored once, in KWD. `currencies` holds each currency's decimals, rate, margin and rounding rule; `countries.currency_code` is each country's default. Today only KWD is enabled (`settings.currency.mode = 'kwd_only'`). Turning on `by_country` later means enabling currencies and entering rates, not rebuilding. An order freezes `currency`, `fx_rate` and `charge_total`, and a payment records both what the gateway charged (`amount`, in `currency`) and its KWD value (`amount_kwd`), so history and QuickBooks never shift when rates move. `exchange_rate_history` keeps the rates. Order amounts (`subtotal`, `discount`, `delivery_fee`, `total`) stay in KWD.
- **Duties and taxes:** international orders default to DAP (the receiver pays import duties and taxes on delivery); `incoterm` can be DDP if the store ever prepays them.

## Tables by area (40)
| Area | Tables |
|---|---|
| Catalogue | `categories`, `media`, `products`, `product_images`, `price_tiers`, `option_groups`, `option_values`, `glossary` |
| Currencies | `currencies`, `exchange_rate_history` |
| Where and how we ship | `countries`, `carriers`, `shipping_zones`, `shipping_zone_countries`, `shipping_rates`, `shipments` |
| People | `customers`, `login_codes`, `sessions`, `staff`, `drivers`, `governorates`, `areas`, `addresses` |
| Orders | `orders`, `order_items`, `order_files`, `order_events`, `proofs`, `quote_requests` |
| Money | `payments`, `refunds`, `invoices`, `coupons` |
| System | `notifications`, `push_devices`, `settings`, `redirects`, `audit_log`, `import_runs` |

## Pricing
- `tiered` (most products): `base_price(qty tier) × Π(option mult) + Σ(option add_price)`. Rows in `price_tiers` and `option_values`.
- Calculator products use `pricing_model` + `pricing_config` (jsonb), which mirror the live theme's calculators:
  `paper_bag`, `diecut_cards`, `paper_sticker`, `pp_sticker`, `uv_dtf`, and `area_formula` (rate per cm², minimum per piece, minimum order, allowed fields, finishes).
- **The server always recomputes the price** from these tables. The browser's price is display only.
- Paper bags (current placeholder constants, to be replaced with Reem's real values): `sheet_per_m2 1.2`, `making_each 0.15`, `setup 5`, `min_order 10`, `max_online_qty 2000`, papers `230gsm ×1` and `250gsm ×1.09`.

## Orders and stages
`quote → new → artwork → proof → approved → production → ready → delivery → delivered`, plus `cancelled`.
- Proof is **optional**: when `orders.proof_required = false` the `proof` and `approved` stages are skipped (same rule as the prototype's `flowFor`). An order requires a proof when its product is marked so, when the customer or staff ask for one, or when the store setting "proof on every order" is on.
- `order_events` records every stage change, note and file check with who did it (staff or customer).
- Delivery in Kuwait is by Reem's own drivers (`shipments.driver_id` → `drivers`). Outside Kuwait it is by carrier through `shipments`. Armada stays removed.

## Roles
- `staff.role = 'owner'`: everything.
- `staff.role = 'employee'`: view orders and move them through stages; no product, price, customer or settings access. Enforced in the API, not only in the UI.

## Sign-in
Email + password (`scrypt`) or a 6-digit emailed code (`login_codes`: hashed, expires, limited attempts, single use), plus Sign in with Apple (`apple_sub`). Imported WooCommerce customers have no password and sign in by code, so old password hashes are not migrated.

## Open decisions (they change the design)
1. **Which gateway can charge which currency.** The schema supports charging in each country's currency, but UPayments and Deema must be checked for which currencies they settle in before `by_country` is switched on. Until then everyone is charged in KWD.
2. **Prohibited or restricted destinations and products** (sanctions, items some countries do not allow). Needs Reem's list.
3. **Live carrier rates versus fixed tables.** DHL and FedEx APIs give exact rates but need accounts and keys. A weight table is the starting point.
4. **Customs paperwork** for commercial parcels (invoice, HS codes) is supported by the data model, but the document generation is not designed yet.

## Known limits
- Order numbers come from a sequence (`PP-10500` onward, after the last WooCommerce order). A failed insert can leave a gap in the numbers. That is normal for sequences and harmless.
- `pricing_config` is intentionally flexible JSON. The API validates it per model with a schema (to be written next to the calculators).
- Index and partitioning needs are small at this store's volume and are not premature-optimised.

## Pricing engine (built)
`backend/src/pricing/` computes every price on the server from database-shaped rows: tiered products, paper bags, cart totals, coupons and delivery. The browser sends only inputs (quantity, option keys, bag size); it never sends a price. It refuses a quantity that is not a tier, unknown options or values, draft or out-of-stock products, out-of-range bag sizes, and bag runs over the online limit (those are quotes). Calculators for diecut cards, paper and PP stickers, UV DTF and area-formula products are not built: they raise `MODEL_NOT_SUPPORTED` until their real formulas arrive.
Tests (`npm test` in `backend/`) compare it against the preview's own pricing: 100+ product/tier/option combinations and 400+ bag combinations produce identical totals.

### Calculators ported from the live theme
Paper stickers, PP stickers and UV DTF now run on the server with Reem's real figures from `inc/paper-sticker-calculator.php`, `inc/pp-sticker-calculator.php` and `inc/uv-dtf-calculator.php`. `test/gen-legacy-fixtures.php` runs the **live PHP functions** (read-only) and saves their results; the engine matches them on every case (paper 280, PP and UV DTF 500+ each, including the sizes the live site refuses). The browser never sees the cost rates or margin (the old theme put them in the page): it gets only the price. Still not ported: diecut cards (`inc/diecut-cards-calculator.php`) and the generic area formula.

### Die-cut cards, nesting preview, and what the browser may know
Die-cut cards (`inc/diecut-cards-calculator.php`) run on the server too: sheet 31 × 46 cm printable, card turned 90° when that fits more, 50-piece minimum, 5 KWD floor; matched against the live PHP on every reference case.
**Rule: the browser only ever receives prices.** Cost rates, margins and markups live in `src/pricing/stickers.ts` and `diecut.ts` (server only). The storefront preview imports only `geometry.ts` (sheet and roll sizes, where the pieces sit) and a generated file of selling prices (`scripts/gen-preview-pricing.ts`), and a test proves it agrees with the real engine. The built storefront was scanned for the cost figures and has none.

## Order creation (built)
`src/orders.ts` creates an order from a cart inside one database transaction (`withTx`). The browser sends choices and contact details only; the server recomputes every price from the catalogue, applies the coupon and the Kuwait delivery rate from `shipping_rates`, checks the address (the area must belong to the governorate), and writes the order, its items as bilingual snapshots, a pending payment and a `created` event. A checkout key (`idempotency_key`) makes a double click or retry return the same order. Any failure rolls everything back.
`npm run test:db` starts a throwaway PostgreSQL, loads `schema.sql` and `seed-reference.sql`, and runs 10 tests against it (snapshot contents, tampered prices ignored, idempotency, guest and signed-in orders, coupon rules, free-over delivery and pickup, optional proof, calculator products, refusals and rollback). Not built yet: payment confirmation webhooks, stage changes by staff, sign-in, the HTTP layer.

## Order stages for staff (built)
`src/flow.ts` decides the steps of each order, `src/orderFlow.ts` moves it, `src/auth/permissions.ts` says who may.
- **Steps:** new → artwork → (proof → approved, only when this order has a proof) → production → ready → (delivery, only for delivery orders) → delivered. Pickup orders go ready → delivered. Cancelled is separate.
- **Employee:** can move an order one step forward and assign a driver, send a proof, record the customer's decision. Cannot go back, skip, cancel or override.
- **Owner:** also moves backward or to any step of the flow, cancels (with a reason), and can override a guard with a written reason; the override is stored on the order's history.
- **Guards (so mistakes are stopped, not just discouraged):** leaving *artwork* needs a checked file for every item (or a design from the online designer); *proof* needs a proof sent, *approved* needs it approved; *production* needs the order paid; *delivery* needs a driver. Two people clicking the same order: the second is told it already moved (`STALE_STAGE`).
- **Proof is optional per order:** staff can send one on any order; the customer approves or asks for changes (a comment is required), which sends it back to artwork with a new version.
- **Cancelling:** a customer can cancel their own order (signed in, or with the order's tracking link) only while it is still *new*; after that they contact the shop. If a paid order is cancelled it is flagged `refundDue` for the owner.
- **Customer messages** (ready, out for delivery, delivered, proof ready) are queued in `notifications` in the customer's language (WhatsApp if they opted in, else email). A separate job will send them.
- `npm test`: 20 tests, `npm run test:db`: 17 tests (real PostgreSQL), typecheck clean. Not built: payment webhooks (the "paid" state is set by hand in the tests), the HTTP layer, sign-in, sending the messages.

## HTTP API and sign-in (built)
`src/http/app.ts` (Hono) exposes the store and the staff tools; `src/server.ts` runs it (`npm start`, configured by environment variables), `scripts/create-staff.ts` creates the owner and employee accounts. `npm run test:db`: 29 tests against a real PostgreSQL, `npm test`: 20 unit tests, typecheck clean.

**Public:** `GET /products`, `GET /products/:slug`, `POST /price` (live price for lines, coupon and delivery; one error per line, quote-only runs flagged), `POST /orders` (guest or signed in; `Idempotency-Key` header), `GET /orders/:number?token=` (tracking, no sign-in), `POST /orders/:number/cancel`, `POST /orders/:number/proof`.
**Customer account (optional):** `POST /auth/code/request` and `/auth/code/verify` (6-digit emailed code), `/auth/login` (password), `/auth/apple`, `/auth/logout`, `GET|PATCH /me`, `POST /me/password`, `GET /me/orders`. A verified email takes over the guest orders placed with it.
**Staff (separate session cookie):** `POST /staff/login|logout`, `GET /staff/me`, `GET /staff/orders[?stage=]`, `GET /staff/orders/:id`, `POST /staff/orders/:id/advance|driver|proof|proof/decision|cancel|notes`.

**Security choices, and the tests that prove them**
- The catalogue never carries `pricing_config` (cost rates, markups); a price or any unknown field in a request is refused (400).
- Sessions: random token in an HttpOnly, Secure, SameSite=Lax cookie; only its hash is stored. Customer and staff cookies are separate and not interchangeable.
- CSRF: JSON only (415 otherwise) plus an allowed-origins check on every write.
- Sign-in codes: stored as a keyed hash, expire in 10 minutes, single use, at most 5 requests an hour, burned after 5 wrong tries (a test caught the counter being rolled back with the failed request; fixed so wrong guesses are committed). Login failures give the same message whether the account exists or not, and password checks cost the same time either way.
- Order lookups return "not found" (not "forbidden") for a wrong token or another customer's order, so order numbers cannot be probed. Tracking views carry no staff names, driver details, internal notes or email.
- Per-IP rate limits on sign-in, price and order creation; internal errors are logged, never returned.

**Not built yet:** the real Apple identity-token check (fails closed until it has Apple's keys and the app id), the real email sender (a dev mailer prints the code), payment webhooks, file upload and virus scanning, saved addresses, and the connection of the storefront and admin previews to this API.

## Connected test site (built)
`redesign/app` can be built in two ways: the preview (sample data, nothing saved) and the connected test site (`npm run build:connected`, `VITE_CONNECTED=1`, output in `dist-connected/`). The connected build loads the catalogue from the API, gets cart and checkout totals from the server, checks coupons on the server, places real orders (idempotent), and has a tracking page (`#/track/<number>/<token>`) that needs no sign-in. The API server serves both sites from one origin (`STORE_DIR`, `ADMIN_DIR`), so there is no CORS and the cookies work.
`scripts/seed-demo.ts` loads the preview's sample catalogue into a **test** database (refuses to run without `SEED_DEMO=1`, or when orders exist); `scripts/local-stack.sh start|stop` runs PostgreSQL, the seed and the server on one machine. The test site has a fake payment button that exists only when `TEST_MODE=1` (the server refuses to start with it in production), and the owner can record a payment received outside the gateway (`POST /staff/orders/:id/payment`, reason required).
Checked end to end in a browser: shop → product → cart (bad coupon refused by the server, PRIME10 applied) → checkout → order PP-10500 saved → fake payment → tracking page. **Not connected yet:** the admin preview still shows sample data (the next step is to make it read and move the real orders), customer sign-in screens, saved addresses.
