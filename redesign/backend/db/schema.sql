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
CREATE TYPE pricing_model    AS ENUM ('tiered', 'area_formula', 'paper_bag', 'diecut_cards', 'paper_sticker', 'pp_sticker', 'uv_dtf');
CREATE TYPE option_kind      AS ENUM ('choice', 'addon_text', 'addon_file');
CREATE TYPE product_status   AS ENUM ('draft', 'published', 'archived');
CREATE TYPE order_stage      AS ENUM ('quote', 'new', 'artwork', 'proof', 'approved', 'production', 'ready', 'delivery', 'delivered', 'cancelled');
CREATE TYPE payment_method   AS ENUM ('knet', 'card', 'deema', 'cash', 'bank_transfer', 'other');
CREATE TYPE payment_status   AS ENUM ('pending', 'paid', 'failed', 'refunded', 'partially_refunded');
CREATE TYPE proof_status     AS ENUM ('none', 'sent', 'approved', 'changes');
CREATE TYPE artwork_kind     AS ENUM ('uploaded', 'designer', 'later');
CREATE TYPE staff_role       AS ENUM ('owner', 'employee');
CREATE TYPE discount_kind    AS ENUM ('percent', 'fixed');
CREATE TYPE delivery_method  AS ENUM ('delivery', 'pickup');
CREATE TYPE address_type     AS ENUM ('house', 'apartment', 'office');

-- ───────────── catalogue ─────────────
CREATE TABLE categories (
  id          bigserial PRIMARY KEY,
  slug        text UNIQUE NOT NULL,
  name_en     text NOT NULL,
  name_ar     text NOT NULL,
  image_id    bigint,                       -- FK added after media
  position    int  NOT NULL DEFAULT 0,
  woo_id      bigint UNIQUE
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
  name_en         text NOT NULL,
  name_ar         text,
  short_en        text,
  short_ar        text,
  description_en  text,
  description_ar  text,
  ar_status       ar_status NOT NULL DEFAULT 'auto',
  badge_en        text,
  badge_ar        text,
  pricing_model   pricing_model NOT NULL DEFAULT 'tiered',
  pricing_config  jsonb NOT NULL DEFAULT '{}'::jsonb,   -- calculator constants for non-tiered models (see DATA-MODEL.md)
  turnaround_days int  NOT NULL DEFAULT 2 CHECK (turnaround_days >= 0),  -- working days after file approval
  requires_proof  boolean NOT NULL DEFAULT false,       -- optional proof, per product
  designer_enabled boolean NOT NULL DEFAULT false,      -- "Design online" available
  min_order_total numeric(10,3),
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
  UNIQUE (group_id, key)
);

-- Glossary used to translate option labels and as required terms for descriptions.
CREATE TABLE glossary (
  term_en     citext PRIMARY KEY,
  term_ar     text NOT NULL
);

