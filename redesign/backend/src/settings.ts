import { parseP8 } from './apns.ts';
import type { Pool } from 'pg';
import type { Sealer } from './secrets.ts';

export type FieldDef = { key: string; label: { en: string; ar: string }; secret?: boolean; options?: string[]; placeholder?: string; optional?: boolean };
export type ProviderDef = { id: string; name: string; purpose: { en: string; ar: string }; fields: FieldDef[]; usedBy: 'payments' | 'email' | 'marketing' | 'accounting' | 'website' | 'testing'; minLength?: number };

/** What the admin "Integrations" page offers. Secret fields are write-only: the server never sends them back. */
export const PROVIDERS: ProviderDef[] = [
  { id: 'upayments', name: 'UPayments', usedBy: 'payments',
    purpose: { en: 'KNET and cards, on the UPayments payment page.', ar: 'كي نت والبطاقات عبر صفحة دفع UPayments.' },
    fields: [
      { key: 'mode', label: { en: 'Mode', ar: 'الوضع' }, options: ['test', 'live'] },
      { key: 'api_key', label: { en: 'API key (Bearer token)', ar: 'مفتاح API' }, secret: true },
      { key: 'api_secret', label: { en: 'API secret (HMAC)', ar: 'المفتاح السري (HMAC)' }, secret: true, optional: true },
      { key: 'page', label: { en: 'Payment page', ar: 'صفحة الدفع' }, options: ['hosted', 'whitelabel'], optional: true },
    ] },
  { id: 'deema', name: 'Deema', usedBy: 'payments',
    purpose: { en: 'Buy now, pay later in 4 instalments (Kuwait only).', ar: 'اشترِ الآن وادفع على 4 دفعات (داخل الكويت فقط).' },
    fields: [
      { key: 'mode', label: { en: 'Mode', ar: 'الوضع' }, options: ['sandbox', 'production'] },
      { key: 'api_key', label: { en: 'API key', ar: 'مفتاح API' }, secret: true },
    ] },
  { id: 'resend', name: 'Resend', usedBy: 'email',
    purpose: { en: 'Sends order updates and sign-in codes from your shop email.', ar: 'يرسل تحديثات الطلبات ورموز الدخول من بريد المتجر.' },
    fields: [
      { key: 'api_key', label: { en: 'API key', ar: 'مفتاح API' }, secret: true },
      { key: 'from', label: { en: 'Send from', ar: 'يُرسل من' }, placeholder: 'Prime Printing <sales@primekw.net>' },
    ] },
  { id: 'meta', name: 'Meta', usedBy: 'marketing',
    purpose: { en: 'Pixel and server-side purchase events.', ar: 'البكسل وأحداث الشراء من الخادم.' },
    fields: [
      { key: 'pixel_id', label: { en: 'Pixel (dataset) ID', ar: 'معرّف البكسل' } },
      { key: 'capi_token', label: { en: 'Conversions API token', ar: 'رمز Conversions API' }, secret: true, optional: true },
      { key: 'test_event_code', label: { en: 'Test event code', ar: 'رمز اختبار الأحداث' }, optional: true },
    ] },
];
PROVIDERS.push({ id: 'quickbooks', name: 'QuickBooks', usedBy: 'accounting',
  purpose: { en: 'Every paid order becomes a Sales Receipt (not an invoice) in QuickBooks Online, waiting in Undeposited Funds for the bank deposit.', ar: 'كل طلب مدفوع يصبح إيصال بيع (وليس فاتورة) في QuickBooks Online، ينتظر في Undeposited Funds حتى إيداع البنك.' },
  fields: [
    { key: 'environment', label: { en: 'Environment', ar: 'البيئة' }, options: ['production', 'sandbox'] },
    { key: 'client_id', label: { en: 'Intuit app Client ID', ar: 'معرّف تطبيق Intuit (Client ID)' }, secret: true },
    { key: 'client_secret', label: { en: 'Intuit app Client Secret', ar: 'السر (Client Secret)' }, secret: true },
    { key: 'item_id', label: { en: 'Sales item ID', ar: 'رقم صنف المبيعات (Item ID)' }, placeholder: 'e.g. 12' },
    { key: 'deposit_account_id', label: { en: 'Deposit account ID (blank = Undeposited Funds)', ar: 'رقم حساب الإيداع (فارغ = Undeposited Funds)' }, optional: true },
    { key: 'sync_from', label: { en: 'Send orders paid from (YYYY-MM-DD)', ar: 'إرسال الطلبات المدفوعة من تاريخ' }, placeholder: '2026-12-17', optional: true },
  ] });
