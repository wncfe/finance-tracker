const assert = require("node:assert/strict");
const A = require("../web/analytics-core.js");
const S = require("../web/stories-core.js");

let nextId = 0;
function state() {
  return { months: {}, merchants: [] };
}
function month(state, key, budget = 0) {
  return (state.months[key] ||= {
    budget,
    weeks: [],
    expenses: [],
  });
}
function add(state, date, amount, category, options = {}) {
  const key = date.slice(0, 7),
    id = options.id || "expense-" + ++nextId,
    item = {
      id,
      date,
      amount,
      category,
      note: options.note || category,
      ...(options.merchantId ? { merchantId: options.merchantId } : {}),
    };
  month(state, key, options.budget || 0).expenses.push(item);
  return item;
}
function coverEarlierMonths(target) {
  add(target, "2026-09-01", 1, "Техническое покрытие");
  add(target, "2026-10-01", 1, "Техническое покрытие");
}
function addSpread(target, period, total, category, options = {}) {
  const length = A.length(period),
    base = Math.floor(total / length),
    remainder = total - base * length;
  for (let i = 0; i < length; i++)
    add(
      target,
      A.shift(period.from, i),
      base + (i < remainder ? 1 : 0),
      category,
      options,
    );
}
const previousWeek = { from: "2026-10-26", to: "2026-11-01" };
const currentWeek = { from: "2026-11-02", to: "2026-11-08" };
function compare(
  target,
  current = currentWeek,
  previous = previousWeek,
  mode = "week",
  cutoff = "2026-11-09",
) {
  return S.comparePeriods(
    target,
    A.index(target),
    current,
    previous,
    mode,
    cutoff,
  );
}
function compact(value) {
  return String(value).replace(/[\s\u00a0\u202f]/g, "");
}
function cafeGrowthFixture() {
  const result = state();
  coverEarlierMonths(result);
  addSpread(result, previousWeek, 580000, "Продукты");
  [0, 1, 3, 5].forEach((offset, i) =>
    add(result, A.shift(previousWeek.from, offset), 30000, "Кафе", {
      id: "cafe-before-" + i,
    }),
  );
  add(result, A.shift(previousWeek.from, 6), 100000, "Покупки", {
    id: "same-largest-before",
  });
  addSpread(result, currentWeek, 600000, "Продукты");
  [0, 1, 2, 3, 4, 5, 6, 0, 1, 2].forEach((offset, i) =>
    add(result, A.shift(currentWeek.from, offset), 30000, "Кафе", {
      id: "cafe-current-" + i,
    }),
  );
  add(result, A.shift(currentWeek.from, 6), 100000, "Покупки", {
    id: "same-largest-current",
  });
  return result;
}

assert.equal(S.publicationDay(new Date("2026-11-02T03:59:59Z")), "2026-11-01");
assert.equal(S.publicationDay(new Date("2026-11-02T04:00:00Z")), "2026-11-02");
assert.equal(S.publicationDay(new Date("2026-12-01T03:59:59Z")), "2026-11-30");
assert.equal(S.publicationDay(new Date("2026-12-01T04:00:00Z")), "2026-12-01");
assert.equal(S.build({ months: {} }, "2026-12-01").packs.length, 0);

// A01 — the category contribution and its frequency explanation.
const a01 = cafeGrowthFixture(),
  a01Result = compare(a01),
  a01Category = a01Result.insights.find(
    (item) => item.kind === "category-change",
  );
assert.equal(a01Result.quality, "eligible");
assert.equal(a01Result.deltaTotal, 200000);
assert.equal(a01Category.category, "Кафе");
assert.equal(a01Category.metrics.categoryDelta, 180000);
assert.equal(a01Category.metrics.contributionShare, 0.9);
assert.equal(a01Category.frequency.n0, 4);
assert.equal(a01Category.frequency.n1, 10);
assert.equal(a01Category.frequency.countEffect, 180000);
assert.equal(a01Category.frequency.averageEffect, 0);
const a01Pack = S.build(a01, "2026-11-09").packs.find(
  (pack) => pack.id === "week-2026-11-02",
);
assert.ok(a01Pack);
assert.equal(a01Pack.preview, a01Pack.slides[0].value);
const a01Primary = a01Pack.slides.find((item) => item.fingerprint);
assert.ok(a01Primary.title.includes("Кафе"));
assert.equal(a01Primary.title, a01Pack.preview);
assert.equal(a01Primary.sources.length, 2);
const currentCafeSource = a01Primary.sources.find(
    (item) => item.label === "Эта неделя",
  ),
  previousCafeSource = a01Primary.sources.find(
    (item) => item.label === "Прошлая неделя",
  );
