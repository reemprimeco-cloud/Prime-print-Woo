# Advertising with Meta (Facebook and Instagram)

## What is built
| Piece | Where | Notes |
|---|---|---|
| Meta pixel in the storefront | `app/src/shared/track.ts` | Connected site only. Loads **only after the visitor accepts** the cookie banner. Events: PageView, ViewContent, AddToCart, InitiateCheckout, Purchase, Contact (WhatsApp click). |
| Server events (Conversions API) | `src/marketing/meta.ts` | A Purchase is sent from the server when an order is paid. Same `event_id` (`purchase-PP-xxxxx`) as the browser, so Meta counts it once. Email and phone are SHA-256 hashed first. Only for visitors who accepted tracking. |
| Product catalogue feed | `GET /marketing/meta-feed.xml` (`?lang=ar` for Arabic) | For Catalog ads and Advantage+ catalog ads. Products without a photo are left out. |
| Public config | `GET /config/public` | Returns only the pixel id. |
| Campaign attribution | `orders.tracking` | UTM tags, fbclid/fbc/fbp, IP and user agent (the last two only for Meta matching). Stored only with consent. |

## Settings (environment variables, never in the repo)
- `META_PIXEL_ID`: the dataset/pixel id (public).
- `META_CAPI_TOKEN`: Conversions API access token (**secret**). Generate in Events Manager → Dataset → Settings → Conversions API.
- `META_TEST_EVENT_CODE`: optional, while testing in Events Manager → Test events. Remove before launch.
- `SITE_URL`: the public address of the store, used in the feed links, for example `https://primekw.net`.

## Steps in Meta Business Manager
1. Create or pick the dataset (pixel) and copy its id.
2. Verify the domain `primekw.net` (Business settings → Brand safety → Domains). Needed for iOS conversion tracking.
3. Create a Commerce Manager catalogue → Data sources → Data feed → scheduled feed from URL: `<SITE_URL>/marketing/meta-feed.xml`, hourly. Currency is KWD.
4. Set the standard events priority (Aggregated Event Measurement): Purchase first.
5. Tag campaign links with UTMs, for example `?utm_source=meta&utm_medium=paid&utm_campaign=<name>`.

## Behaviour to know
- Kuwait has no cookie law as strict as the EU, but the banner keeps this clean and respects the visitor's choice. Declining stops all Meta tracking, in the browser and from the server.
- The prices in the feed are the "from" price (smallest quantity), as on the storefront.
- On the test site payments are fake, so a "Purchase" appears after the test payment button; do not use the test site's pixel for real campaigns.
- Add the tracking wording to the privacy policy before launch (what is collected, Meta as processor, how to decline).
- Later: gateway webhooks (UPayments/Deema) should call `notifyPurchase` after they mark an order paid.
