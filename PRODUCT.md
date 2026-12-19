# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Three groups, two surfaces:

- **Print buyers** on the storefront (primekw.net): businesses, cafes, shops, schools and individuals who need custom printed items (stickers, UV DTF transfers, POP figure boxes, paper bags, boxes, notebooks, calendars, stamps, signage). On each product they choose how the artwork arrives: upload their own file (PDF, AI or image), design it online in Prime Designer, or send it later by WhatsApp or email. Jobs without a fixed price show "Price on request".
- **Gift and occasion shoppers** in Kuwait (Ramadan, Eid, Gergea'an, graduation, teachers' day, parties) browsing ready or lightly customised products.
- **Staff** in the back office, both first-class:
  - **Employees** on iPhone, using the back office as a Home Screen web app between jobs on the print floor: see new paid orders, check uploaded files, make and download print files, print invoices and job tickets, move orders through stages up to complete, assign drivers. They see each order's amounts (they print the invoice) but not revenue, reports or settings.
  - **The owner** (Reem), on desktop and phone: everything employees do, plus revenue, products and prices, customers, offers, reports, integrations and settings.

Customers use the store on phone and desktop, and inside the iOS app "PrimePrintingApp", which wraps primekw.net in a WebView.

## Product Purpose

Prime Printing Co. is a creative printing boutique in Kuwait. The store sells printed products online, takes payment, collects the customer's artwork with the order (uploaded or designed online), and hands staff production-ready files. Success: a customer reaches a correct, paid order (right product and size, artwork uploaded, designed or flagged to send later, delivery address) without a phone call, and staff can start printing from what arrives.

## Positioning

Things together that a neighbouring Kuwait print shop could not truthfully claim:

- Two ways to bring artwork, both ending in print-ready files: design it online in Prime Designer (saved with the order as a print-ready file), or upload any design and the shop gets production files automatically: a customer's POP box layout becomes a CMYK print PDF, an EPS die-cut file and a proof; UV DTF artwork becomes a print-ready file. Staff do not rebuild files by hand.
- Everything printable in one place ("If it can be printed, we already print it").
- Local speed and delivery: shipped within 48 hours of approval, anywhere in Kuwait, by Prime's own drivers or pickup.
- Live calculated prices with quantity tiers, and "Price on request" for jobs without a fixed price.

## Operating Context

- Standalone store and back office (no WordPress or WooCommerce since 2026-12-17): React + Vite front end, Node (Hono) API, Supabase Postgres and Storage, hosted on Vercel. The old WordPress.com site expires 2027-02-01.
- Order flow: customer picks a product and chooses Upload my file, Design it online (Prime Designer, after adding to cart) or Send it later; uploads start at once with a progress bar, and very large files fall back to "send later" by email or WhatsApp. Then the customer pays, and staff receive an email with a bilingual invoice, a push alert on their phones, and the files in the back office.
- Order stages in the store: Received → In production → Completed (or cancelled), with Proof sent and Approved before production when an order needs a proof. Paid orders are sent to Prime Flow, which runs production, tells the customer when to pick up and assigns the delivery driver; the order moves to In production by itself once Prime Flow has it. Prime Flow does not report back, so staff mark an order Completed by hand, and the store then emails the customer "Your order is complete" with a feedback request.
- Customer files are kept until 2 weeks after the order is delivered or cancelled, then deleted.
- Payments: UPayments (cards, KNET, Apple Pay) and Deema (buy now pay later, minimum 50 KWD). Test orders with an owner-set code skip the gateway.
- Connected services: Resend (email), Meta Pixel and Conversions API, Prime Flow (internal production sync), QuickBooks (planned, not connected).

## Capabilities and Constraints

- Languages: English and Arabic (Modern Standard Arabic), with true RTL layout. Both are first-class, in the store, the back office, emails and invoices.
- Currency: KWD to three decimals; phone +965; Kuwait governorates and areas.
- Domain: primekw.net. Email runs on Google Workspace; mail DNS records must not be touched.
- Roles: owner (full access) and employee (orders, print files, invoices; no revenue, reports, products or settings; order alerts on their phones leave out the amount). The back office must stay usable one-handed on an iPhone.
- Security: prices only reach the browser; cost rates and secrets stay on the server; secrets are entered by the owner, never in code.
- Products without a price are kept private until priced; nothing shows 0.000 KWD.
- Undecided: paper-bag pricing formula; whether QuickBooks is connected.

## Brand Commitments

- Name: Prime Printing Co. (PRIME wordmark; navy and sky-blue identity with the small square mark). The back office uses the PRIME mark with an ADMIN tag.
- Bilingual copy in natural Modern Standard Arabic, not stiff or over-formal.
- Hero line in use: "If it can be printed, we already print it."

## Evidence on Hand

- Real product catalogue with photos on the live store; category photos licensed from Shutterstock (originals in `originals/category-images/`).
- Live flows: product pricing with tiers, artwork upload, Prime Designer (online design, enabled per product), checkout and payment, order tracking, the back office with automatic POP and UV print files.
- Not available and must not be fabricated: customer testimonials, order counts, press coverage, turnaround guarantees beyond "within 48 hours of approval", final bag pricing.

## Product Principles

1. A customer should reach a correct, paid order without needing help; ambiguity is resolved in the interface, not by phone.
2. Arabic and English are equal: every surface works in both directions.
3. Print correctness over decoration: sizes, units, files and prices shown must match what production receives.
4. Staff start printing from what arrives: every order carries its files, or says clearly where they are.
5. Show real work: the catalogue's own photography carries the brand.

## Accessibility & Inclusion

- Bilingual RTL support is required.
- Motion must respect `prefers-reduced-motion`; hover-only affordances need touch equivalents.
- Phone-first: most customer visits and much staff work happen on phones, including inside the iOS app and the Home Screen back office.
