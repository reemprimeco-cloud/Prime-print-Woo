# Database design: standalone Prime Printing store

Status: **design only**. `db/schema.sql` loads cleanly into PostgreSQL 16 (32 tables) and `db/constraints-test.sql` passes. Nothing here touches the live WooCommerce store.

## Principles
- **KWD with 3 decimals**: `NUMERIC(10,3)` everywhere. `orders.total = subtotal − discount + delivery_fee` is enforced by the database.
- **Arabic and English side by side** (`name_en`/`name_ar`). English is the source. Arabic is produced on save from the glossary plus translation, with `ar_status` = auto / reviewed / edited. The storefront reads stored Arabic only and never translates at view time.
- **Orders are snapshots.** An order keeps the product name, spec, address and prices as the customer saw them (`product_name_*`, `spec`, `address_snapshot`), so later edits or deletions of products never change history. `order_items.config` keeps the exact inputs so "Order again" rebuilds the same line.
- **Files are private**: object storage with signed URLs. Max 200 MB per file is enforced in the table.
- **Secrets are not in the database**: gateway keys and API tokens live in environment variables.

## Tables by area (32)
| Area | Tables |
|---|---|
| Catalogue | `categories`, `media`, `products`, `product_images`, `price_tiers`, `option_groups`, `option_values`, `glossary` |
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
- Proof is **optional**: when `orders.proof_status = 'none'` the `proof` and `approved` stages are skipped (same rule as the prototype's `flowFor`).
- `order_events` records every stage change, note and file check with who did it (staff or customer).
- Delivery is by Reem's own drivers: `orders.driver_id` → `drivers`. There is no carrier integration.

## Roles
- `staff.role = 'owner'`: everything.
- `staff.role = 'employee'`: view orders and move them through stages; no product, price, customer or settings access. Enforced in the API, not only in the UI.

## Sign-in
Email + password (`argon2id`) or a 6-digit emailed code (`login_codes`: hashed, expires, limited attempts, single use), plus Sign in with Apple (`apple_sub`). Imported WooCommerce customers have no password and sign in by code, so old password hashes are not migrated.

## Known limits
- Order numbers come from a sequence (`PP-10500` onward, after the last WooCommerce order). A failed insert can leave a gap in the numbers. That is normal for sequences and harmless.
- `pricing_config` is intentionally flexible JSON. The API validates it per model with a schema (to be written next to the calculators).
- Index and partitioning needs are small at this store's volume and are not premature-optimised.
