-- Reference data. Run after schema.sql. Kuwait is on by default; everything else is off until Reem opens it.
-- Currencies: only KWD is enabled. The rates below are placeholders, set real ones in the admin before enabling.
INSERT INTO currencies(code,name_en,name_ar,symbol_en,symbol_ar,decimals,enabled,rate_per_kwd) VALUES
 ('KWD','Kuwaiti dinar','دينار كويتي','KWD','د.ك',3,true,1),
 ('SAR','Saudi riyal','ريال سعودي','SAR','ر.س',2,false,12.2),
 ('AED','UAE dirham','درهم إماراتي','AED','د.إ',2,false,11.9),
 ('QAR','Qatari riyal','ريال قطري','QAR','ر.ق',2,false,11.8),
 ('BHD','Bahraini dinar','دينار بحريني','BHD','د.ب',3,false,1.22),
 ('OMR','Omani rial','ريال عُماني','OMR','ر.ع',3,false,1.25),
 ('USD','US dollar','دولار أمريكي','USD','$',2,false,3.25),
 ('EUR','Euro','يورو','EUR','€',2,false,3.0),
 ('GBP','Pound sterling','جنيه إسترليني','GBP','£',2,false,2.55),
 ('EGP','Egyptian pound','جنيه مصري','EGP','ج.م',2,false,160),
 ('INR','Indian rupee','روبية هندية','INR','₹',2,false,270);

INSERT INTO countries(code, name_en, name_ar, dial_code, is_gcc, enabled, needs_postcode, currency_code) VALUES
 ('KW','Kuwait','الكويت','+965',true,true,false,'KWD'),
 ('SA','Saudi Arabia','السعودية','+966',true,false,true,'SAR'),
 ('AE','United Arab Emirates','الإمارات','+971',true,false,false,'AED'),
 ('QA','Qatar','قطر','+974',true,false,false,'QAR'),
 ('BH','Bahrain','البحرين','+973',true,false,true,'BHD'),
 ('OM','Oman','عُمان','+968',true,false,true,'OMR'),
 ('US','United States','الولايات المتحدة','+1',false,false,true,'USD'),
 ('GB','United Kingdom','المملكة المتحدة','+44',false,false,true,'GBP'),
 ('DE','Germany','ألمانيا','+49',false,false,true,'EUR'),
 ('EG','Egypt','مصر','+20',false,false,true,'EGP'),
 ('IN','India','الهند','+91',false,false,true,'INR');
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
