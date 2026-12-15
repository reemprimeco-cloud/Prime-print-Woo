-- Reference data. Run after schema.sql. Kuwait is on by default; everything else is off until Reem opens it.
INSERT INTO countries(code, name_en, name_ar, dial_code, is_gcc, enabled, needs_postcode) VALUES
 ('KW','Kuwait','الكويت','+965',true,true,false),
 ('SA','Saudi Arabia','السعودية','+966',true,false,true),
 ('AE','United Arab Emirates','الإمارات','+971',true,false,false),
 ('QA','Qatar','قطر','+974',true,false,false),
 ('BH','Bahrain','البحرين','+973',true,false,true),
 ('OM','Oman','عُمان','+968',true,false,true),
 ('US','United States','الولايات المتحدة','+1',false,false,true),
 ('GB','United Kingdom','المملكة المتحدة','+44',false,false,true),
 ('DE','Germany','ألمانيا','+49',false,false,true),
 ('EG','Egypt','مصر','+20',false,false,true),
 ('IN','India','الهند','+91',false,false,true);
-- (The full ISO list is loaded by the import; these are the starting set.)

INSERT INTO carriers(key, name, kind, enabled, position) VALUES
 ('own_drivers','Prime delivery (own drivers)','own_drivers',true,1),
 ('pickup','Pick up from the shop','pickup',true,2),
 ('dhl','DHL Express','carrier_api',false,3),
 ('fedex','FedEx','carrier_api',false,4),
 ('aramex','Aramex','carrier_api',false,5);

INSERT INTO shipping_zones(name, position) VALUES ('Kuwait',1), ('Gulf (GCC)',2), ('Rest of world',3);
INSERT INTO shipping_zone_countries SELECT 1, 'KW';
INSERT INTO shipping_zone_countries SELECT 2, code FROM countries WHERE is_gcc AND code <> 'KW';
INSERT INTO shipping_zone_countries SELECT 3, code FROM countries WHERE NOT is_gcc;

-- Kuwait starter rates (sample values; Reem sets the real ones in the admin).
INSERT INTO shipping_rates(zone_id, carrier_id, label_en, label_ar, mode, flat_price, free_over, min_days, max_days)
 SELECT 1, id, 'Delivery in Kuwait', 'توصيل داخل الكويت', 'flat', 2.000, 25.000, 1, 2 FROM carriers WHERE key = 'own_drivers';
INSERT INTO shipping_rates(zone_id, carrier_id, label_en, label_ar, mode, flat_price)
 SELECT 1, id, 'Pick up from the shop', 'استلام من المحل', 'flat', 0 FROM carriers WHERE key = 'pickup';
-- International rates stay empty until a carrier agreement exists: a country with no enabled rate cannot check out.
