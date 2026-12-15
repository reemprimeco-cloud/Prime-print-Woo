-- Run after schema.sql. Each block must behave as commented.
\set ON_ERROR_STOP off
\i seed-reference.sql
INSERT INTO customers(email, name, phone) VALUES ('a@example.com','A','+96555501234');          -- ok
INSERT INTO customers(email, name, phone) VALUES ('b@example.com','B','55501234');              -- FAIL: not E.164
INSERT INTO customers(email, name, phone) VALUES ('c@example.com','C','+14155550123');           -- ok: international number
INSERT INTO customers(email) VALUES ('A@EXAMPLE.COM');                                          -- FAIL: email unique, case-insensitive
INSERT INTO orders(customer_id, subtotal, discount, delivery_fee, total) VALUES (1, 20, 2, 0, 18);   -- ok, number PP-10500
INSERT INTO orders(customer_id, subtotal, discount, delivery_fee, total) VALUES (1, 20, 2, 0, 20);   -- FAIL: total mismatch
INSERT INTO orders(subtotal, total) VALUES (5, 5);                                              -- FAIL: no customer and no guest email
INSERT INTO orders(guest_email, subtotal, total) VALUES ('g@example.com', 5, 5);                -- ok, guest checkout, PP-10501
INSERT INTO products(slug_en, name_en) VALUES ('p','P');                                        -- ok
INSERT INTO price_tiers VALUES (1, 100, 7.000);                                                 -- ok
INSERT INTO price_tiers VALUES (1, 100, 8.000);                                                 -- FAIL: duplicate tier
INSERT INTO price_tiers VALUES (1, 250, -1);                                                    -- FAIL: negative price
INSERT INTO order_items(order_id, product_name_en, qty, unit_price, line_total) VALUES (1,'P',0,1,1); -- FAIL: qty > 0
INSERT INTO order_files(order_item_id, storage_key, original_name, bytes) VALUES (1,'k','x.pdf', 300*1024*1024); -- FAIL: item missing / over 200 MB
-- International / guest rules
INSERT INTO orders(guest_email, contact_name, contact_phone, ship_country, subtotal, total) VALUES ('d@example.com','D','+442071234567','GB', 10, 10);  -- ok: guest order to the UK
INSERT INTO orders(guest_email, ship_country, subtotal, total) VALUES ('e@example.com','ZZ', 10, 10);   -- FAIL: unknown country
INSERT INTO addresses(customer_id, recipient, phone, country_code, line1, city) VALUES (1,'A','+96555501234','GB','10 Downing St','London');   -- ok
INSERT INTO addresses(customer_id, recipient, phone, country_code, line1) VALUES (1,'A','+96555501234','GB','10 Downing St');   -- FAIL: city missing
INSERT INTO addresses(customer_id, recipient, phone, country_code, line1, city) VALUES (1,'A','+96555501234','KW','x','y');     -- FAIL: Kuwait needs governorate/area/block/street
INSERT INTO shipping_zone_countries VALUES (1, 'SA');   -- FAIL: country already in a zone
INSERT INTO shipping_rates(zone_id, carrier_id, label_en, label_ar, mode) VALUES (2,3,'DHL','دي إتش إل','flat');   -- FAIL: flat rate needs a price
-- Currency rules
INSERT INTO orders(guest_email, ship_country, subtotal, total, currency, fx_rate, charge_total) VALUES ('f@example.com','US',10,10,'USD',3.25,32.50);   -- ok: charged in USD
INSERT INTO orders(guest_email, subtotal, total, currency, fx_rate, charge_total) VALUES ('g2@example.com',10,10,'KWD',1,11);            -- FAIL: KWD order must charge exactly its total
INSERT INTO orders(guest_email, subtotal, total, currency) VALUES ('h@example.com',10,10,'XXX');                                         -- FAIL: unknown currency
SELECT number, ship_country, length(access_token) AS token_len FROM orders ORDER BY id;
SELECT c.code, c.enabled FROM countries c WHERE enabled;
