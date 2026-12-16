# Mapping: WooCommerce / WordPress → new database

> **Decision (2026-12-16, Reem): the new site starts fresh. Customers, order history and coupons are NOT migrated.** Only the catalogue (categories, products, photos, prices, Arabic texts) comes over. The tables and rules below for customers, orders and coupons are kept for reference only and are not used. Old orders and invoices stay in WordPress export files and QuickBooks (keep the export file offline, it holds customer data; it must never go into Git).

Input: a full WordPress backup (database dump + `wp-content/uploads`) or the WooCommerce CSV exports. The import is **idempotent**: every imported row keeps its `woo_id`, and each run is logged in `import_runs`, so it can be re-run until it is clean.
The backup contains customer data and keys. It stays out of Git and is deleted after the import.

| Old (WooCommerce) | New | Notes |
|---|---|---|
| `product_cat` terms | `categories` | slug kept; Arabic name from the i18n meta or glossary |
| attachments in `uploads` | `media` | originals copied to object storage; `woo_id` = attachment ID |
| `product` post | `products` | `post_name` → `slug_en`; `_prime_ar_slug` → `slug_ar` |
| `_prime_ar_title`, `_prime_ar_excerpt`, `_prime_ar_content` | `name_ar`, `short_ar`, `description_ar` | already reviewed Arabic → `ar_status = 'reviewed'`; missing → translate with the glossary and mark `auto` |
| `_prime_pricing_model` | `pricing_model` | `custom` → `area_formula`; calculator products by `_prime_calculator_of` |
| `_prime_rate_per_cm2`, `_prime_min_price_piece`, `_prime_min_order_total`, `_prime_custom_fields`, `_prime_finishes` | `pricing_config`, `min_order_total` | |
| `_prime_pricing_specs_raw`, `_prime_paper_bag_specs_raw`, `_prime_diecut_specs_raw`, `_prime_paper_sticker_specs_raw`, `_prime_pp_sticker_specs_raw`, `_prime_uv_dtf_specs_raw` | `pricing_config` per model | checked against the PHP calculators in `inc/` |
| variations / attributes | `price_tiers`, `option_groups`, `option_values` | option labels matched to `glossary` for exact Arabic |
| `_prime_addons` (text/file add-ons) | `option_groups` with `kind = addon_text / addon_file` | |
| `shop_coupon` | `coupons` | |
| users / customers | `customers`, `addresses` | `_prime_whatsapp_optin`, `_prime_company_name`, `_prime_tax_number` mapped; Kuwait fields `_prime_block`, `_prime_street`, `_prime_avenue`, `_prime_house_no`, `_prime_building`, `_prime_floor`, `_prime_address_type`, `_prime_address_notes` → `addresses` |
| orders | `orders`, `order_items`, `payments`, `order_events` | line meta `_prime_addons_raw` → `order_items.config`; `_prime_addon_files` and the private path → `order_files` |
| order status | `orders.stage` | see below |
| `wc-quote-request` orders | `quote_requests` | paper-bag quotes |
| `_prime_gift_name/_phone/_note` | `orders.gift_*` | |
| invoices (`_prime_invoice_generated`) | `invoices` | QuickBooks id kept if present |
| shipping zones and methods | `shipping_zones`, `shipping_rates` | Armada is not carried over; own drivers become the Kuwait method |
| old URLs | `redirects` | one 301 per product, category and page |

## Status mapping
| WooCommerce | New stage | Payment |
|---|---|---|
| pending | `new` | `pending` |
| on-hold | `new` | `pending` |
| processing | `new` (or the stage stored in order meta if the old site tracked one) | `paid` |
| completed | `delivered` | `paid` |
| cancelled | `cancelled` | as paid before |
| refunded | `cancelled` | `refunded` |
| failed | `cancelled` | `failed` |
| quote-request | `quote` | none |

## Not migrated
- WordPress password hashes: customers sign in by emailed code.
- Plugins' own tables (cache, SEO, logs).
- The WordPress theme and plugin code: the new site replaces them.

## Checks after each import run
- Row counts match the source (products, customers, orders, coupons).
- Sum of order totals per month equals the WooCommerce report (KWD, 3 decimals).
- Every product has an English name, an Arabic name and at least one image, or appears in `import_runs.warnings`.
- No order has a missing customer and no guest email.

## How the import runs (built 2026-12-16)
Two steps, both safe to repeat. Everything it reads or writes about customers stays out of Git.

1. **Fetch** the public catalogue (no password): `node --experimental-strip-types --no-warnings scripts/import-woo/fetch-public.ts <folder outside the repo>`
   Reads, as any visitor would see it: categories, published products in English and Arabic (same product id, the Arabic comes from `lang=ar`), photos, and variation prices.
2. **Load**: `node --experimental-strip-types --no-warnings scripts/import-woo/load.ts <folder> [--links=links.json]` prints a report and writes nothing. Add `--apply` with `IMPORT_DATABASE_URL` set (deliberately not `DATABASE_URL`) to write.

Rules (`scripts/import-woo/map.ts`, pinned by `test/importMap.test.ts`):
- simple product → `kind = simple`, one price. No price → **draft**.
- variable product with a *Quantity* attribute → quantity tiers (each variation = a tier).
- variable product with other attributes → option groups, **only when** every combination equals the cheapest price plus the sum of extras. Otherwise a **draft** that needs a pricing decision.
- not purchasable on the old site → draft. Missing photo → noted.
- categories: top level kept, sub-categories fold into their parent (the new catalogue is flat).
- `--links`: `{"550":"business-cards"}` links an old product to one already modelled here (calculator products). It is linked, never overwritten.
- Photos: the row keeps `source_url` (old site) and is served from there until the files are copied to our own storage. **That copy must be done before the WordPress plan ends.**

First run on the live site (2026-12-16, dry run and a throwaway database): 163 products read → 142 published, 21 drafts (15 are calculator products with no fixed price, 5 priced per combination, 1 without variation prices); 293 photos; 19 categories; 32 products without an Arabic name; 39 option labels still in English. A second run changes nothing.

Not covered yet (needs the private export or REST keys): customers and addresses, orders, coupons, reviews, redirects, Prime's custom pricing tables (`_prime_*` meta) for the 208 → 163 products, WCPA add-on forms.

## The WordPress "export all content" file (WXR, 2026-12-16)
Contains 208 products (163 published, 39 private, 6 pending), 169 variations, 685 attachments, 49 add-on forms (WCPA), 22 coupons, 1163 order headers (no order lines: WooCommerce keeps them in tables the export skips) and no user accounts. Checked against the public catalogue: it adds no missing Arabic names, so the public fetch remains the source of truth for products.
Left unused on purpose: orders, coupons (22, nearly all expired or limited to particular products), customers. Possible later use: the WCPA forms (add-ons such as engraving text or an extra file) and the 45 private/pending products.
