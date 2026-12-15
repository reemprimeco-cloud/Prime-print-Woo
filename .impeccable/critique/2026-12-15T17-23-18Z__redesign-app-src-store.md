---
target: storefront prototype (redesign/app/src/store)
total_score: 27
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 1
target_identity: "file:/home/user/prime-print-woo/redesign/app/src/store"
timestamp: 2026-12-15T17-23-18Z
slug: redesign-app-src-store
---
# Critique 2: storefront prototype (redesign/app/src/store)

Method: dual-agent (A: design review, B: detector + browser evidence), isolated.

## Design Health Score: 27/40 (Good, low end). No heuristics n/a. First run was 28/40 (different reviewer calibration, +-2-3 noise). Both earlier P1s (product page overload, upload jargon) are gone; new categories surfaced.
1 Status 3 | 2 Real-world 3 | 3 Control 3 | 4 Consistency 3 | 5 Error prevention 2 (Add to cart enabled with Upload preselected, no file) | 6 Recognition 3 | 7 Flexibility 2 (no quote/WhatsApp path for B2B) | 8 Minimalist 3 | 9 Error recovery 3 | 10 Help 2
Reviewer A did not open every page; two of its claims (Size row open by default, two stacked bars on product page) were contradicted by measurements and dropped.

## Specificity
Logic is print-specific (3-way artwork chooser, bleed/dieline, Kuwait phone and address rules, optional proof, KNET/Deema). Visual layer is a generic rounded-card shop; paper-stack deck is the only print-flavoured gesture; supplier mockup photos ("Images Not Included" baked in).

## Strengths
Checkout error system and declined-KNET copy; price transparency (price bar, per-piece, Deema split); order timeline adapts to optional proof; Arabic mirrored.

## Priority issues
- [P1] No help / quote path at decision points: WhatsApp only on home CTA and a checkout checkbox. Add prefilled WhatsApp link (product, spec, qty) on price card/bar, cart, checkout; request-a-quote for large runs (PRODUCT.md pillar). Commands: onboard, layout.
- [P2] A11y: radiogroups (quantity, paper, design-ready) have no arrow-key support, every radio is a tab stop; contrast 3.25-3.3:1 on seg-h hints, bag placeholder note, checkout hints, tab-bar cart badge; touch targets under 44: logo, breadcrumbs, All products/See all, footer links, bag steppers on desktop. Focus rings fine. Commands: audit, adapt.
- [P2] Upload step: Add to cart enabled with Upload preselected and no file -> avoidable error; three-way choice and gsm/bleed/dieline unexplained. Command: clarify.
- [P2] Home mobile first screen: paper-stack picture below the fold, cut by tab bar. Command: layout.
- [P2] Generic imagery; needs real finished-job photos and print-native details. Command: bolder.
Launch handoff (not counted): simulate-declined-payment checkbox; order-received falls back to sample order on direct visit; cart/sign-in in memory only; sample reviews; placeholder bag prices; provisional dieline.

## Detector (B)
src: 0. dist: pulsing-dot (current-step status, reduced-motion safe), dark-glow (1px inset ring, false positive), repeating-stripes (designer transparency checker, false positive). Overlay reports 2 anti-patterns unnamed. No horizontal overflow; reduced motion 0 animations; CLS under 0.001 except AR checkout desktop 0.0315; focus ring visible on 25/25 tab stops; home tab bar 71-75px vs body padding 66px.

## Personas
Casey: deck below fold, glyph-only language toggle. Jordan: unexplained three-way file choice, no example of a finished order. Cafe owner: no WhatsApp near the price, no quote path, company invoice deep in checkout. Riley: direct visit to confirmation shows sample data; refresh mid-checkout not actually tested.

## Questions
What would still say Kuwaiti print shop without rounded cards and tab bar? Start from a real proof of a finished job? For 500 bags, instant price or WhatsApp quote then KNET link?
