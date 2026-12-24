/**
 * Whether a product takes a design from the customer at all. Same rule as the product page: downloads, ready-made designs, simple products
 * that do not ask for a file, and products with every "Customer design" switch off never do. SQL over a products row `p` (LEFT JOIN: a
 * deleted product counts as needing one, so a file that really is missing is never hidden).
 */
export const TAKES_FILE = `coalesce(NOT (p.kind::text = 'digital' OR p.ready_made OR (p.kind::text = 'simple' AND NOT p.allow_artwork) OR NOT (p.upload_enabled OR p.designer_enabled OR p.later_enabled)), true)`;
/** Products that offer the shop's own designs next to "upload my design" (door stands): a line that chose a ready design needs no file. Needs `order_items i`. */
const READY_DESIGN = `coalesce(p.pricing_config ? 'stand' AND i.config->'options'->>(p.pricing_config->'stand'->>'option') <> (p.pricing_config->'stand'->>'upload'), false)`;
export const LINE_TAKES_FILE = `(${TAKES_FILE} AND NOT ${READY_DESIGN})`;
/** How the design of an order item `i` arrives: uploaded, designer, later (still expected), or none (nothing to send). Needs `LEFT JOIN products p ON p.id = i.product_id`. */
export const ARTWORK_STATE = `CASE WHEN i.artwork_kind::text = 'later' AND NOT ${LINE_TAKES_FILE} THEN 'none' ELSE i.artwork_kind::text END`;