assert.equal(
  A.operations(A.index(a01), currentCafeSource.period, "Кафе").length,
  10,
);
assert.equal(
  A.summarize(A.index(a01), currentCafeSource.period, "Кафе").total,
  300000,
);
assert.equal(
  A.operations(A.index(a01), previousCafeSource.period, "Кафе").length,
  4,
);
assert.equal(
  A.summarize(A.index(a01), previousCafeSource.period, "Кафе").total,
  120000,
);
const frequencySlide = a01Pack.slides.find((item) =>
  item.key.startsWith("category-frequency"),
);
assert.ok(frequencySlide);
assert.match(
  frequencySlide.explanation || frequencySlide.method,
  /средний чек|число записей/i,
);
assert.equal(a01Pack.slides.length <= 6, true);

// A02 — the exact count/average decomposition, reverse direction, and fractional means.
function frequencyFixture(before, after) {
  const result = state();
  coverEarlierMonths(result);
  addSpread(result, previousWeek, 400000, "Продукты");
  before.forEach((amount, i) =>
    add(result, A.shift(previousWeek.from, i), amount, "Кафе"),
  );
  addSpread(result, currentWeek, 400000, "Продукты");
  after.forEach((amount, i) =>
    add(result, A.shift(currentWeek.from, i), amount, "Кафе"),
  );
  return result;
}
const a02 = frequencyFixture(
    [30000, 30000, 30000, 30000],
    [45000, 45000, 45000, 45000],
  ),
  a02Insight = compare(a02).insights.find(
    (item) => item.kind === "category-change",
  );
assert.equal(a02Insight.metrics.categoryDelta, 60000);
assert.equal(a02Insight.frequency.countEffect, 0);
assert.equal(a02Insight.frequency.averageEffect, 60000);
const a02ReverseFixture = frequencyFixture(
    [45000, 45000, 45000, 45000],
    [30000, 30000, 30000, 30000],
  ),
  a02Reverse = compare(a02ReverseFixture).insights.find(
    (item) => item.kind === "category-change",
  );
assert.equal(a02Reverse.metrics.categoryDelta, -60000);
assert.equal(a02Reverse.frequency.averageEffect, -60000);
const fractional = frequencyFixture(
  [40000, 40000, 40001],
  [40001, 40001, 40002, 40002, 40002],
);
const fractionalInsight = compare(fractional).insights.find(
  (item) => item.kind === "category-change",
);
assert.equal(fractionalInsight.metrics.categoryDelta, 80007);
assert.equal(fractionalInsight.frequency.countEffect, 80001);
assert.equal(fractionalInsight.frequency.averageEffect, 6);
assert.equal(
  fractionalInsight.frequency.countEffect +
    fractionalInsight.frequency.averageEffect,
  fractionalInsight.metrics.categoryDelta,
);
const reversedFractionalFixture = frequencyFixture(
    [40001, 40001, 40002, 40002, 40002],
    [40000, 40000, 40001],
  ),
  reversedFractional = compare(reversedFractionalFixture).insights.find(
    (item) => item.kind === "category-change",
  );
assert.equal(reversedFractional.frequency.countEffect, -80003);
assert.equal(reversedFractional.frequency.averageEffect, -4);
assert.equal(
  reversedFractional.frequency.countEffect +
    reversedFractional.frequency.averageEffect,
  reversedFractional.metrics.categoryDelta,
);
const justBelowSeventy = frequencyFixture(
    [34999, 35000, 35000],
    [38749, 38750, 38750, 38750],
  ),
  exactSeventy = frequencyFixture(
    [35000, 35000, 35000],
    [38750, 38750, 38750, 38750],
  ),
  justAboveSeventy = frequencyFixture(
    [35001, 35001, 35001],
    [38750, 38751, 38751, 38751],
  );