PROVIDERS.push({ id: 'primeflow', name: 'Prime Flow', usedBy: 'accounting',
  purpose: { en: 'Every paid order is pushed once to the Prime Flow production board, in the same format the old store used.', ar: 'كل طلب مدفوع يُرسل مرة واحدة إلى لوحة الإنتاج Prime Flow، بنفس صيغة المتجر القديم.' },
  fields: [
    { key: 'webhook_url', label: { en: 'Webhook address', ar: 'رابط الاستقبال (Webhook)' }, placeholder: 'https://flow.primekw.net/api/webhooks/woocommerce' },
    { key: 'secret', label: { en: 'Shared secret (WOOCOMMERCE_WEBHOOK_SECRET)', ar: 'السر المشترك (WOOCOMMERCE_WEBHOOK_SECRET)' }, secret: true },
    { key: 'sync_from', label: { en: 'Send orders paid from (YYYY-MM-DD)', ar: 'إرسال الطلبات المدفوعة من تاريخ' }, placeholder: '2026-12-19', optional: true },
  ] });
PROVIDERS.push({ id: 'testorders', name: 'Test orders', usedBy: 'testing',
  purpose: { en: 'Type this code in the cart code box to place an order without paying. The order lands on the board marked TEST and is never sent to QuickBooks, Prime Flow or Meta.', ar: 'اكتبي هذا الكود في خانة كود الخصم بالسلة لإرسال طلب بدون دفع. يصل الطلب إلى لوحة الطلبات بعلامة «تجريبي» ولا يُرسل إلى QuickBooks أو Prime Flow أو Meta.' },
  fields: [{ key: 'code', label: { en: 'Test code (at least 6 letters or numbers)', ar: 'كود التجربة (6 أحرف أو أرقام على الأقل)' }, secret: true }] });
PROVIDERS.push({ id: 'googlemaps', name: 'Google Maps', usedBy: 'website',
  purpose: { en: 'Shows a Google map at checkout so the customer can pin the delivery location. Use a browser key restricted to primekw.net and the Maps JavaScript API. Without a key the checkout shows a free OpenStreetMap map instead.', ar: 'يعرض خريطة جوجل عند الدفع ليحدد العميل موقع التوصيل. استخدمي مفتاح متصفح مقيّداً بـ primekw.net وبواجهة Maps JavaScript API. بدون مفتاح تظهر خريطة OpenStreetMap المجانية.' },
  fields: [{ key: 'browser_key', label: { en: 'Browser API key (starts with AIza)', ar: 'مفتاح API للمتصفح (يبدأ بـ AIza)' }, placeholder: 'AIza…' }] });
PROVIDERS.push({ id: 'googlelogin', name: 'Google sign-in', usedBy: 'website',
  purpose: { en: 'Lets customers sign in with their Google account. Free. In Google Cloud > Google Auth Platform > Clients, create a "Web application" client with this redirect address: https://primekw.net/auth/google/callback. The button shows on the account page as soon as both values are saved.', ar: 'يتيح للعملاء الدخول بحساب Google، مجاناً. في Google Cloud > Google Auth Platform > Clients أنشئي عميلاً من نوع Web application بعنوان التحويل: https://primekw.net/auth/google/callback. يظهر الزر في صفحة الحساب فور حفظ القيمتين.' },
  fields: [
    { key: 'client_id', label: { en: 'Client ID (ends with .apps.googleusercontent.com)', ar: 'Client ID (ينتهي بـ .apps.googleusercontent.com)' }, placeholder: '…apps.googleusercontent.com' },
    { key: 'client_secret', label: { en: 'Client secret', ar: 'Client secret' }, secret: true },
  ] });
PROVIDERS.push({ id: 'applelogin', name: 'Apple sign-in', usedBy: 'website',
  purpose: { en: 'Lets customers sign in with their Apple account, on the site and in the iPhone app. In developer.apple.com > Identifiers, create a Services ID with the domain primekw.net and this return address: https://primekw.net/auth/apple/callback. It uses the key saved under "Apple push"; fill in the key fields here only if this uses a different key.', ar: 'يتيح للعملاء الدخول بحساب Apple في الموقع وتطبيق الآيفون. في developer.apple.com > Identifiers أنشئي Services ID بالنطاق primekw.net وعنوان الرجوع: https://primekw.net/auth/apple/callback. يستخدم المفتاح المحفوظ في "Apple push"، وخانات المفتاح هنا فقط إذا كان المفتاح مختلفاً.' },
  fields: [
    { key: 'services_id', label: { en: 'Services ID (identifier)', ar: 'Services ID (المعرّف)' }, placeholder: 'com.primeprintco.web' },
    { key: 'key_id', label: { en: 'Key ID (only for a different key)', ar: 'Key ID (فقط لمفتاح مختلف)' }, optional: true },
    { key: 'team_id', label: { en: 'Team ID (only for a different key)', ar: 'Team ID (فقط لمفتاح مختلف)' }, optional: true },
    { key: 'private_key', label: { en: 'The .p8 key (only for a different key)', ar: 'مفتاح ‎.p8 (فقط لمفتاح مختلف)' }, secret: true, optional: true },
  ] });
