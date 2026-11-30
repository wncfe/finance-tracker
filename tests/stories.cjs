const assert = require("node:assert/strict");
const A = require("../web/analytics-core.js");
const S = require("../web/stories-core.js");

assert.equal(S.publicationDay(new Date("2026-11-30T03:59:59Z")), "2026-11-29");
assert.equal(S.publicationDay(new Date("2026-11-30T04:00:00Z")), "2026-11-30");
assert.equal(
  S.publicationDay(new Date("2026-11-30T04:00:00Z"), "UTC"),
  "2026-11-29",
);
assert.equal(S.build({ months: {} }, "2026-12-01").packs.length, 0);

const state = { months: {}, merchants: [{ id: "coffee", name: "Кофейня" }] };
for (let d = "2026-09-01"; d <= "2026-12-01"; d = A.shift(d, 1)) {
  const key = d.slice(0, 7),
    end = +A.range("month", d).to.slice(8);
  const m = (state.months[key] ||= {
    budget: 600000,
    weeks: [{ start: 1, end, limit: 600000 }],
    expenses: [],
  });
  m.expenses.push({
    id: d,
    date: d,
    amount: 10001,
    category: "Кофейни",
    merchantId: "coffee",
  });
}
const cutoff = "2026-12-01";
const build = () => S.build(state, cutoff).packs;
const packs = build();
assert.deepEqual(build(), packs);
assert.equal(packs.length, new Set(packs.map((p) => p.id)).size);
const month = packs.find((p) => p.id === "month-2026-11-01");
assert.equal(month.published, cutoff);
assert.ok(month.slides.length >= 7 && month.slides.length <= 12);
assert.equal(
  month.slides
    .find((s) => s.kind === "bars")
    .days.reduce((a, d) => a + d.amount, 0),
  A.summarize(state, month.period).total,
);
assert.ok(
  month.slides.find((s) => s.kind === "ranking").caption.endsWith("30"),
);
assert.ok(!S.build(state, "2026-11-30").packs.some((p) => p.id === month.id));
const daily = packs.filter((p) => p.type === "daily").reverse();
assert.ok(daily.length > 1);
daily.forEach((p, i) => {
  if (i) assert.ok(p.published >= A.shift(daily[i - 1].published, 3));
  assert.ok(p.slides.every((s) => s.period.to < p.published));
  const previous = daily
    .slice(0, i)
    .reverse()
    .find((x) => x.slides[0].kind === p.slides[0].kind);
  if (previous) assert.ok(p.published >= A.shift(previous.published, 14));
});
const weekly = packs.filter((p) => p.type === "week");
assert.ok(
  weekly.every(
    (p) =>
      A.weekday(p.published) === 0 && p.period.to === A.shift(p.published, -1),
  ),
);
const boundary = S.weekLimit(state, { from: "2026-10-26", to: "2026-11-01" });
assert.equal(boundary, 600000 - Math.floor((600000 * 25) / 31) + 20000);
state.months["2026-11"].expenses[0].amount += 502;
const revised = build().find((p) => p.id === month.id);
assert.equal(revised.slides[1].days[0].amount, 10503);
state.months["2026-11"].budget = 0;
assert.ok(
  !build()
    .find((p) => p.id === month.id)
    .slides.some((s) => s.caption.includes("от плана")),
);
const scant = {
  months: {
    "2026-11": {
      budget: 0,
      weeks: [],
      expenses: [{ id: "one", date: "2026-11-24", category: "A", amount: 5 }],
    },
  },
};
const short = S.build(scant, cutoff).packs;
assert.ok(
  short.every(
    (p) => p.type !== "daily" && !p.slides.some((s) => s.kind === "comparison"),
  ),
);
assert.match(short[0].slides[0].caption, /частично/);
assert.ok(
  S.build(
    {
      months: {
        "2000-01": {
          budget: 0,
          weeks: [],
          expenses: [
            { id: "old", date: "2000-01-01", category: "A", amount: 1 },
          ],
        },
      },
    },
    "2000-02-01",
  ).packs.length,
);
console.log(
  "Financial Stories: schedule, coverage, totals, budgets, revisions and cooldowns passed",
);
