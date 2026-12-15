---
target: storefront prototype (redesign/app/src/store)
total_score: 28
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 2
target_identity: "file:/home/user/prime-print-woo/redesign/app/src/store"
timestamp: 2026-12-15T16-40-32Z
slug: redesign-app-src-store
closed: true
---
# Critique: storefront prototype (redesign/app/src/store)

Method: dual-agent (A: design review, B: detector + browser evidence), isolated.

## Design Health Score: 28/40 (Good, low end). No heuristics n/a.
1 Visibility of status 3 | 2 Real-world match 3 (print jargon leaks) | 3 User control 3 | 4 Consistency 3 | 5 Error prevention 3 | 6 Recognition 3 | 7 Flexibility 3 | 8 Minimalist 2 (product page overload, stacked mobile bars) | 9 Error recovery 3 | 10 Help 2

## Design specificity
Partly specific. Specific: bag dieline + price breakdown, proof-waiting badge, KWD 3 decimals, +965 rule, KNET/Deema. Interchangeable: hero, carousels, product cards, how-it-works chips, footer, tab bar. Paper-stack idea lives only in the hero deck.

## Strengths
1 Checkout error system and KNET-declined copy. 2 Bag configurator (dieline + breakdown). 3 Bilingual RTL execution.

## Priority issues
- [P1] Product page overload (about 15 choices) and two fixed bars (price + tab bar, about 150px) on mobile. Fix: hide tab bar on product/checkout, collapse option groups into summarised accordions, 4 quantity presets + Custom. Commands: distill, layout, adapt.
- [P1] Print jargon (300 dpi, 3 mm bleed, CMYK) at upload; reassurance buried in a collapsed accordion. Fix: lead with "we check it and send a proof", specs behind a link + template. Commands: clarify, onboard.
- [P2] Muted small text fails contrast (3.2-3.3:1; --ink-3 alpha .48 in tokens.css, live theme uses .6) and 13-14 touch targets under 44px per page. Commands: audit, adapt.
- [P2] Checkout validation: everything red at once, error banner scrolls away on mobile, payment unselected (preselect KNET). Commands: harden, quieter.
- [P2] Proof is only a badge; no proof ETA; no WhatsApp per order; "Order again" in order detail always links to business cards (hard-coded). Commands: clarify, delight.
Handoff (not counted): "simulate declined payment" checkbox in checkout is prototype-only; remove before any launch.

## Detector (B)
src/store: 0 findings. dist page: pulse-dot (status indicator, honours reduced motion), dark-glow (build artifact), repeating-stripes (designer mock transparency checker, false positive). Overlay: montserrat overused-font (deliberate), icon-tile-stack on how-it-works (deliberate, revisit in polish). Contrast measured 3.2-3.3:1 on helper text (real). CLS under 0.005 except AR checkout 0.033-0.038 (acceptable). Reduced motion respected. No horizontal overflow.

## Personas
Casey (thumb zone blocked, small targets, error banner lost). Jordan (jargon, no proof example). Cafe owner (no WhatsApp on bag page, no quote path). Riley not verified (refresh mid-checkout, long text, empty cart untested).

## Minor
Bag "Quantity" label collides with hint. "Images Not Included" baked into card photo. Product page reduced-motion not confirmed in source.

## Questions
Why is the proof only a badge? Open the PDP on one suggested configuration? What could only exist for a Kuwaiti print shop?
