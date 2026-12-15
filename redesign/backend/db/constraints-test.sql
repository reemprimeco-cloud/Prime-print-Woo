-- Run after schema.sql. Each block must behave as commented.
\set ON_ERROR_STOP off
INSERT INTO customers(email, name, phone) VALUES ('a@example.com','A','+96555501234');          -- ok
INSERT INTO customers(email, name, phone) VALUES ('b@example.com','B','55501234');              -- FAIL: not E.164 Kuwait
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
SELECT number, total FROM orders ORDER BY id;