assert.equal(
  compare(justBelowSeventy).insights.find(
    (item) => item.kind === "category-change",
  ).frequency.dominant,
  "mixed",
);
assert.equal(
  compare(exactSeventy).insights.find(
    (item) => item.kind === "category-change",
  ).frequency.dominant,
  "frequency",
);
assert.equal(
  compare(justAboveSeventy).insights.find(
    (item) => item.kind === "category-change",
  ).frequency.dominant,
  "frequency",
);

// A03 — largest purchases qualify only when their removal changes the story.
function largestFixture(equalMaxima = false) {
  const result = state();
  coverEarlierMonths(result);
  const oldMax = equalMaxima ? 280000 : 100000;
  add(result, previousWeek.from, oldMax, "Крупная покупка", {
    id: "largest-before",
  });
  addSpread(result, previousWeek, 300000 - oldMax, "Крупная покупка");
  for (let i = 0; i < 5; i++)
    addSpread(result, previousWeek, 100000, "Категория " + i);
  add(result, currentWeek.from, 280000, "Крупная покупка", {
    id: "largest-current",
  });
  addSpread(result, currentWeek, 20000, "Крупная покупка");
  for (let i = 0; i < 5; i++)
    addSpread(result, currentWeek, 140000, "Категория " + i);
  return result;
}
const a03 = largestFixture(),
  a03Insights = compare(a03).insights,
  a03Largest = a03Insights.find((item) => item.kind === "largest-purchase");
assert.ok(a03Largest);
assert.equal(a03Largest.metrics.deltaTotal, 200000);
assert.equal(a03Largest.metrics.deltaMax, 180000);
assert.equal(a03Largest.metrics.deltaRest, 20000);
const a03Pack = S.build(a03, "2026-11-09").packs.find(
  (pack) => pack.id === "week-2026-11-02",
);
const a03Slide = a03Pack.slides.find((item) => item.fingerprint);
assert.match(compact(a03Pack.preview), /2000/);
assert.match(compact(a03Slide.caption), /8000.*10000.*2000.*1800.*200/);
assert.match(compact(a03Slide.value), /2000/);
assert.equal(a03Slide.sources.length, 4);
assert.deepEqual(
  a03Slide.sources
    .filter((item) => item.expenseId)
    .map((item) => item.expenseId)
    .sort(),
  [
  "largest-before",
  "largest-current",
  ],
);
const equalMaxima = largestFixture(true),
  equalInsights = compare(equalMaxima).insights;
assert.equal(
  equalInsights.some((item) => item.kind === "largest-purchase"),
  false,
);
const oppositeLargest = state();
coverEarlierMonths(oppositeLargest);
add(oppositeLargest, previousWeek.from, 100000, "Дом", {
  id: "opposite-largest-before",
});
add(oppositeLargest, A.shift(previousWeek.from, 1), 40000, "Дом");
addSpread(oppositeLargest, previousWeek, 660000, "Продукты");
add(oppositeLargest, currentWeek.from, 310000, "Дом", {
  id: "opposite-largest-current",
});
addSpread(oppositeLargest, currentWeek, 690000, "Продукты");
const oppositeLargestPack = S.build(oppositeLargest, "2026-11-09").packs.find(
    (pack) => pack.id === "week-2026-11-02",
  ),
  oppositeLargestSlide = oppositeLargestPack?.slides.find(
    (item) => item.fingerprint,
  );
assert.ok(oppositeLargestPack);
assert.equal(oppositeLargestSlide.kind, "comparison");
assert.match(compact(oppositeLargestPack.preview), /2000/);
assert.match(
  compact(oppositeLargestSlide.caption),
  /8000.*10000.*2000.*2100.*100/,
);
assert.match(compact(oppositeLargestSlide.value), /2000/);

