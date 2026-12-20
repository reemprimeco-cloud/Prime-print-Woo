# Prime Designer in the new store (port from WordPress)

Source: the live designer, plugin **Prime Designer 0.5.9** (`wp-content/plugins/prime-binder-designer` on branch
`main-0t9dg8`, the version running on WordPress.com), with its editor `binder-editor/`, geometry library
`binder-shared/` and print service `binder-render-service/`. These three folders are copied here unchanged.
Nothing is rebuilt from scratch: only the WordPress glue (PHP REST routes, uploads, files, cart and order hooks)
is rewritten for the new store's backend.

## What stays as it is

- **Editor** (`binder-editor`, React + Fabric.js): built with `--mode editor` (relative URLs) and served by the
  store at `/designer/`. It opens in a frame from the product page and talks to it with postMessage
  (`draft {designId}`, `design-ready {designId, proofUrl}`, `close`), exactly as in WordPress.
- **Print service** (`binder-render-service`, Node + Chromium + Ghostscript): keeps running on the shop's Synology
  NAS behind Tailscale Funnel. The store calls it with the shared secret (`X-Binder-Secret`); it calls back signed
  with `X-Binder-Signature: sha256=HMAC(secret, body)`. Its `ALLOWED_IMAGE_HOSTS` / `ALLOWED_CALLBACK_HOSTS` must
  include `primekw.net` (they do) and the host the uploaded images are served from.
- **Geometry and validation** (`binder-shared`, pure TypeScript): the backend imports it directly to build
  template specs (sticker / UV DTF / bag sizes, binder covers) instead of the PHP copy.

## Backend routes to write (`/designer-api`, replaces `/wp-json/binder/v1`)

| Route | Old behaviour to keep |
|---|---|
| `GET /template/:template` | spec (parametric from w/h/shape or bag w/h/d, binders by binding), plus a signed overlay URL; 400 on a bad size |
| `GET /template/:template/overlay` | the overlay PNG, only with a valid signature (exp + sig), cached 1 h |
| `POST /upload` | an image for the design (multipart `file`), rate limited 60/h per session, stored, returns its URL + pixel size |
| `POST /design` | create or update a draft: template/mode must match, at most 60 elements, JSON at most 900 KB, parametric size valid, binders carry `binding`; only `draft`/`failed` can be edited (409 otherwise) |
| `GET /design/:id` | the design with its JSON, owner only (session token `X-Binder-Session`, 16-64 chars) |
| `POST /design/:id/preview` | asks the print service for a PNG preview; stores it; 503 when the service is not set up |
| `POST /design/:id/finalize` | status `rendering`, starts the render with a callback URL; 202 job; 422 → `failed` with the errors; service down → back to `draft` |
| `GET /design/:id/status` | when still rendering after 45 s, asks the service for the job and finishes it |
| `POST /render-callback` | signed by the service; on `ready` downloads the proof (RGB) and print (CMYK) PDFs and keeps them; on failure stores the errors |

Ownership: a design belongs to the browser's session token; shop staff can open any design.

## Store side

- Product page: "Design it online" opens the editor first. **Add to cart stays locked until the design is approved
  and its print file is ready** (`design-ready`), then the line carries `designId` (artwork `designer`).
- Order: the design's print PDF is attached to the order line as its print file, so staff download it like any file.
- Integrations: "Prime Designer print service" with the service URL and the shared secret, and a Test button
  (the old plugin's "Test connection": Ghostscript, ICC profile and print page all "yes").
