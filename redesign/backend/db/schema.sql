-- Prime Printing Co. — standalone store database (PostgreSQL 15+)
-- Design only. Nothing here is connected to the live WooCommerce store.
--
-- Conventions
--   * Money is NUMERIC(10,3): Kuwaiti dinar has 3 decimals. Never float.
--   * Every table has an internal bigint id. Customer-facing numbers (PP-10499) are separate.
--   * Bilingual text is stored as two columns (*_en, *_ar). English is the source of truth;
--     Arabic is produced on save (glossary + translation) and can be edited by staff.
--   * Timestamps are timestamptz (UTC). The app shows Asia/Kuwait.
--   * woo_id columns keep the old WooCommerce ID so the import can be re-run and URLs/orders map back.

BEGIN;

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ───────────── enums ─────────────
CREATE TYPE ar_status        AS ENUM ('auto', 'reviewed', 'edited');
CREATE TYPE product_kind    AS ENUM ('simple', 'variable', 'digital');   -- simple: one price. variable: options and tiers. digital: a download after payment, nothing printed or shipped
CREATE TYPE pricing_model    AS ENUM ('tiered', 'area_formula', 'paper_bag', 'diecut_cards', 'paper_sticker', 'pp_sticker', 'uv_dtf');
CREATE TYPE option_kind      AS ENUM ('choice', 'addon_text', 'addon_file');
CREATE TYPE product_status   AS ENUM ('draft', 'published', 'archived', 'private');   -- published: shown in the store. draft: being prepared. private: finished but hidden (seasonal); both stay out of the public catalogue and cannot be bought
CREATE TYPE order_stage      AS ENUM ('quote', 'new', 'artwork', 'proof', 'approved', 'production', 'ready', 'delivery', 'delivered', 'cancelled');
CREATE TYPE payment_method   AS ENUM ('knet', 'card', 'deema', 'cash', 'bank_transfer', 'other');
CREATE TYPE payment_status   AS ENUM ('pending', 'paid', 'failed', 'refunded', 'partially_refunded');
CREATE TYPE proof_status     AS ENUM ('none', 'sent', 'approved', 'changes');
CREATE TYPE artwork_kind     AS ENUM ('uploaded', 'designer', 'later');
CREATE TYPE staff_role       AS ENUM ('owner', 'employee');
CREATE TYPE discount_kind    AS ENUM ('percent', 'fixed');
CREATE TYPE delivery_method  AS ENUM ('delivery', 'pickup', 'digital');   -- digital: an order of downloads only, no address, nothing shipped
CREATE TYPE carrier_kind     AS ENUM ('own_drivers', 'carrier_api', 'manual_carrier', 'pickup');
CREATE TYPE rate_mode        AS ENUM ('flat', 'weight_table', 'carrier_api');
CREATE TYPE shipment_status  AS ENUM ('pending', 'label_created', 'in_transit', 'delivered', 'exception', 'returned');
CREATE TYPE address_type     AS ENUM ('house', 'apartment', 'office');

-- ───────────── catalogue ─────────────
CREATE TABLE categories (
  id          bigserial PRIMARY KEY,
  slug        text UNIQUE NOT NULL,
  name_en     text NOT NULL,
  name_ar     text NOT NULL,
  image_id    bigint,                       -- FK added after media
  position    int  NOT NULL DEFAULT 0,
  woo_id      bigint UNIQUE,
  parent_id   bigint REFERENCES categories(id) ON DELETE SET NULL   -- one level of sub-categories
);