// A04 — opposing category contributions, zero net change, and a new category.
function categoryFixture(previous, current) {
  const result = state();
  coverEarlierMonths(result);
  for (const [category, total] of Object.entries(previous))
    addSpread(result, previousWeek, total, category);
  for (const [category, total] of Object.entries(current))
    addSpread(result, currentWeek, total, category);
  return result;
}
const a04 = categoryFixture(
  { Кафе: 100000, Продукты: 200000 },
  { Кафе: 250000, Продукты: 100000 },
);
const a04Cafe = compare(a04).insights.find(
  (item) => item.kind === "category-change" && item.category === "Кафе",
);
assert.equal(a04Cafe.metrics.categoryDelta, 150000);
assert.equal(a04Cafe.metrics.deltaTotal, 50000);
assert.equal(a04Cafe.metrics.contributionShare, 3);
assert.match(a04Cafe.summary, /Продукты/);
assert.match(a04Cafe.summary, /−1/);
const a04Offsets = categoryFixture(
    { Кафе: 100000, Дом: 100000, Транспорт: 100000 },
    { Кафе: 220000, Дом: 65000, Транспорт: 65000 },
  ),
  a04OffsetInsight = compare(a04Offsets).insights.find(
    (item) => item.kind === "category-change" && item.category === "Кафе",
  );
assert.equal(a04OffsetInsight.metrics.deltaTotal, 50000);
assert.equal(a04OffsetInsight.metrics.offsetTotal, -70000);
assert.match(a04OffsetInsight.summary, /−700/);
assert.match(a04OffsetInsight.summary, /Дом −350/);
assert.match(a04OffsetInsight.summary, /Транспорт −350/);
const a04OffsetPack = S.build(a04Offsets, "2026-11-09").packs.find(
    (pack) => pack.id === "week-2026-11-02",
  ),
  a04OffsetSlide = a04OffsetPack.slides.find((item) => item.fingerprint),
  currentOffsetSource = a04OffsetSlide.sources.find((source) =>
    source.label.includes("Эта неделя · встречные"),
  ),
  previousOffsetSource = a04OffsetSlide.sources.find((source) =>
    source.label.includes("Прошлая неделя · встречные"),
  );
assert.deepEqual(currentOffsetSource.categories.sort(), ["Дом", "Транспорт"]);
const currentOffsetRows = A.operations(
    A.index(a04Offsets),
    currentOffsetSource.period,
  ).filter((item) => currentOffsetSource.categories.includes(item.category)),
  previousOffsetRows = A.operations(
    A.index(a04Offsets),
    previousOffsetSource.period,
  ).filter((item) => previousOffsetSource.categories.includes(item.category));
assert.equal(currentOffsetRows.reduce((sum, item) => sum + item.amount, 0), 130000);
assert.equal(previousOffsetRows.reduce((sum, item) => sum + item.amount, 0), 200000);
const a04Structure = categoryFixture(
  { Кафе: 100000, Продукты: 200000 },
  { Кафе: 200000, Продукты: 100000 },
);
const structureInsight = compare(a04Structure).insights.find(
  (item) => item.kind === "category-structure",
);
assert.ok(structureInsight);
assert.equal(structureInsight.metrics.deltaTotal, 0);
assert.equal(structureInsight.metrics.leadingDelta, 100000);
assert.equal(structureInsight.metrics.counterpartDelta, -100000);
const newCategory = categoryFixture(
  { Продукты: 300000 },
  { Продукты: 300000, Кафе: 50000 },
);
const firstCafeInsight = compare(newCategory).insights.find(
  (item) => item.kind === "category-change" && item.category === "Кафе",
);
assert.ok(firstCafeInsight);
assert.equal(firstCafeInsight.metrics.categoryBefore, 0);
assert.equal(firstCafeInsight.frequency.eligible, false);
assert.match(firstCafeInsight.frequency.reason, /не было/);

// A05 — sparse and incomplete history stays factual; dates, zero bases, and boundary weeks.
const sparse = state();
coverEarlierMonths(sparse);
add(sparse, "2026-10-27", 10000, "Кафе");
add(sparse, "2026-10-29", 10000, "Кафе");
add(sparse, "2026-11-01", 1, "Кафе");
add(sparse, "2026-11-03", 20000, "Кафе");
add(sparse, "2026-11-04", 20000, "Кафе");
const sparseResult = compare(sparse);
assert.equal(sparseResult.quality, "insufficient-dates");
assert.equal(sparseResult.insights.length, 0);
const midMonth = state();
add(midMonth, "2026-10-28", 10000, "Кафе");
for (let i = 0; i < 7; i++)
  add(midMonth, A.shift(currentWeek.from, i), 20000, "Кафе");