-- ───────────── people ─────────────
CREATE TABLE customers (
  id              bigserial PRIMARY KEY,
  email           citext UNIQUE NOT NULL,
  email_verified  boolean NOT NULL DEFAULT false,
  name            text,
  phone           text CHECK (phone IS NULL OR phone ~ '^\+965[0-9]{8}$'),   -- Kuwait numbers, E.164
  language        text NOT NULL DEFAULT 'ar' CHECK (language IN ('ar', 'en')),
  whatsapp_optin  boolean NOT NULL DEFAULT false,
  company_name    text,
  tax_number      text,                                  -- company invoices
  password_hash   text,                                  -- argon2id; NULL when the customer only uses codes / Apple
  apple_sub       text UNIQUE,                           -- Sign in with Apple subject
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

CREATE TABLE drivers (
  id        bigserial PRIMARY KEY,
  name      text NOT NULL,
  phone     text NOT NULL,
  active    boolean NOT NULL DEFAULT true
);

-- Kuwait address: governorate → area → block / street / house / avenue / floor / apartment.
CREATE TABLE governorates (
  id        smallint PRIMARY KEY,
  name_en   text NOT NULL,
  name_ar   text NOT NULL
);
CREATE TABLE areas (
  id             serial PRIMARY KEY,
  governorate_id smallint NOT NULL REFERENCES governorates(id),
  name_en        text NOT NULL,
  name_ar        text NOT NULL,
  delivery_fee   numeric(10,3)                            -- NULL = use the store default
);

CREATE TABLE addresses (
  id            bigserial PRIMARY KEY,
  customer_id   bigint NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label         text,
  type          address_type NOT NULL DEFAULT 'house',
  recipient     text NOT NULL,
  phone         text NOT NULL CHECK (phone ~ '^\+965[0-9]{8}$'),
  governorate_id smallint NOT NULL REFERENCES governorates(id),
  area_id       int NOT NULL REFERENCES areas(id),
  block         text NOT NULL,
  street        text NOT NULL,
  avenue        text,
  house         text,                                      -- house number or building
  building      text,
  floor         text,
  apartment     text,
  notes         text,                                      -- for the driver
  is_default    boolean NOT NULL DEFAULT false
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
  woo_id        bigint UNIQUE
);

-- ───────────── orders ─────────────
CREATE SEQUENCE order_number_seq START 10500;      -- continues after the last WooCommerce order

CREATE TABLE orders (
  id               bigserial PRIMARY KEY,
  number           text UNIQUE NOT NULL DEFAULT ('PP-' || nextval('order_number_seq')),
  customer_id      bigint REFERENCES customers(id) ON DELETE SET NULL,
  guest_email      citext,                                   -- when ordering without an account
  stage            order_stage NOT NULL DEFAULT 'new',
  proof_status     proof_status NOT NULL DEFAULT 'none',     -- 'none' = no proof for this order: proof/approved stages are skipped
  delivery_method  delivery_method NOT NULL DEFAULT 'delivery',
  address_snapshot jsonb,                                    -- copy of the address at order time
  subtotal         numeric(10,3) NOT NULL CHECK (subtotal >= 0),
  discount         numeric(10,3) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  delivery_fee     numeric(10,3) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  total            numeric(10,3) NOT NULL CHECK (total >= 0),
  coupon_id        bigint REFERENCES coupons(id) ON DELETE SET NULL,
  currency         char(3) NOT NULL DEFAULT 'KWD',
  company_name     text,                                     -- company invoice
  tax_number       text,
  gift_name        text,                                     -- gift delivery
  gift_phone       text,
  gift_note        text,
  driver_id        bigint REFERENCES drivers(id) ON DELETE SET NULL,
  eta              date,
  due_at           timestamptz,
  customer_note    text,
  whatsapp_optin   boolean NOT NULL DEFAULT false,
  placed_at        timestamptz NOT NULL DEFAULT now(),
  cancelled_at     timestamptz,
  woo_id           bigint UNIQUE,
  CHECK (customer_id IS NOT NULL OR guest_email IS NOT NULL),
  CHECK (total = subtotal - discount + delivery_fee)
);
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
  position      int NOT NULL DEFAULT 0
);
CREATE INDEX order_items_order_idx ON order_items(order_id);

-- Files are private: object storage with signed URLs, never public paths.
CREATE TABLE order_files (
  id            bigserial PRIMARY KEY,
  order_item_id bigint NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  storage_key   text UNIQUE NOT NULL,
  original_name text NOT NULL,
  mime          text,
  bytes         bigint CHECK (bytes IS NULL OR bytes <= 200 * 1024 * 1024),
  check_status  text NOT NULL DEFAULT 'pending' CHECK (check_status IN ('pending', 'ok', 'needs_fix')),
  check_note    text,                                      -- what to fix, shown to the customer
  uploaded_at   timestamptz NOT NULL DEFAULT now()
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

-- ───────────── payments ─────────────
CREATE TABLE payments (
  id            bigserial PRIMARY KEY,
  order_id      bigint NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  method        payment_method NOT NULL,
  gateway       text,                                       -- 'upayments' | 'deema' | 'myfatoorah' | …
  status        payment_status NOT NULL DEFAULT 'pending',
  amount        numeric(10,3) NOT NULL CHECK (amount >= 0),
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
  amount      numeric(10,3) NOT NULL CHECK (amount > 0),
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

-- Large paper-bag runs and custom sizes asked for over WhatsApp or the form.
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
  created_at  timestamptz NOT NULL DEFAULT now()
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

CREATE TABLE push_devices (
  id          bigserial PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  apns_token  text UNIQUE NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE settings (                                    -- store phone, shipping defaults, toggles; secrets live in the environment, not here
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO settings(key, value) VALUES
  ('store',  '{"phone": "+965 6506 8000", "whatsapp": "96565068000", "currency": "KWD"}'),
  ('orders', '{"proof_on_every_order": false, "max_online_bag_qty": 2000, "free_delivery_over": null}');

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
CREATE TRIGGER products_touch BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

COMMIT;
