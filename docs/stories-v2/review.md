# Financial Stories v2 review guide

## Acceptance coverage

| Scenario | Verification |
|---|---|
| A01 | `tests/stories.cjs`: category contribution, 4 → 10 records, unchanged average, matching cover and source totals. |
| A02 | `tests/stories.cjs`: average-check effect, reversed periods, fractional kopecks, exact decomposition. |
| A03 | `tests/stories.cjs`: largest-purchase threshold, residual change, exact operation IDs, equal maxima rejection. |
| A04 | `tests/stories.cjs`: offsetting category contributions above 100%, zero-net structure, newly appearing category. |
| A05 | `tests/stories.cjs`: sparse and incomplete coverage, empty previous month, leap February, December, cross-month week, and source totals. |
| A06 | `tests/stories.cjs`: weekday medians over eight completed weeks, recorded-day wording and insufficient sample rejection. |
| A07 | `tests/stories.cjs`: 28 consecutive recorded days, missing-day rejection, negative median forecast, zero budget and post-cutoff operation. |
| A08 | `tests/stories.cjs`: shuffled input determinism, unique release IDs, same-day Month → Week → Daily order and duplicate-claim cooldown. |
| A09 | `tests/stories.cjs`: earlier A publication, unchanged A suppression, B publication, two-purchase change reactivation and same-cutoff rebuild determinism. |
| A10 | `tests/stories.cjs` and `tests/stories-browser.cjs`: corrected data changes facts, stable slide key resumes, legacy numeric position is bounded, completion state is login-scoped. |
| A11 | `tests/stories-browser.cjs`: desktop and 360 px layouts, both comparison sources and totals, Escape, focus return, archive entry, keyboard, swipe and reduced-motion mode. |
| A12 | `tests/stories.cjs`: 09:00 publication cutover, Monday/first-of-month publication dates, no duplicate release and no empty Daily pack. |

The viewport check uses Playwright at 360 px and desktop width; it does not replace a check on a physical phone.

## Reproduce the synthetic comparison

Run `npm run simulate:stories -- --write docs/stories-v2/simulation.md`. The fixed three-month data set and legacy baseline commit are defined in `tests/stories-simulation.cjs`. The report lists each sample's selected evidence, the closest suppressed candidate, full-build timing and release counts.

The browser suite writes two synthetic screenshots to `artifacts/stories-v2/`: `mobile-shelf.png` and `comparison-explanation.png`. The GitHub Actions browser job uploads them as the `financial-stories-v2-review-screenshots` artifact for 30 days.

## Open the sample locally

Run `npm run test:stories-browser`. The browser test seeds a fixed October–November 2026 state through the existing API route, opens the November Month Wrapped card, and verifies the category-change cover, comparison slide and separate current/previous month operation filters.
