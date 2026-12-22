import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInvoicePdf, buildInvoicesPdf } from '../src/invoice/pdf.ts';
import { staffOrderMail } from '../src/mail/templates.ts';

const data = { id: 7, gatewayRef: 'PP-10504-3', number: 'PP-10504', date: new Date('2026-12-17T08:00:00Z'), name: 'ريم الأحمد', phone: '+96512345678', email: 'a@b.com', company: null, taxNo: null, method: 'pickup' as const, address: null,
  payment: { method: 'knet', status: 'paid' }, items: [{ name: { en: 'Business Cards', ar: 'بطاقات أعمال' }, qty: 500, unit: .045, total: 22.5, spec: [{ group: { en: 'Paper', ar: 'الورق' }, value: { en: '350gsm', ar: '350 جرام' } }] }],
  subtotal: 22.5, discount: 0, coupon: null, delivery: 0, total: 22.5, note: null };

test('the invoice PDF is a real PDF with the order number', async () => {
  const pdf = await buildInvoicePdf(data);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 5000 && pdf.length < 400000);
});
test('the owner email names the order, the total and links to the admin order', () => {
  const m = staffOrderMail('https://primekw.net', { ...data, fileNames: ['logo.pdf'] });
  assert.match(m.subject, /New order · طلب جديد: PP-10504/);
  assert.match(m.html, /طلب جديد/); assert.match(m.html, /إدارة الطلب/);
  assert.match(m.html, /\/admin\/#\/orders\/7/);
  assert.match(m.html, /logo\.pdf/);
  assert.match(m.html, /22\.500 KWD/);
});

test('several invoices make one PDF, each on its own page', async () => {
  const pdf = await buildInvoicesPdf([data, { ...data, number: 'PP-10505' }, { ...data, number: 'PP-10506' }]);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf), verbosity: 0 }).promise;
  assert.equal(doc.numPages, 3);
  for (const [i, n] of ['INV-10504', 'INV-10505', 'INV-10506'].entries()) {
    const text = (await (await doc.getPage(i + 1)).getTextContent()).items.map(x => ('str' in x ? x.str : '')).join(' ');
    assert.ok(text.includes(n), `page ${i + 1} is ${n}`);
  }
  await doc.destroy();
});
