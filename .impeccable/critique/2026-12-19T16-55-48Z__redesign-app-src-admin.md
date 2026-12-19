---
target: redesign/app/src/admin
total_score: 25
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 3
target_identity: "file:/home/user/prime-print-woo/redesign/app/src/admin"
timestamp: 2026-12-19T16-55-48Z
slug: redesign-app-src-admin
---
Method: dual-agent (A: design review · B: detector + browser)

## Design Health Score
| # | Heuristic | Score | Key issue |
|---|---|---|---|
| 1 | Visibility of status | 3 | Stepper, unseen badge, toasts good; no busy state on stage buttons; primary action scrolls away on iPhone; 2.6 s toasts |
| 2 | Match real world | 3 | Strong print vocabulary; "Window with curve (as the skill)" jargon; Arabic addresses staff only in feminine |
| 3 | User control & freedom | 1 | No undo; one-tap kanban move, bulk move and Finalize notify customers |
| 4 | Consistency | 2 | Live vs Publish; Delete vs Cancel; ConfirmModal always says "Deleting…"; raw English strings |
| 5 | Error prevention | 2 | Reasons required for cancel/mark-paid (good); Finalize/moves unconfirmed; Delete beside primary |
| 6 | Recognition over recall | 3 | Next stage named on button; board hides Ready/Delivery off-screen at 1440 |
| 7 | Flexibility & efficiency | 2 | "/" hint not wired; global search drops the query; no shortcuts or "needs me" filter |
| 8 | Aesthetic & minimalist | 3 | Calm; phone list ~4,300 px of all stages incl. delivered/cancelled; up to 8 header buttons |
| 9 | Error recovery | 3 | Load-error banner + retry; fast toasts; "Choose a driver first" English-only |
| 10 | Help & documentation | 3 | Excellent inline guidance on mark paid / complete now / proof |
| **Total** | | **25/40** | **Acceptable** |

## Design Specificity Verdict
Content is authored for Prime (POP sheet 33×70 cm, DPI warnings, crop in mm, KNET/Deema, Kuwait block/street/house, WhatsApp nudges, KWD ×3). The chrome is a generic SaaS template (10 px rounded white cards, KPI tiles with sparklines, 7-column kanban) and ignores DESIGN.md's square "print proof sheet" identity. Order cards lead with KWD total and payment brand instead of artwork state and due time.

Detector: 2 CLI findings (side-tab: admin.css:219 `.kcard.late` debatable; admin.css:263 `.quote` false positive). Browser: low-contrast warn pill #b5730c on #fbf2e3 3.5:1, stepper future steps #8f95a0 3.0:1, WhatsApp button white on #1da851 3.1:1, Deema tag 4.3:1; `.art-tag` 10.5 px; Montserrat ~99% of text; nested-cards / edge-flush on kanban are false positives. No horizontal overflow at 390 px. Most tap targets under 44 px (.ibtn 40, .btn.sm 36, segments 34, status toggles 34, table checkboxes 16–18 px bare).

## Priority Issues
1. [P1] Employees see every amount in Orders (kanban total Orders.tsx:84, table, line totals, summary, payment box) and /staff/board + /staff/orders/:id send totals to employees. Fix: gate UI on can('revenue') and strip amounts server-side for employees. → harden
2. [P1] One-tap irreversible stage changes that message customers (kanban Move to :86, bulk :100, Finalize :267). Fix: undo toast with delayed commit, confirm only Finalize/delivered, busy state. → harden
3. [P1] iPhone floor flow is a squeezed desktop: flat table of all orders incl. closed, "Drag a card" copy, primary action at top scrolls away, stepper clips, rows open only via tr onClick, pinch-zoom blocked (main.tsx:160), sub-44 px targets. Fix: "Now" queue by stage hiding closed orders, sticky bottom next-action bar + More sheet, compact stepper, allow zoom, 44 px targets. → adapt, layout
4. [P2] Print-files step (POP/UV) is 12.5 px link buttons with jargon; proof check is one amber line. Fix: Print files block with primary button, straight/curved choice with mini diagrams, large proof, checklist before In production. → clarify
5. [P2] Order header up to 8 buttons with Delete beside the primary. Fix: primary + Job ticket, rest in overflow; Delete only for test orders. → distill

## Persona Red Flags
- Alex (power user): fake global search, no stage shortcut, bulk only in table view, board needs horizontal scroll at 1440, no saved filters.
- Sam (accessibility): pinch-zoom blocked (WCAG 1.4.4), table rows not keyboard-openable, modals lack focus trap/return, brief polite toasts, contrast failures on warn pill / stepper / WhatsApp.
- Employee on iPhone: opens from push, checks PDF lower down, scrolls back up to advance; sees totals; feminine-only Arabic; closed orders in the list; can't zoom artwork; search placeholder truncated.

## Minor Observations
Raw "refunded"/"failed" status strings; job ticket uses English names, raw proof/shipping values and a fake QR; animated mini-map implies live tracking; WhatsApp prefill always English; phone shown twice in Customer card; unstyled "Select all 15" button; "Mark as In production" casing; Overview "Orders by stage" duplicates the board; demo "+12% vs last Tuesday" hardcoded.

## Questions to Consider
- What if the iPhone home were a single "next job" card with one big thumb button?
- Should an order card lead with the artwork and due time instead of the KWD total?
- Why does the back office, where the real proofs and job tickets live, not look like the store's print proof sheet?
- Does an employee need the 7-column board, or just "my stage, oldest first"?