CREATE TABLE media (
  id          bigserial PRIMARY KEY,
  storage_key text UNIQUE NOT NULL,         -- object-storage path of the original
  mime        text NOT NULL,
  width       int,
  height      int,
  bytes       bigint,
  alt_en      text,
  alt_ar      text,
  woo_id      bigint UNIQUE,                -- attachment ID in the old library
  source_url  text,                         -- where the original still lives (the old site) until its file is copied to storage
  created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE categories ADD FOREIGN KEY (image_id) REFERENCES media(id) ON DELETE SET NULL;

CREATE TABLE products (
  id              bigserial PRIMARY KEY,
  slug_en         text UNIQUE NOT NULL,
  slug_ar         text UNIQUE,              -- Arabic permalink, same idea as _prime_ar_slug
  category_id     bigint REFERENCES categories(id) ON DELETE SET NULL,
  status          product_status NOT NULL DEFAULT 'draft',
  in_stock        boolean NOT NULL DEFAULT true,
  stock_qty       int CHECK (stock_qty >= 0),           -- pieces left to sell; NULL = not counted. Goes down when an order is paid, back up when it is cancelled
  name_en         text NOT NULL,
  name_ar         text,
  short_en        text,
  short_ar        text,
  description_en  text,
  description_ar  text,
  ar_status       ar_status NOT NULL DEFAULT 'auto',
  badge_en        text,
  badge_ar        text,
  kind            product_kind NOT NULL DEFAULT 'variable',
  tags            text[] NOT NULL DEFAULT '{}',                -- free labels for filtering in the back office, for example 'ramadan'
  old_slugs       text[] NOT NULL DEFAULT '{}',                -- earlier links of this product: they redirect to slug_en
  digital         jsonb,                                       -- digital products: {storageKey, fileName, downloadLimit, expiryDays}. storageKey never leaves the server

  pricing_model   pricing_model NOT NULL DEFAULT 'tiered',
  pricing_config  jsonb NOT NULL DEFAULT '{}'::jsonb,   -- calculator constants for non-tiered models (see DATA-MODEL.md)
  turnaround_days int  NOT NULL DEFAULT 2 CHECK (turnaround_days >= 0),  -- working days after file approval
  requires_proof  boolean NOT NULL DEFAULT false,       -- optional proof, per product
  print_prep      text CHECK (print_prep IN ('pop_box')),  -- the server prepares production files from the upload: pop_box = print PDF + die-cut EPS + proof
  designer_enabled boolean NOT NULL DEFAULT false,      -- "Design online" available
  upload_enabled  boolean NOT NULL DEFAULT true,       -- "Upload my file" offered
  later_enabled   boolean NOT NULL DEFAULT true,       -- "Send it later" offered (all three off: no design step on the product page)
  extras          jsonb NOT NULL DEFAULT '[]'::jsonb,   -- extra fields at checkout (custom text, event date, add-ons with a price): [{key,type,label,required,options}]
  allow_artwork   boolean NOT NULL DEFAULT false,       -- a simple product that still lets the customer send a design
  ready_made      boolean NOT NULL DEFAULT false,       -- the design is ours (cups, themes…): the customer picks options and buys, no file to upload
  min_order_total numeric(10,3),
  sale_kind       text CHECK (sale_kind IN ('percent', 'fixed')),   -- a sale: % off, or a fixed sale price (products with one price only)
  sale_value      numeric(10,3) CHECK (sale_value > 0),
  sale_ends_on    date,                                             -- last day of the sale in Kuwait; the normal price is back the day after. NULL = until removed
  CONSTRAINT products_sale_whole CHECK ((sale_kind IS NULL) = (sale_value IS NULL) AND (sale_kind IS DISTINCT FROM 'percent' OR sale_value <= 95)),
  ship_weight_g   int CHECK (ship_weight_g IS NULL OR ship_weight_g > 0),   -- weight of one unit; international rates need it
  ship_dims_mm    jsonb,                                                      -- packed size {l,w,h}
  ships_abroad    boolean NOT NULL DEFAULT true,                              -- false = Kuwait only (bulky, fragile…)
  hs_code         text,                                                       -- customs tariff code for international parcels
  origin_country  char(2) NOT NULL DEFAULT 'KW',
  position        int NOT NULL DEFAULT 0,
  sold_count      int NOT NULL DEFAULT 0,
  woo_id          bigint UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX products_category_idx ON products(category_id) WHERE status = 'published';

CREATE TABLE product_images (
  product_id  bigint NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  media_id    bigint NOT NULL REFERENCES media(id) ON DELETE RESTRICT,
  position    int NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, media_id)
);

-- Quantity tiers for the 'tiered' model: base price at a given quantity.
CREATE INDEX products_old_slugs_idx ON products USING gin (old_slugs);

CREATE TABLE price_tiers (
  product_id  bigint NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty         int NOT NULL CHECK (qty > 0),
  base_price  numeric(10,3) NOT NULL CHECK (base_price >= 0),
  PRIMARY KEY (product_id, qty)
);

-- Option groups (Paper, Sides, Finishing…) and add-ons (text to engrave, extra file).
CREATE TABLE option_groups (
  id          bigserial PRIMARY KEY,
  product_id  bigint NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  key         text NOT NULL,                -- stable id used in carts and orders, e.g. 'paper'
  kind        option_kind NOT NULL DEFAULT 'choice',
  label_en    text NOT NULL,
  label_ar    text NOT NULL,                -- from the glossary, exact
  required    boolean NOT NULL DEFAULT true,
  position    int NOT NULL DEFAULT 0,
  UNIQUE (product_id, key)
);

-- Final price = tier base × Π(mult) + Σ(add).
CREATE TABLE option_values (
  id          bigserial PRIMARY KEY,
  group_id    bigint NOT NULL REFERENCES option_groups(id) ON DELETE CASCADE,
  key         text NOT NULL,
  label_en    text NOT NULL,
  label_ar    text NOT NULL,
  mult        numeric(8,4) NOT NULL DEFAULT 1 CHECK (mult > 0),
  add_price   numeric(10,3) NOT NULL DEFAULT 0,
  is_default  boolean NOT NULL DEFAULT false,
  position    int NOT NULL DEFAULT 0,
  image       text,                         -- a picture of this choice (for example one design of a ready-made cup): a file name under /img or a full URL
  unit_price  numeric(10,3) NOT NULL DEFAULT 0,  -- this choice's price per piece: × quantity, added (a variable product priced by its choices alone has base 0)
  price_tiers jsonb,                        -- this choice's own price per quantity, [[qty, total], …] (each agenda size its own price); replaces the product's tier for that quantity
  details_en  text,                         -- this choice's own specs, shown under the choice on the product page
  details_ar  text,
  UNIQUE (group_id, key)
);

-- Glossary used to translate option labels and as required terms for descriptions.
CREATE TABLE glossary (
  term_en     citext PRIMARY KEY,
  term_ar     text NOT NULL
);

-- ───────────── currencies ─────────────
-- Prices are stored once, in KWD. A customer in another country can be shown and charged in their
-- own currency: price × rate (with a margin), rounded by the currency's rule. The rate used is copied
-- onto the order, so history never changes when rates move. Today only KWD is enabled; turning
-- currencies on later is a setting, not a rebuild.
CREATE TABLE currencies (
  code          char(3) PRIMARY KEY,                    -- ISO 4217
  name_en       text NOT NULL,
  name_ar       text NOT NULL,
  symbol_en     text NOT NULL,
  symbol_ar     text NOT NULL,
  decimals      smallint NOT NULL CHECK (decimals BETWEEN 0 AND 3),   -- KWD/BHD/OMR 3, USD/EUR/SAR 2, JPY 0
  enabled       boolean NOT NULL DEFAULT false,         -- customers can be charged in it
  rate_per_kwd  numeric(14,6) NOT NULL CHECK (rate_per_kwd > 0),     -- 1 KWD = rate units of this currency
  margin_pct    numeric(5,2) NOT NULL DEFAULT 0,         -- added to the market rate to cover gateway FX and drift
  rounding      text NOT NULL DEFAULT 'nearest' CHECK (rounding IN ('nearest', 'up_0_05', 'up_0_5', 'up_1')),
  rate_source   text NOT NULL DEFAULT 'manual' CHECK (rate_source IN ('manual', 'auto')),
  rate_updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE exchange_rate_history (
  id            bigserial PRIMARY KEY,
  currency_code char(3) NOT NULL REFERENCES currencies(code),
  rate_per_kwd  numeric(14,6) NOT NULL,
  at            timestamptz NOT NULL DEFAULT now()
);

-- ───────────── where we sell and how we ship ─────────────
-- Reem can sell to Kuwait only, the Gulf, or the world. `enabled` is the single source of truth;
-- the admin presets ("Kuwait only", "Gulf", "Worldwide") just switch countries on or off in bulk.
CREATE TABLE countries (
  code        char(2) PRIMARY KEY,                 -- ISO 3166-1 alpha-2
  name_en     text NOT NULL,
  name_ar     text NOT NULL,
  dial_code   text NOT NULL,                       -- '+965'
  is_gcc      boolean NOT NULL DEFAULT false,
  enabled     boolean NOT NULL DEFAULT false,      -- orders accepted from this country
  needs_postcode boolean NOT NULL DEFAULT false,
  currency_code char(3) NOT NULL DEFAULT 'KWD' REFERENCES currencies(code)   -- default currency for this country
);

CREATE TABLE carriers (
  id          bigserial PRIMARY KEY,
  key         text UNIQUE NOT NULL,                -- 'own_drivers', 'dhl', 'fedex', 'aramex', 'pickup'
  name        text NOT NULL,
  kind        carrier_kind NOT NULL,
  enabled     boolean NOT NULL DEFAULT false,
  config      jsonb NOT NULL DEFAULT '{}'::jsonb,  -- non-secret settings only (account number, service codes). API keys live in the environment.
  position    int NOT NULL DEFAULT 0
);

CREATE TABLE shipping_zones (
  id          bigserial PRIMARY KEY,
  name        text NOT NULL,                       -- 'Kuwait', 'GCC', 'Europe', 'Rest of world'
  position    int NOT NULL DEFAULT 0
);
CREATE TABLE shipping_zone_countries (
  zone_id     bigint NOT NULL REFERENCES shipping_zones(id) ON DELETE CASCADE,
  country_code char(2) NOT NULL REFERENCES countries(code),
  PRIMARY KEY (country_code)                       -- a country belongs to one zone
);

-- One row per method a customer can pick in a zone, e.g. Kuwait / own drivers / flat 2.000,
-- GCC / DHL / weight table, Rest of world / FedEx / live carrier rate.
CREATE TABLE shipping_rates (
  id            bigserial PRIMARY KEY,
  zone_id       bigint NOT NULL REFERENCES shipping_zones(id) ON DELETE CASCADE,
  carrier_id    bigint NOT NULL REFERENCES carriers(id) ON DELETE CASCADE,
  label_en      text NOT NULL,
  label_ar      text NOT NULL,
  mode          rate_mode NOT NULL DEFAULT 'flat',
  flat_price    numeric(10,3),
  weight_table  jsonb,                             -- [{up_to_g, price}] for mode 'weight_table'
  free_over     numeric(10,3),                     -- order subtotal that makes it free
  min_days      smallint,
  max_days      smallint,
  service_code  text,                              -- carrier service, e.g. DHL 'P' (Express Worldwide)
  markup_pct    numeric(5,2) NOT NULL DEFAULT 0,   -- added to live carrier rates
  enabled       boolean NOT NULL DEFAULT true,
  CHECK (mode <> 'flat' OR flat_price IS NOT NULL),
  CHECK (mode <> 'weight_table' OR weight_table IS NOT NULL)
);

-- ───────────── people ─────────────
CREATE TABLE customers (
  id              bigserial PRIMARY KEY,
  email           citext UNIQUE NOT NULL,
  email_verified  boolean NOT NULL DEFAULT false,
  name            text,
  phone           text CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{6,14}$'),   -- any country, E.164
  country_code    char(2),
  language        text NOT NULL DEFAULT 'ar' CHECK (language IN ('ar', 'en')),
  whatsapp_optin  boolean NOT NULL DEFAULT false,
  company_name    text,
  tax_number      text,                                  -- company invoices
  password_hash   text,                                  -- scrypt; NULL when the customer only uses codes / Apple
  apple_sub       text UNIQUE,                           -- Sign in with Apple subject
  apple_refresh   text,                                  -- sealed; only used to tell Apple when the account is deleted
  google_sub      text UNIQUE,                           -- Continue with Google subject
  marketing_optin boolean NOT NULL DEFAULT false,
  woo_id          bigint UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz
);

-- 6-digit email sign-in codes. Only the hash is stored; codes expire and are single-use.
CREATE TABLE login_codes (
  id          bigserial PRIMARY KEY,
  email       citext NOT NULL,
  code_hash   text NOT NULL,
  expires_at  timestamptz NOT NULL,
  attempts    int NOT NULL DEFAULT 0,
  used_at     timestamptz,
  ip          inet,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE staff_login_failures (email text NOT NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX staff_login_failures_idx ON staff_login_failures(email, at DESC);

CREATE INDEX login_codes_email_idx ON login_codes(email, created_at DESC);

CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id bigint REFERENCES customers(id) ON DELETE CASCADE,
  staff_id    bigint,                                    -- FK added after staff
  token_hash  text UNIQUE NOT NULL,
  user_agent  text,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK ((customer_id IS NULL) <> (staff_id IS NULL))
);

CREATE TABLE staff (
  id            bigserial PRIMARY KEY,
  email         citext UNIQUE NOT NULL,
  name          text NOT NULL,
  role          staff_role NOT NULL DEFAULT 'employee',   -- employee: view and move orders only
  password_hash text,
  totp_secret   text,                                     -- optional 2FA for the owner
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE sessions ADD FOREIGN KEY (staff_id) REFERENCES staff(id) ON DELETE CASCADE;

-- Back-office phones that turned on order alerts (Web Push). One row per browser; deleted when the push service says it is gone.
CREATE TABLE staff_push_subscriptions (
  id           bigserial PRIMARY KEY,
  staff_id     bigint NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  endpoint     text UNIQUE NOT NULL CHECK (length(endpoint) <= 1000),
  p256dh       text NOT NULL CHECK (length(p256dh) <= 200),
  auth         text NOT NULL CHECK (length(auth) <= 100),
  user_agent   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_ok_at   timestamptz
);
CREATE INDEX ON staff_push_subscriptions (staff_id);

CREATE TABLE drivers (
  id        bigserial PRIMARY KEY,
  name      text NOT NULL,
  phone     text NOT NULL,
  active    boolean NOT NULL DEFAULT true
);

-- Kuwait addresses use the structured fields (governorate → area → block / street / house / avenue / floor / apartment).
-- Every other country uses the generic lines. The CHECK below enforces the right set per country.
CREATE TABLE governorates (
  id        smallint PRIMARY KEY,
  name_en   text NOT NULL,
  name_ar   text NOT NULL
);
CREATE TABLE areas (
  id             serial PRIMARY KEY,
  governorate_id smallint NOT NULL REFERENCES governorates(id),
  name_en        text NOT NULL,
  name_ar        text NOT NULL
);

CREATE TABLE addresses (
  id            bigserial PRIMARY KEY,
  customer_id   bigint NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label         text,
  type          address_type NOT NULL DEFAULT 'house',
  recipient     text NOT NULL,
  phone         text NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  country_code  char(2) NOT NULL REFERENCES countries(code),
  -- Kuwait
  governorate_id smallint REFERENCES governorates(id),
  area_id       int REFERENCES areas(id),
  block         text,
  street        text,
  avenue        text,
  house         text,
  building      text,
  floor         text,
  apartment     text,
  -- everywhere else
  line1         text,
  line2         text,
  city          text,
  region        text,
  postal_code   text,
  notes         text,                                      -- for the driver or courier
  lat           double precision,                          -- the pin the customer dropped on the map
  lng           double precision,
  is_default    boolean NOT NULL DEFAULT false,
  CHECK (country_code <> 'KW' OR (governorate_id IS NOT NULL AND area_id IS NOT NULL AND block IS NOT NULL AND street IS NOT NULL)),
  CHECK (country_code = 'KW' OR (line1 IS NOT NULL AND city IS NOT NULL))
);
CREATE UNIQUE INDEX addresses_one_default ON addresses(customer_id) WHERE is_default;

-- ───────────── offers ─────────────
CREATE TABLE coupons (
  id            bigserial PRIMARY KEY,
  code          citext UNIQUE NOT NULL,
  kind          discount_kind NOT NULL,
  amount        numeric(10,3) NOT NULL CHECK (amount > 0),
  min_subtotal  numeric(10,3),
  max_uses      int,
  per_customer  int,
  starts_at     timestamptz,
  ends_at       timestamptz,
  active        boolean NOT NULL DEFAULT true,
  woo_id        bigint UNIQUE,
  -- which products the code works on: all, only the listed products/categories, or everything except them
  scope         text NOT NULL DEFAULT 'all' CHECK (scope IN ('all', 'include', 'exclude')),
  product_ids   bigint[] NOT NULL DEFAULT '{}',
  category_ids  bigint[] NOT NULL DEFAULT '{}'
);

-- ───────────── orders ─────────────
CREATE SEQUENCE order_number_seq START 10500;      -- continues after the last WooCommerce order

CREATE TABLE orders (
  id               bigserial PRIMARY KEY,
  number           text UNIQUE NOT NULL DEFAULT ('PP-' || nextval('order_number_seq')),
  staff_alerted_at timestamptz,                              -- when staff phones were told about this paid order (sent once)
  is_test          boolean NOT NULL DEFAULT false,           -- placed with the owner's test code: no payment taken, never sent to accounting, Prime Flow or Meta
  customer_id      bigint REFERENCES customers(id) ON DELETE SET NULL,   -- NULL for guest checkout: an account is optional
  guest_email      citext,
  contact_name     text NOT NULL DEFAULT '',                 -- who to reach about this order (guests have no customer row)
  contact_phone    text CHECK (contact_phone IS NULL OR contact_phone ~ '^\+[1-9][0-9]{6,14}$'),
  access_token     text UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(16), 'hex'),  -- guest tracking link, no sign-in needed
  tracking         jsonb,                                      -- ad-tracking context, stored only when the visitor accepted tracking (browser ids, UTM, IP/user agent for Meta)
  idempotency_key  text UNIQUE,                                -- the browser sends one per checkout attempt, so a double click or retry never creates two orders
  ship_country     char(2) NOT NULL DEFAULT 'KW' REFERENCES countries(code),
  shipping_rate_id bigint REFERENCES shipping_rates(id) ON DELETE SET NULL,
  shipping_label   text,                                     -- method name as the customer saw it
  currency         char(3) NOT NULL DEFAULT 'KWD' REFERENCES currencies(code),   -- what the customer is charged in
  fx_rate          numeric(14,6) NOT NULL DEFAULT 1,         -- 1 KWD = fx_rate units of `currency`, frozen at order time
  charge_total     numeric(14,3) NOT NULL DEFAULT 0,         -- total in `currency`, rounded by its rule
  incoterm         text NOT NULL DEFAULT 'DAP' CHECK (incoterm IN ('DAP', 'DDP')),  -- DAP: the receiver pays import duties and taxes
  stage            order_stage NOT NULL DEFAULT 'new',
  proof_required   boolean NOT NULL DEFAULT false,           -- false: the proof and approved stages are skipped for this order
  proof_status     proof_status NOT NULL DEFAULT 'none',     -- where the proof is, once one is needed (none until staff send it)
  delivery_method  delivery_method NOT NULL DEFAULT 'delivery',
  address_snapshot jsonb,                                    -- copy of the address at order time
  subtotal         numeric(10,3) NOT NULL CHECK (subtotal >= 0),
  discount         numeric(10,3) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  delivery_fee     numeric(10,3) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  total            numeric(10,3) NOT NULL CHECK (total >= 0),
  coupon_id        bigint REFERENCES coupons(id) ON DELETE SET NULL,
  company_name     text,                                     -- company invoice
  tax_number       text,
  gift_name        text,                                     -- gift delivery
  gift_phone       text,
  gift_note        text,
  eta              date,
  due_at           timestamptz,
  customer_note    text,
  whatsapp_optin   boolean NOT NULL DEFAULT false,
  placed_at        timestamptz NOT NULL DEFAULT now(),
  cancelled_at     timestamptz,
  woo_id           bigint UNIQUE,
  CHECK (customer_id IS NOT NULL OR guest_email IS NOT NULL),
  CHECK (total = subtotal - discount + delivery_fee),            -- all order amounts are KWD
  CHECK (currency <> 'KWD' OR (fx_rate = 1 AND charge_total = total))
);
CREATE INDEX orders_country_idx  ON orders(ship_country);
CREATE INDEX orders_stage_idx    ON orders(stage, placed_at DESC);
CREATE INDEX orders_customer_idx ON orders(customer_id, placed_at DESC);

CREATE TABLE order_items (
  id            bigserial PRIMARY KEY,
  order_id      bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id    bigint REFERENCES products(id) ON DELETE SET NULL,   -- may be deleted later; snapshot below survives
  product_name_en text NOT NULL,
  product_name_ar text,
  qty           int NOT NULL CHECK (qty > 0),
  unit_price    numeric(10,3) NOT NULL,
  line_total    numeric(10,3) NOT NULL,
  spec          jsonb NOT NULL DEFAULT '[]'::jsonb,        -- [{group, value}] in both languages, as the customer saw it
  config        jsonb NOT NULL DEFAULT '{}'::jsonb,        -- exact inputs (option keys, bag size, add-on text) so "Order again" rebuilds the same line
  artwork_kind  artwork_kind NOT NULL DEFAULT 'later',
  position      int NOT NULL DEFAULT 0,
  stock_taken   int NOT NULL DEFAULT 0                    -- pieces this line took from products.stock_qty when it was paid
);
CREATE INDEX order_items_order_idx ON order_items(order_id);

-- Files are private: object storage with signed URLs, never public paths.
CREATE TABLE order_files (
  id            bigserial PRIMARY KEY,
  order_item_id bigint NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  storage_key   text UNIQUE NOT NULL,
  original_name text NOT NULL,
  mime          text,
  bytes         bigint CHECK (bytes IS NULL OR bytes <= 500::bigint * 1024 * 1024 * 1024),
  check_status  text NOT NULL DEFAULT 'pending' CHECK (check_status IN ('pending', 'ok', 'needs_fix')),
  check_note    text,                                      -- what to fix, shown to the customer
  uploaded_at   timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL DEFAULT now() + interval '90 days',   -- customer artwork is kept for a limited time, then deleted to save space
  purged_at     timestamptz,                               -- set when the file itself was deleted; the row stays so the order still shows what was sent
  kind          text NOT NULL DEFAULT 'artwork' CHECK (kind IN ('artwork', 'uv_tiff', 'pop_print', 'pop_diecut', 'pop_proof', 'print_pdf', 'cut_file', 'proof')),   -- all but artwork are files the server made from an artwork file (staff only)
  source_id     bigint REFERENCES order_files(id) ON DELETE CASCADE,                    -- the artwork a uv_tiff was made from
  meta          jsonb                                      -- uv_tiff: size, source DPI, crop; artwork: why a print file could not be made
);

CREATE TABLE order_events (                                 -- timeline + audit of every change
  id          bigserial PRIMARY KEY,
  order_id    bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  at          timestamptz NOT NULL DEFAULT now(),
  actor_staff bigint REFERENCES staff(id) ON DELETE SET NULL,
  actor_customer bigint REFERENCES customers(id) ON DELETE SET NULL,
  kind        text NOT NULL,                               -- stage_changed, note, proof_sent, proof_approved, file_checked…
  from_stage  order_stage,
  to_stage    order_stage,
  note        text,
  data        jsonb
);
CREATE INDEX order_events_order_idx ON order_events(order_id, at);

CREATE TABLE proofs (                                       -- optional, per order
  id          bigserial PRIMARY KEY,
  order_id    bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  version     int NOT NULL DEFAULT 1,
  storage_key text NOT NULL,
  status      proof_status NOT NULL DEFAULT 'sent',
  customer_comment text,
  sent_at     timestamptz NOT NULL DEFAULT now(),
  decided_at  timestamptz,
  UNIQUE (order_id, version)
);

-- One order can ship in several parcels. Own drivers (Kuwait) and carriers (DHL, FedEx…) use the same table.
CREATE TABLE shipments (
  id            bigserial PRIMARY KEY,
  order_id      bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  carrier_id    bigint NOT NULL REFERENCES carriers(id),
  driver_id     bigint REFERENCES drivers(id) ON DELETE SET NULL,   -- own drivers only
  service       text,
  tracking_no   text,
  tracking_url  text,
  label_key     text,                                                -- shipping label PDF in private storage
  weight_g      int,
  charged       numeric(10,3) NOT NULL DEFAULT 0,                    -- what the customer paid for shipping
  carrier_cost  numeric(10,3),                                       -- what the carrier billed us, for margin reports
  customs       jsonb,                                               -- declared value, HS codes, description
  status        shipment_status NOT NULL DEFAULT 'pending',
  shipped_at    timestamptz,
  delivered_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (carrier_id, tracking_no)
);
CREATE INDEX shipments_order_idx ON shipments(order_id);

-- ───────────── payments ─────────────
CREATE TABLE payments (
  id            bigserial PRIMARY KEY,
  order_id      bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  method        payment_method NOT NULL,
  gateway       text,                                       -- 'upayments' | 'deema' | 'myfatoorah' | …
  status        payment_status NOT NULL DEFAULT 'pending',
  currency      char(3) NOT NULL DEFAULT 'KWD' REFERENCES currencies(code),
  amount        numeric(14,3) NOT NULL CHECK (amount >= 0),               -- in `currency`, what the gateway charged
  amount_kwd    numeric(10,3) NOT NULL CHECK (amount_kwd >= 0),           -- the same, in KWD, for reports and QuickBooks
  gateway_ref   text,                                       -- gateway transaction / invoice id
  instalments_paid smallint,                                -- Deema: 0–4
  raw_webhook   jsonb,                                      -- last gateway payload, for disputes
  paid_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (gateway, gateway_ref)
);
CREATE INDEX payments_order_idx ON payments(order_id);

CREATE TABLE refunds (
  id          bigserial PRIMARY KEY,
  payment_id  bigint NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  amount      numeric(14,3) NOT NULL CHECK (amount > 0),               -- in the payment's currency
  reason      text,
  gateway_ref text,
  by_staff    bigint REFERENCES staff(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE invoices (
  id            bigserial PRIMARY KEY,
  order_id      bigint UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  number        text UNIQUE NOT NULL,
  storage_key   text,
  quickbooks_id text,                                       -- sales receipt id, set by the sync
  synced_at     timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Quotes asked for on the site: staff answer with one price, the customer pays it through the normal checkout.
CREATE TABLE quote_requests (
  id          bigserial PRIMARY KEY,
  customer_id bigint REFERENCES customers(id) ON DELETE SET NULL,
  contact     text NOT NULL,
  product_id  bigint REFERENCES products(id) ON DELETE SET NULL,
  config      jsonb NOT NULL DEFAULT '{}'::jsonb,
  message     text,
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'quoted', 'won', 'lost')),
  quoted_total numeric(10,3),
  converted_order_id bigint REFERENCES orders(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  token       text UNIQUE,                                  -- the customer's link; also what the cart line carries
  name        text,
  email       text,
  phone       text,
  language    text NOT NULL DEFAULT 'ar' CHECK (language IN ('ar', 'en')),
  qty         int CHECK (qty > 0),
  spec        jsonb NOT NULL DEFAULT '[]'::jsonb,           -- the choices, as shown to people
  staff_note  text,
  quoted_at   timestamptz,
  quoted_by   bigint REFERENCES staff(id) ON DELETE SET NULL,
  valid_until date
);

-- ───────────── system ─────────────
CREATE TABLE notifications (                                -- every email / WhatsApp / push we send
  id          bigserial PRIMARY KEY,
  customer_id bigint REFERENCES customers(id) ON DELETE SET NULL,
  order_id    bigint REFERENCES orders(id) ON DELETE SET NULL,
  channel     text NOT NULL CHECK (channel IN ('email', 'whatsapp', 'push')),
  template    text NOT NULL,
  language    text NOT NULL CHECK (language IN ('ar', 'en')),
  status      text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
  provider_ref text,
  error       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE push_devices (                                -- iPhones running the Prime app that allowed notifications
  id          bigserial PRIMARY KEY,
  customer_id bigint REFERENCES customers(id) ON DELETE CASCADE,   -- null for a guest: then it is linked to their orders below
  apns_token  text UNIQUE NOT NULL,
  language    text NOT NULL DEFAULT 'ar' CHECK (language IN ('ar', 'en')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_seen   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE settings (                                    -- store phone, shipping defaults, toggles; secrets live in the environment, not here
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO settings(key, value) VALUES
  ('store',  '{"phone": "+965 6506 8000", "whatsapp": "96565068000", "currency": "KWD"}'),
  ('currency', '{"mode": "kwd_only", "note": "kwd_only = charge KWD everywhere; by_country = charge in the country default currency"}'),
  ('selling', '{"preset": "kuwait", "guest_checkout": true, "account_optional": true}'),
  ('orders', '{"proof_on_every_order": false, "max_online_bag_qty": 2000}');

CREATE TABLE redirects (                                   -- old WordPress URLs → new URLs (301)
  from_path   text PRIMARY KEY,
  to_path     text NOT NULL,
  hits        int NOT NULL DEFAULT 0
);

CREATE TABLE audit_log (                                   -- staff changes to products, prices, settings
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  staff_id    bigint REFERENCES staff(id) ON DELETE SET NULL,
  action      text NOT NULL,
  entity      text NOT NULL,
  entity_id   text,
  before      jsonb,
  after       jsonb
);

CREATE TABLE import_runs (                                 -- one row per WooCommerce import, so it can be re-run safely
  id          bigserial PRIMARY KEY,
  source      text NOT NULL,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  counts      jsonb,
  warnings    jsonb
);

-- Keep updated_at honest.
CREATE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
-- KWD orders need no conversion: fill charge_total from total when the app leaves it unset.
CREATE FUNCTION order_fill_charge() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.currency = 'KWD' AND NEW.charge_total = 0 THEN NEW.charge_total = NEW.total; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_fill_charge BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION order_fill_charge();
CREATE TRIGGER products_touch BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

COMMIT;

-- Digital products: one row per purchased download. The token in the link is the only credential; it expires and has a download limit.
CREATE TABLE downloads (
  id             bigserial PRIMARY KEY,
  order_item_id  bigint NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  token          text UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(24), 'hex'),
  max_downloads  int NOT NULL CHECK (max_downloads > 0),
  used           int NOT NULL DEFAULT 0,
  expires_at     timestamptz NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_item_id)
);

-- Keys for payment, email and marketing services, entered by the owner in the admin page.
-- Values are encrypted by the server (AES-256-GCM) before they are stored; the browser never gets them back.
CREATE TABLE integration_settings (
  provider    text NOT NULL,
  key         text NOT NULL,
  value_enc   text NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  bigint REFERENCES staff(id) ON DELETE SET NULL,
  PRIMARY KEY (provider, key)
);

ALTER FUNCTION touch_updated_at() SET search_path = store, pg_temp;
ALTER FUNCTION order_fill_charge() SET search_path = store, pg_temp;

-- QuickBooks: one row per paid order, from queued to synced (see src/quickbooks.ts). Failed rows retry with back-off.
CREATE TABLE quickbooks_sync (
  order_id    bigint PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','synced','failed')),
  receipt_id  text,
  attempts    int NOT NULL DEFAULT 0,
  last_error  text,
  next_try_at timestamptz NOT NULL DEFAULT now(),
  synced_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX quickbooks_sync_due_idx ON quickbooks_sync(status, next_try_at);

-- Prime Flow (production board): one row per paid order, from queued to sent (see src/primeFlow.ts). Failed rows retry with back-off.
CREATE TABLE primeflow_sync (
  order_id    bigint PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  attempts    int NOT NULL DEFAULT 0,
  last_error  text,
  next_try_at timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX primeflow_sync_due_idx ON primeflow_sync(status, next_try_at);

-- Which orders each staff member has opened, so the new-orders count drops as soon as they look at one.
CREATE TABLE staff_order_views (
  staff_id  bigint NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  order_id  bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  seen_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (staff_id, order_id)
);
CREATE INDEX ON staff_order_views (order_id);

-- One-off announcement emails to past customers (for example "the new website is live"), sent in daily batches.
CREATE TABLE announcements (
  id          bigserial PRIMARY KEY,
  slug        text UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9-]{3,60}$'),
  released    boolean NOT NULL DEFAULT false,            -- nothing is sent until the owner starts it
  meta        jsonb NOT NULL DEFAULT '{}',               -- code, percent, until, imageUrl
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE announcement_recipients (
  id              bigserial PRIMARY KEY,
  announcement_id bigint NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  email           citext NOT NULL CHECK (length(email) <= 320),
  name            text CHECK (length(name) <= 200),
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  sent_at         timestamptz,
  provider_id     text,
  error           text,
  UNIQUE (announcement_id, email)
);
CREATE INDEX announcement_recipients_due_idx ON announcement_recipients (announcement_id, status, id);
-- Addresses that unsubscribed from offers. Order emails still go to them.
CREATE TABLE email_suppressions (
  email   citext PRIMARY KEY,
  reason  text NOT NULL DEFAULT 'unsubscribed',
  at      timestamptz NOT NULL DEFAULT now()
);

-- Storefront page views, counted without cookies: the visitor code is a keyed hash of IP + browser + the Kuwait date (changes daily, cannot be reversed).
CREATE TABLE page_views (
  id        bigserial PRIMARY KEY,
  at        timestamptz NOT NULL DEFAULT now(),
  page      text NOT NULL CHECK (length(page) <= 40),
  slug      text CHECK (length(slug) <= 120),
  referrer  text CHECK (length(referrer) <= 120),
  device    text NOT NULL CHECK (device IN ('phone', 'tablet', 'desktop')),
  visitor   text NOT NULL CHECK (length(visitor) <= 32)
);
CREATE INDEX page_views_at_idx ON page_views (at);
CREATE INDEX page_views_page_idx ON page_views (page, slug);

-- "Trusted by" client logos on the storefront home page, managed by the owner.
CREATE TABLE client_logos (
  id          bigserial PRIMARY KEY,
  name        text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  image       text NOT NULL CHECK (length(image) <= 600),   -- public address in the photos bucket
  position    int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ───────────── saved carts ─────────────
-- A copy of the shopping cart, so it survives when the device's own storage is lost (the iPhone app's web view). Only product
-- choices (no personal details). Found by a long-lived cookie, or by the signed-in customer. Older than 30 days are deleted.
CREATE TABLE carts (
  id          text PRIMARY KEY,
  customer_id bigint REFERENCES customers(id) ON DELETE CASCADE,
  data        jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX carts_customer_idx ON carts(customer_id, updated_at DESC) WHERE customer_id IS NOT NULL;
CREATE INDEX carts_updated_idx ON carts(updated_at);

-- which phone gets the push notifications of an order (a guest's order has no account to find the phone by)
CREATE TABLE order_push_devices (
  order_id  bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  device_id bigint NOT NULL REFERENCES push_devices(id) ON DELETE CASCADE,
  PRIMARY KEY (order_id, device_id)
);

-- ───────────── Prime Designer (online design, approved before it goes in the cart) ─────────────
-- A design belongs to the browser's session token; the print service on the NAS renders the approved one.
CREATE TABLE designs (
  id                  bigserial PRIMARY KEY,
  product_id          bigint REFERENCES products(id) ON DELETE SET NULL,
  session_token       text NOT NULL,
  template            text NOT NULL,
  mode                text NOT NULL,
  design_json         jsonb NOT NULL,
  status              text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'rendering', 'ready', 'failed')),
  validation_warnings jsonb,
  render_error        jsonb,
  render_job_id       text,
  preview_key         text,
  proof_key           text,                 -- what the customer sees (RGB PDF, or PNG for UV DTF)
  print_key           text,                 -- what the press gets (CMYK PDF, or TIFF for UV DTF)
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX designs_session_idx ON designs(session_token);

-- ───────────── customer reviews ─────────────
-- Asked for by email once the customer has the order; nothing is public before the owner approves it. Read and written by the server only:
-- like every table of this schema, the anon and authenticated roles have no access to it at all.
-- One row per completed order that was asked for a review.
create table review_requests (
  id              uuid primary key default gen_random_uuid(),
  order_id        text        not null unique,          -- idempotency: one request per order
  order_number    text        not null,
  customer_name   text        not null,
  customer_email  text        not null,
  locale          text        not null default 'ar' check (locale in ('ar', 'en')),
  products        jsonb       not null default '[]',    -- [{ "slug": "...", "nameAr": "...", "nameEn": "..." }]
  token_hash      text        not null unique,          -- sha256 of the emailed token; the raw token is never stored
  expires_at      timestamptz not null,
  sent_at         timestamptz,
  used_at         timestamptz,                          -- set once, when the review is submitted
  created_at      timestamptz not null default now()
);

create table reviews (
  id               uuid primary key default gen_random_uuid(),
  request_id       uuid        not null unique references review_requests(id) on delete cascade,
  order_id         text        not null,
  rating           smallint    not null check (rating between 1 and 5),
  tags             text[]      not null default '{}',
  comment_original text,                                -- exactly what the customer wrote; never edited
  comment_public   text,                                -- what the site shows (admin may fix typos / remove personal data)
  display_name     text        not null,
  product_slugs    text[]      not null default '{}',
  products         jsonb       not null default '[]',
  locale           text        not null default 'ar',
  consent_publish  boolean     not null default false,  -- customer agreed to publication
  status           text        not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  featured         boolean     not null default false,  -- shown in the homepage section
  reject_reason    text,
  moderated_by     text,
  moderated_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- nothing is ever published without consent
  constraint reviews_publish_needs_consent check (status <> 'approved' or consent_publish),
  constraint reviews_featured_needs_approval check (not featured or status = 'approved')
);

create index reviews_status_created_idx on reviews (status, created_at desc);
create index reviews_public_idx on reviews (created_at desc) where status = 'approved';
create index reviews_product_slugs_idx on reviews using gin (product_slugs);
