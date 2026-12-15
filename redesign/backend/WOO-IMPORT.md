# Mapping: WooCommerce / WordPress → new database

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