PROVIDERS.push({ id: 'apns', name: 'Apple push (iPhone app)', usedBy: 'website',
  purpose: { en: 'Push notifications to the Prime iPhone app: "we received your order" and "your order is complete". In developer.apple.com > Keys, create a key with Apple Push Notifications service (APNs), download the .p8 file once, and paste its whole text here.', ar: 'إشعارات تطبيق Prime على الآيفون: «تم استلام طلبك» و«طلبك اكتمل». من developer.apple.com ثم Keys أنشئي مفتاحاً مع خدمة Apple Push Notifications (APNs)، حمّلي ملف ‎.p8 مرة واحدة، والصقي نصه كاملاً هنا.' },
  fields: [
    { key: 'key_id', label: { en: 'Key ID (10 characters)', ar: 'Key ID (10 خانات)' }, placeholder: 'ABC123DEFG' },
    { key: 'team_id', label: { en: 'Team ID (10 characters)', ar: 'Team ID (10 خانات)' }, placeholder: 'XYZ987TEAM' },
    { key: 'private_key', label: { en: 'The .p8 key (whole text)', ar: 'مفتاح ‎.p8 (النص كاملاً)' }, secret: true },
    { key: 'environment', label: { en: 'Builds', ar: 'النسخ' }, options: ['production', 'sandbox'] },
  ] });
PROVIDERS.push({ id: 'designer', name: 'Prime Designer print service', usedBy: 'website',
  purpose: { en: 'Turns an approved online design into the print-ready file (CMYK PDF, or TIFF for UV DTF). It runs on the shop NAS; enter its Tailscale Funnel address and the same shared secret as BINDER_SECRET in its compose file.', ar: 'يحوّل التصميم المعتمد إلى ملف طباعة جاهز (PDF بألوان CMYK، أو TIFF لطباعة UV DTF). يعمل على جهاز NAS في المحل؛ أدخلي عنوان Tailscale Funnel ونفس السر المشترك BINDER_SECRET الموجود في ملف compose.' },
  fields: [
    { key: 'url', label: { en: 'Service address', ar: 'عنوان الخدمة' }, placeholder: 'https://nas-name.tail1234.ts.net' },
    { key: 'secret', label: { en: 'Shared secret (BINDER_SECRET)', ar: 'السر المشترك (BINDER_SECRET)' }, secret: true },
  ] });
PROVIDERS.push({ id: 'claude', name: 'Claude (Arabic translation)', usedBy: 'website',
  purpose: { en: 'Powers “Translate to Arabic” in the product editor. In platform.claude.com > API keys, create a key and paste it here. It is a paid account of its own, charged by use, and separate from a Claude subscription.', ar: 'يشغّل زر «ترجم للعربية» في صفحة تعديل المنتج. من platform.claude.com > API keys أنشئي مفتاحاً والصقيه هنا. حساب مدفوع مستقل حسب الاستخدام، ومنفصل عن اشتراك Claude.' },
  fields: [{ key: 'api_key', label: { en: 'API key (starts with sk-ant)', ar: 'مفتاح API (يبدأ بـ sk-ant)' }, secret: true, placeholder: 'sk-ant-…' }] });
export const providerDef = (id: string) => PROVIDERS.find(p => p.id === id);

const TTL_MS = 30_000;