assert.equal(compare(midMonth).quality, "insufficient-coverage");
const emptyPreviousMonth = state();
addSpread(
  emptyPreviousMonth,
  { from: "2026-11-01", to: "2026-11-30" },
  300000,
  "Кафе",
);
assert.equal(
  S.comparePeriods(
    emptyPreviousMonth,
    A.index(emptyPreviousMonth),
    { from: "2026-11-01", to: "2026-11-30" },
    { from: "2026-10-01", to: "2026-10-31" },
    "month",
    "2026-12-01",
  ).quality,
  "insufficient-coverage",
);
assert.deepEqual(A.range("week", "2026-11-01"), {
  from: "2026-10-26",
  to: "2026-11-01",
});
assert.equal(A.range("month", "2024-02-14").to, "2024-02-29");
assert.equal(A.range("month", "2026-12-20").to, "2026-12-31");
const zeroBase = state();
coverEarlierMonths(zeroBase);
for (let i = 0; i < 7; i++) {
  add(zeroBase, A.shift(previousWeek.from, i), 0, "Кафе");
  add(zeroBase, A.shift(currentWeek.from, i), 10000, "Кафе");
}
const zeroBaseInsight = compare(zeroBase).insights.find(
  (item) => item.kind === "total-change",
);
assert.equal(zeroBaseInsight.metrics.previousTotal, 0);
assert.equal(zeroBaseInsight.metrics.rate, null);
assert.doesNotMatch(zeroBaseInsight.summary, /от прошлой суммы/);
const crossMonth = state();
month(crossMonth, "2026-10", 600000).weeks = [
  { start: 1, end: 31, limit: 600000 },
];
month(crossMonth, "2026-11", 600000).weeks = [
  { start: 1, end: 30, limit: 600000 },
];
assert.equal(
  S.weekLimit(crossMonth, { from: "2026-10-26", to: "2026-11-01" }),
  600000 - Math.floor((600000 * 25) / 31) + 20000,
);
const future = structuredClone(a01);
add(future, "2026-11-09", 9000000, "Будущая операция", { id: "future" });
assert.deepEqual(S.build(future, "2026-11-09"), S.build(a01, "2026-11-09"));

// A06 — eight completed calendar weeks; only recorded weekdays enter the medians.
function weekdayFixture(includeFriday = true) {
  const result = state();
  add(result, "2026-09-01", 1, "Техническое покрытие");
  const firstMonday = "2026-09-07";
  for (let week = 0; week < 8; week++) {
    for (const [offset, amount] of [
      [0, 30000],
      [2, 40000],
      ...(includeFriday ? [[4, 120000]] : []),
    ])
      add(
        result,
        A.shift(firstMonday, week * 7 + offset),
        amount,
        "Обычные расходы",
      );
  }
  add(result, "2026-11-01", 1, "Обычные расходы");
  return result;
}
const weekdayOutput = S.build(weekdayFixture(), "2026-11-02"),
  weekdayStory = weekdayOutput.packs.find(
    (pack) =>
      pack.type === "daily" &&
      pack.published === "2026-11-02" &&
      JSON.parse(pack.primaryFingerprint || "[]")[0] === "weekday",
  );
assert.ok(weekdayStory);
assert.match(weekdayStory.slides[0].title, /Пятница/);
assert.match(
  weekdayStory.slides[0].method,
  /среди дней, когда ты записывал расходы/,
);
const twoWeekdays = S.build(weekdayFixture(false), "2026-11-02");
assert.equal(
  twoWeekdays.packs.some(
    (pack) =>
      pack.type === "daily" &&
      JSON.parse(pack.primaryFingerprint || "[]")[0] === "weekday",
  ),
  false,
);

