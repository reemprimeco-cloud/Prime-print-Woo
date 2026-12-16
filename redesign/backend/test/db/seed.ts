// Shared test data. Idempotent, so every test file can call it (files run in separate processes).
import type { Pool } from 'pg';
export async function ensureSeed(pool: Pool) {
  const q = (s: string, p: unknown[] = []) => pool.query(s, p);
  await q("INSERT INTO governorates VALUES (1,'Hawalli','حولي'),(2,'Jahra','الجهراء') ON CONFLICT DO NOTHING");
  await q("INSERT INTO areas(id, governorate_id, name_en, name_ar) VALUES (1,1,'Salmiya','السالمية'),(2,2,'Naseem','النسيم') ON CONFLICT DO NOTHING");
  await q("INSERT INTO products(id, slug_en, name_en, name_ar, status) VALUES (1,'cards','Business cards','بطاقات أعمال','published'),(2,'bags','Paper bags','أكياس ورقية','published'),(3,'uv','UV DTF transfers','ملصقات UV DTF','published'),(4,'draft','Draft','مسودة','draft') ON CONFLICT DO NOTHING");
  await q("INSERT INTO products(id, slug_en, name_en, name_ar, status, kind) VALUES (5,'guide','Print guide (PDF)','دليل الطباعة (PDF)','published','digital'),(6,'pen','Prime pen','قلم برايم','published','simple') ON CONFLICT DO NOTHING");
  await q(`UPDATE products SET digital = '{"storageKey":"guide.pdf","fileName":"print-guide.pdf","downloadLimit":2,"expiryDays":30}' WHERE id = 5`);
  await q("INSERT INTO price_tiers VALUES (5,1,3.5),(6,1,2.25) ON CONFLICT DO NOTHING");
  await q("UPDATE products SET pricing_model='paper_bag', requires_proof=true WHERE id=2");
  await q("UPDATE products SET pricing_model='uv_dtf' WHERE id=3");
  await q("INSERT INTO price_tiers VALUES (1,100,7),(1,250,12),(4,100,5) ON CONFLICT DO NOTHING");
  await q("INSERT INTO option_groups(id, product_id, key, label_en, label_ar) VALUES (1,1,'sides','Sides','الأوجه'),(2,1,'finish','Finishing','التشطيب') ON CONFLICT DO NOTHING");
  await q(`INSERT INTO option_values(id, group_id, key, label_en, label_ar, mult, add_price, is_default) VALUES
    (1,1,'s1','Single-sided','وجه واحد',1,0,true),(2,1,'s2','Double-sided','وجهان',1.35,0,false),
    (3,2,'none','None','بدون',1,0,true),(4,2,'foil','Gold foil','تذهيب',1,9,false) ON CONFLICT DO NOTHING`);
  await q(`INSERT INTO coupons(id, code, kind, amount, max_uses) VALUES (1,'PRIME10','percent',10,NULL),(2,'ONCE','fixed',2,1) ON CONFLICT DO NOTHING`);
  await q(`INSERT INTO coupons(id, code, kind, amount, active) VALUES (3,'GONE','fixed',2,false) ON CONFLICT DO NOTHING`);
  await q("INSERT INTO staff(id, email, name, role) VALUES (1,'owner@example.com','Owner','owner'),(2,'staff@example.com','Employee','employee') ON CONFLICT DO NOTHING");
  await q("INSERT INTO drivers(id, name, phone) VALUES (1,'Driver One','+96555500001') ON CONFLICT DO NOTHING");
  await q("SELECT setval(pg_get_serial_sequence('option_groups','id'), 100), setval(pg_get_serial_sequence('option_values','id'), 100), setval(pg_get_serial_sequence('coupons','id'), 100)");
}
