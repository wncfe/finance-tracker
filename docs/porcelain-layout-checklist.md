# Mobile Porcelain layout checklist

Baseline: `main` at `814034d26eb4819e6188548bde6d1a9f9e027393` (palette PR #8). This checklist supplements [porcelain.md](porcelain.md); behavior and data come from the running application, not the design reference.

## DOM contracts

| Area | Contract to preserve |
| --- | --- |
| Month header and quick add | `#dashboard > .top`, `#prev`, `#month`, `#next`, `#quickopen`; keep labels, month picker, handlers, and DOM focus order. |
| Bottom navigation | `#mobileTabs`; `#tab-overview`, `#tab-history`, `#tab-analytics`; the existing `data-tab`, role, `aria-selected`, `aria-controls`, and panel mapping. Keep this order. |
| Overview | `#panel-overview`; `#storyShelf` / `#storyAll` / `#storyFeed`; `.budget-card.month-budget` and `.budget-card.week-budget`; `.overview-details`, `#weeks`, `#openOverviewWeek`, `#dailyBudget`, and the week calendar. Retain forecasts, available-per-day, weeks, empty states, and week detail. |
| Quick add, history, analytics, stories | Keep existing dialogs, IDs, data attributes, actions, filters, summaries, SVG donut, colored operations, category/merchant edits, story source controls, return actions, and focus restoration. |

## Acceptance

- At 320 and 390 CSS px, capture a full viewport with the month control, standard quick-add button, and fixed bottom tabs visible while dialogs are closed. The two budget summaries read as one group, with no horizontal overflow or tab overlap. At the bottom of each viewport, the final Overview week button stays above the tabs and opens its week when clicked.
- The active navigation tab is visibly selected; labels and tab order stay unchanged; the bottom bar respects safe-area insets.
- Desktop layout and the internal History and Analytics layouts remain unchanged.
- On the same synthetic browser fixture and fixed date, compare main and branch at 320, 390, and desktop. Recheck month → open/closed week; quick add from a different displayed month and its stored date; History colors/donut/filter/edit/return; Analytics periods/category/calendar/detail/return; Stories source/detail/return.
- Run the exact-head `fast`, `worker`, and `browser` CI jobs. Keep before/after viewport screenshots in the `porcelain-overview-before-after` artifact. Playwright emulation is not a physical-phone keyboard check.
- Product code changes are CSS-only; do not change business logic, APIs, D1, formulas, migrations, or real data.
