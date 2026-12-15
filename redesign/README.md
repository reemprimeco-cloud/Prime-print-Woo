# Prime redesign prototypes

Design prototypes only. Nothing here is deployed, and the live theme
(`wp-content/themes/prime-printing/`) is untouched.

| Folder | What |
|---|---|
| `directions/` | The three visual directions (A Proof sheet, B Press night, C Paper stack). Reem picked **C**. |
| `app/` | Vite + React + TypeScript. One codebase, two apps: `store.html` (storefront) and `admin.html` (back office). |

```bash
cd redesign/app
npm install
npm run dev            # open /store.html or /admin.html
npm run build          # dist/store/store.html and dist/admin/admin.html (single files + img/)
npm run typecheck
```

## Structure

- `src/shared/tokens.css`: brand tokens. **Fonts are two variables** (`--font-lat`, `--font-ar`); change them there to swap the typeface everywhere.
- `src/shared/data.ts`: mock catalogue, orders and customers, shaped like WooCommerce REST resources. Pricing model: `tier base × Π(option %) + Σ(fixed add-ons)`.
- `src/shared/glossary.ts`: the English → Arabic print glossary used for automatic translation.
- `src/shared/i18n.tsx`: language context, RTL switch, KWD formatting (3 decimals).
- `src/store/`: storefront pages and components. `src/admin/`: back-office pages, charts and state.

## Automatic Arabic (enter products in English only)

1. **Option names and values** (paper, sizes, finishes) are translated from the glossary. One approved Arabic term per English term, so they are exact.
2. **Titles and descriptions** are machine-translated **on save** (server side), with the glossary passed in as required terminology. The editor shows the Arabic next to the English, flags any word not in the glossary, and offers "Edit Arabic" (locks a manual fix) and "Mark reviewed".
3. The storefront **never translates at view time**. It reads the stored Arabic, which is the same single-product model the theme already uses (`_prime_ar_title`, `_prime_ar_content`, `_prime_ar_excerpt`, `_prime_ar_slug` in `inc/i18n-products.php`).

Machine translation is not 100% on its own. The guarantee comes from the glossary for structured fields plus a quick review on free text.

## Mapping to implementation

**Path 1: WooCommerce theme (Cloudways).** Port the tokens and CSS into the theme's `assets/css`. Each page component becomes a template (`front-page.php`, `woocommerce/single-product.php`, `cart`, `checkout`, `myaccount`). Keep React only for the interactive islands (calculator, upload, checkout validation, sliders) mounted into PHP templates. UPayments and Deema keep their current plugin and `inc/` integrations. Delivery is Prime's own drivers (zones and fees per governorate in Settings), with no third-party courier.

**Path 2: headless Next.js + WooCommerce.** The components move almost as-is into Next.js App Router pages, with real URLs (`/product/[slug]`, `/ar/...`) in place of hash routes. Data comes from the WooCommerce Store API (cart, checkout) and REST API v3 (catalogue). Auth uses JWT or Application Passwords plus Sign in with Apple. This is the better base for the iOS app (Capacitor or native) and for a future custom platform.

**Back office on the WooCommerce REST API.** Orders use `/wc/v3/orders` with custom statuses for the stages (`wc-artwork`, `wc-proof`, `wc-approved`, `wc-production`, `wc-ready`, `wc-out-for-delivery`), plus order notes and meta for proofs. Proof and customer approval are **optional**: a product flag (`_prime_proof`) says whether its orders usually get a proof, and staff can request one on any single order. Orders without a proof skip `wc-proof` and `wc-approved` and go from artwork check to production. Products use `/wc/v3/products`, with options and pricing stored as product meta. Customers use `/wc/v3/customers`, coupons use `/wc/v3/coupons`, and reports use `/wc-analytics/*`. Integration keys stay server side, in a small `prime/v1` REST namespace that also receives the webhooks.

## Notes

- Testimonials on the home page are **marked sample**. Replace them with real reviews before launch.
- Contact details, prices and names are sample data.
- Sign-in is by email (password or emailed code) plus Sign in with Apple, which App Store review requires for the iOS app.