export type Settings = ReturnType<typeof createSettings>;
export function createSettings(pool: Pool, sealer: Sealer) {
  const cache = new Map<string, { at: number; values: Record<string, string> }>();
  async function load(provider: string): Promise<Record<string, string>> {
    const hit = cache.get(provider);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.values;
    const rows = (await pool.query<{ key: string; value_enc: string }>('SELECT key, value_enc FROM integration_settings WHERE provider = $1', [provider])).rows;
    const values: Record<string, string> = {};
    for (const r of rows) { try { values[r.key] = sealer.open(r.value_enc); } catch { /* a value sealed with another secret is treated as not set */ } }
    cache.set(provider, { at: Date.now(), values });
    return values;
  }
  return {
    /** Server-side only. Never pass the result to a response. */
    values: load,
    async get(provider: string, key: string) { return (await load(provider))[key]; },
    /** What the admin page may see: secrets only as "set" plus the last 4 characters. */
    async view() {
      const out = [];
      for (const p of PROVIDERS) {
        const v = await load(p.id);
        out.push({
          id: p.id, name: p.name, purpose: p.purpose, usedBy: p.usedBy,
          ready: p.fields.filter(f => !f.optional && f.options == null).every(f => !!v[f.key]),
          fields: p.fields.map(f => ({
            key: f.key, label: f.label, secret: !!f.secret, options: f.options, placeholder: f.placeholder, optional: !!f.optional,
            set: !!v[f.key], value: f.secret ? undefined : v[f.key] ?? (f.options ? f.options[0] : ''), last4: f.secret && v[f.key] ? v[f.key].slice(-4) : undefined,
          })),
        });
      }
      return out;
    },
    /** `set` saves a value, `clear` removes one. Returns the names changed (never values) for the audit log. */
    async save(provider: string, staffId: number, set: Record<string, string>, clear: string[]) {
      const def = providerDef(provider); if (!def) throw new Error('Unknown integration');
      const known = new Set(def.fields.map(f => f.key));
      const changed: string[] = [];
      for (const [k, raw] of Object.entries(set)) {
        const f = def.fields.find(x => x.key === k); if (!f) throw new Error(`Unknown field ${k}`);
        const val = k === 'private_key' ? raw.replace(/\s*[\r\n]+\s*/g, '').trim() : raw.trim();   // a .p8 file is pasted with its line breaks
        if (!val) continue;
        if (val.length > 600 || /[\r\n\0]/.test(val)) throw new Error(`${f.label.en} is not valid`);
        if (k === 'private_key') { try { parseP8(val); } catch { throw new Error('This is not the text of a .p8 key. Open the file in a text editor and paste all of it, from BEGIN PRIVATE KEY to END PRIVATE KEY'); } }
        if (provider === 'testorders' && !/^[A-Za-z0-9-]{6,40}$/.test(val)) throw new Error('The test code needs 6 to 40 letters, numbers or dashes');
        if (f.options && !f.options.includes(val)) throw new Error(`${f.label.en} must be one of ${f.options.join(', ')}`);
        await pool.query(
          `INSERT INTO integration_settings (provider, key, value_enc, updated_by) VALUES ($1,$2,$3,$4)
           ON CONFLICT (provider, key) DO UPDATE SET value_enc = EXCLUDED.value_enc, updated_at = now(), updated_by = EXCLUDED.updated_by`, [provider, k, sealer.seal(val), staffId]);
        changed.push(k);
      }
      for (const k of clear) {
        if (!known.has(k)) throw new Error(`Unknown field ${k}`);
        await pool.query('DELETE FROM integration_settings WHERE provider = $1 AND key = $2', [provider, k]); changed.push(`-${k}`);
      }
      cache.delete(provider);
      if (changed.length) await pool.query(`INSERT INTO audit_log (staff_id, action, entity, entity_id, after) VALUES ($1,'integration.update','integration',$2,$3)`, [staffId, provider, JSON.stringify({ fields: changed })]);
      return changed;
    },
    /** Server-side state that is not a form field (e.g. the rotating QuickBooks refresh token). Sealed like the rest, never shown. */
    async putInternal(provider: string, key: string, value: string | null) {
      if (value == null) await pool.query('DELETE FROM integration_settings WHERE provider = $1 AND key = $2', [provider, key]);
      else await pool.query(`INSERT INTO integration_settings (provider, key, value_enc) VALUES ($1,$2,$3) ON CONFLICT (provider, key) DO UPDATE SET value_enc = EXCLUDED.value_enc, updated_at = now()`, [provider, key, sealer.seal(value)]);
      cache.delete(provider);
    },
    /** Like putInternal for several keys, but never replaces a value that is already there (first writer wins). */
    async putInternalOnce(provider: string, values: Record<string, string>) {
      for (const [k, v] of Object.entries(values)) await pool.query('INSERT INTO integration_settings (provider, key, value_enc) VALUES ($1,$2,$3) ON CONFLICT (provider, key) DO NOTHING', [provider, k, sealer.seal(v)]);
      cache.delete(provider);
    },
    forget() { cache.clear(); },
  };
}