// A07 — the forecast needs 28 consecutive recorded days and excludes later dates.
function forecastFixture(withGap = false, budget = 290000) {
  const result = state();
  result.months["2026-10"] = {
    budget,
    weeks: [],
    expenses: [],
  };
  add(result, "2026-09-01", 1, "Техническое покрытие");
  for (let i = 0; i < 28; i++) {
    const date = A.shift("2026-10-02", i);
    if (withGap && date === "2026-10-10") continue;
    add(result, date, 10000, "Обычные расходы", { budget });
  }
  return result;
}
const forecast = forecastFixture(),
  forecastOutput = S.build(forecast, "2026-10-30"),
  riskStory = forecastOutput.packs.find(
    (pack) => pack.type === "daily" && pack.published === "2026-10-30",
  );
assert.ok(riskStory);
assert.equal(JSON.parse(riskStory.primaryFingerprint)[0], "risk");
assert.match(riskStory.slides[0].value.replace(/\s/g, ""), /-100.*-100/);
assert.match(riskStory.slides[0].method, /28 дней с записями/);
const forecastGap = S.build(forecastFixture(true), "2026-10-30");
assert.equal(
  forecastGap.packs.some(
    (pack) =>
      pack.type === "daily" &&
      JSON.parse(pack.primaryFingerprint || "[]")[0] === "risk",
  ),
  false,
);
const zeroBudget = S.build(forecastFixture(false, 0), "2026-10-30");
assert.equal(
  zeroBudget.packs.some(
    (pack) =>
      pack.type === "daily" &&
      JSON.parse(pack.primaryFingerprint || "[]")[0] === "risk",
  ),
  false,
);
const firstOfMonthForecast = state();
firstOfMonthForecast.months["2026-11"] = {
  budget: 100000,
  weeks: [],
  expenses: [],
};
add(firstOfMonthForecast, "2026-09-01", 1, "Техническое покрытие");
for (let i = 0; i < 28; i++)
  add(firstOfMonthForecast, A.shift("2026-10-04", i), 10000, "Обычные расходы");
const firstOfMonthRisk = S.build(firstOfMonthForecast, "2026-11-01").packs.find(
  (pack) =>
    pack.type === "daily" &&
    pack.published === "2026-11-01" &&
    JSON.parse(pack.primaryFingerprint || "[]")[0] === "risk",
);
assert.ok(firstOfMonthRisk);
assert.match(compact(firstOfMonthRisk.slides[0].value), /2000.*2000/);
assert.match(firstOfMonthRisk.slides[0].method, /30 оставшихся дней/);
add(forecast, "2026-10-30", 5000000, "Будущие данные");
assert.deepEqual(S.build(forecast, "2026-10-30"), forecastOutput);

// A08 — builds are deterministic across row order; same-day edition order and dedupe.
const firstBuild = S.build(a01, "2026-11-09"),
  reversedState = structuredClone(a01);
for (const item of Object.values(reversedState.months)) item.expenses.reverse();
const reversedIndex = A.index(reversedState);
reversedIndex.expenses.reverse();
assert.deepEqual(
  S.build(reversedState, "2026-11-09", reversedIndex),
  firstBuild,
);
assert.deepEqual(S.build(a01, "2026-11-09"), firstBuild);
const evidenceClaim = {
  fingerprint: "same-thesis",
  comparisonKey: "window-a",
  evidenceKey: '["expense-1","expense-2"]',
};
assert.equal(
  S.__test.sameClaim(
    {
      fingerprint: "same-thesis",
      comparisonKey: "window-b",
      evidenceKey: '["expense-1","expense-2"]',
    },
    evidenceClaim,
  ),
  true,
);
assert.equal(
  S.__test.sameClaim(
    {
      fingerprint: "same-thesis",
      comparisonKey: "window-b",
      evidenceKey: '["expense-2","expense-3"]',
    },
    evidenceClaim,
  ),
  false,
);
const repeatedEvidenceClaim = {
  ...evidenceClaim,
  published: "2026-11-01",
};
const sameEvidenceDifferentWindow = {
  fingerprint: "same-thesis",
  comparisonKey: "window-c",
  evidenceKey: evidenceClaim.evidenceKey,
};
assert.equal(
  S.__test.repeatClaim(
    sameEvidenceDifferentWindow,
    repeatedEvidenceClaim,
    "2026-11-14",
  ),
  true,
);
assert.equal(
  S.__test.repeatClaim(
    sameEvidenceDifferentWindow,
    repeatedEvidenceClaim,
    "2026-11-15",
  ),
  false,
);
assert.equal(
  S.__test.sameClaim(
    {
      fingerprint: "other-thesis",
      comparisonKey: "window-b",
      evidenceKey: '["expense-1","expense-2"]',
    },
    evidenceClaim,
  ),
  false,
);
assert.equal(
  new Set(firstBuild.packs.map((pack) => pack.id)).size,
  firstBuild.packs.length,
);
for (let i = 0; i < firstBuild.packs.length; i++) {
  for (let j = i + 1; j < firstBuild.packs.length; j++) {
    const a = firstBuild.packs[i],
      b = firstBuild.packs[j];
    if (
      a.primaryFingerprint &&
      a.primaryFingerprint === b.primaryFingerprint &&
      a.primaryEvidenceKey === b.primaryEvidenceKey
    )
      assert.ok(
        Math.abs((A.date(a.published) - A.date(b.published)) / 86400000) >= 14,
      );
  }
}
const coincident = state();
for (let date = "2026-03-01"; date <= "2026-05-31"; date = A.shift(date, 1)) {
  add(coincident, date, 10000, "Обычные расходы");
  if (date === "2026-05-31") add(coincident, date, 1000000, "Обычные расходы");
}
const coincidentPacks = S.build(coincident, "2026-06-01").packs.filter(
  (pack) => pack.published === "2026-06-01",
);
assert.deepEqual(
  coincidentPacks.map((pack) => pack.type),
  ["month", "week", "daily"],
);

// A09 — a new merchant can publish while an unchanged habit is suppressed.
function habitFixture(extraA = false) {
  const result = state();
  result.merchants = [
    { id: "A", name: "Магазин A" },
    { id: "B", name: "Магазин B" },
  ];
  add(result, "2026-09-01", 1, "Техническое покрытие");
  for (const date of [
    "2026-10-02",
    "2026-10-06",
    "2026-10-10",
    "2026-10-16",
    "2026-10-20",
    "2026-10-24",
    "2026-10-30",
    "2026-11-03",
    "2026-11-07",
    "2026-11-13",
    "2026-11-17",
    "2026-11-21",
  ])
    add(result, date, 10000, "Покупки", { merchantId: "A" });
  for (const date of ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"])
    add(result, date, 10000, "Покупки", { merchantId: "B" });
  if (extraA)
    for (const date of ["2026-11-24", "2026-11-25", "2026-11-27", "2026-11-29"])
      add(result, date, 10000, "Покупки", { merchantId: "A" });
  return result;
}
const baseHabit = habitFixture(),
  habitOutput = S.build(baseHabit, "2026-11-30"),
  bStory = habitOutput.packs.find(
    (pack) =>
      pack.type === "daily" &&
      pack.published === "2026-11-29" &&
      JSON.parse(pack.primaryFingerprint || "[]")[1] === "B",
  );
assert.ok(bStory);
assert.ok(
  habitOutput.packs.some(
    (pack) =>
      pack.type === "daily" &&
      pack.published === "2026-10-25" &&
      JSON.parse(pack.primaryFingerprint || "[]")[1] === "A",
  ),
);
assert.ok(
  habitOutput.diagnostics.some(
    (item) => item.reason === "habit-change-under-two-purchases",
  ),
);
assert.deepEqual(S.build(baseHabit, "2026-11-30"), habitOutput);
const changedHabit = S.build(habitFixture(true), "2026-12-02").packs.find(
  (pack) =>
    pack.type === "daily" &&
    pack.published === "2026-11-26" &&
    JSON.parse(pack.primaryFingerprint || "[]")[1] === "A",
);
assert.ok(changedHabit);
function competingMerchantsFixture(equalCounts = false) {
  const result = state();
  result.merchants = [
    { id: "A", name: "Магазин A" },
    { id: "B", name: "Магазин B" },
  ];
  add(result, "2026-09-01", 1, "Техническое покрытие");
  if (equalCounts) {
    for (const date of ["2026-10-08", "2026-10-09", "2026-10-10"]) {
      add(result, date, 1000, "Покупки", { merchantId: "A" });
      add(result, date, 5000, "Покупки", { merchantId: "B" });
    }
  } else {
    for (const date of [
      "2026-10-01",
      "2026-10-02",
      "2026-10-03",
      "2026-10-04",
      "2026-10-05",
    ])
      add(result, date, 10000, "Покупки", { merchantId: "A" });
    for (const date of ["2026-10-08", "2026-10-09", "2026-10-10"])
      add(result, date, 5000, "Покупки", { merchantId: "B" });
  }
  return result;
}
const competingMerchants = S.build(
    competingMerchantsFixture(),
    "2026-10-12",
  ),
  fallbackMerchantStory = competingMerchants.packs.find(
    (pack) => pack.type === "daily" && pack.published === "2026-10-11",
  );
assert.equal(
  JSON.parse(fallbackMerchantStory.primaryFingerprint)[1],
  "B",
);
assert.ok(
  competingMerchants.diagnostics.some(
    (item) =>
      item.date === "2026-10-11" &&
      item.reason === "fingerprint-cooldown-14-days" &&
      JSON.parse(item.fingerprint)[1] === "A",
  ),
);
const equalCountMerchants = S.build(
    competingMerchantsFixture(true),
    "2026-10-12",
  ),
  amountTieBreakStory = equalCountMerchants.packs.find(
    (pack) => pack.type === "daily" && pack.published === "2026-10-11",
  );
assert.equal(JSON.parse(amountTieBreakStory.primaryFingerprint)[1], "B");
assert.match(amountTieBreakStory.slides[0].caption, /150/);
function categoryShareFixture(currentCafeDaily) {
  const result = state();
  coverEarlierMonths(result);
  for (let i = 0; i < 28; i++) {
    const date = A.shift("2026-11-02", i),
      cafeAmount = i < 14 ? 6000 : currentCafeDaily;
    add(result, date, cafeAmount, "Кафе", { id: "cafe-" + date });
    add(result, date, 20000 - cafeAmount, "Продукты", {
      id: "groceries-" + date,
    });
  }
  return result;
}
function dailyShareStory(currentCafeDaily) {
  return S.build(categoryShareFixture(currentCafeDaily), "2026-11-30").packs.find(
    (pack) => pack.type === "daily" && pack.published === "2026-11-30",
  );
}
assert.equal(dailyShareStory(6998), undefined);
assert.equal(
  JSON.parse(dailyShareStory(7000).primaryFingerprint)[0],
  "category-share",
);
assert.equal(
  JSON.parse(dailyShareStory(7002).primaryFingerprint)[0],
  "category-share",
);

// A10 — revised operation data is rebuilt, while position migration is covered in browser checks.
const revised = structuredClone(a01);
const corrected = revised.months["2026-11"].expenses.find(
  (item) => item.id === "cafe-current-0",
);
corrected.amount += 502;
const oldPack = S.build(a01, "2026-11-09").packs.find(
    (pack) => pack.id === "week-2026-11-02",
  ),
  revisedPack = S.build(revised, "2026-11-09").packs.find(
    (pack) => pack.id === "week-2026-11-02",
  );
assert.notDeepEqual(revisedPack, oldPack);
assert.equal(A.summarize(A.index(revised), currentWeek, "Кафе").total, 300502);

// A12 — releases appear only after the local 09:00 cutover and never duplicate on rebuild.
assert.equal(
  S.build(a01, "2026-11-08").packs.some(
    (pack) => pack.id === "week-2026-11-02",
  ),
  false,
);
assert.equal(
  S.build(a01, "2026-11-09").packs.filter(
    (pack) => pack.id === "week-2026-11-02",
  ).length,
  1,
);
assert.equal(
  S.build(a01, "2026-11-30").packs.some(
    (pack) => pack.id === "month-2026-11-01",
  ),
  false,
);
assert.equal(
  S.build(a01, "2026-12-01").packs.filter(
    (pack) => pack.id === "month-2026-11-01",
  ).length,
  1,
);
console.log(
  "Financial Stories v2: A01–A10 and A12 calculations, selection, coverage, sources, cooldowns, date boundaries and determinism passed",
);
