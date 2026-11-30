const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { performance } = require("node:perf_hooks");
const A = require("../web/analytics-core.js");
const Current = require("../web/stories-core.js");

const BASE_SHA = "2b78a8c8490cabb68d7a6541ac24274729539201";
const baseSource = execFileSync(
  "git",
  ["show", `${BASE_SHA}:web/stories-core.js`],
  { encoding: "utf8" },
);
const legacyContext = { ExpenseAnalytics: A };
vm.runInNewContext(baseSource, legacyContext, {
  filename: `FinancialStories@${BASE_SHA}`,
});
const Legacy = legacyContext.FinancialStories;

function syntheticHistory() {
  const state = { months: {}, merchants: [] };
  let nextId = 0;
  function add(date, category, amount) {
    const key = date.slice(0, 7);
    const month = (state.months[key] ||= {
      budget: 10000000,
      weeks: [],
      expenses: [],
    });
    month.expenses.push({
      id: `simulation-${String(++nextId).padStart(4, "0")}`,
      date,
      amount,
      category,
      note: category,
    });
  }
  for (let date = "2026-09-01"; date <= "2026-11-30"; date = A.shift(date, 1))
    add(date, "Продукты", 20000);

  // One high operation raises the week total by 15,000 ₽.
  for (const date of ["2026-10-12", "2026-10-14", "2026-10-16"])
    add(date, "Дом", 100000);
  add("2026-10-20", "Дом", 1500000);
  add("2026-10-21", "Подарки", 300000);

  // Four café records become ten while the average remains 300 ₽.
  for (const date of [
    "2026-10-26",
    "2026-10-27",
    "2026-10-29",
    "2026-10-31",
    "2026-11-02",
    "2026-11-03",
    "2026-11-04",
    "2026-11-05",
    "2026-11-06",
    "2026-11-07",
    "2026-11-08",
    "2026-11-02",
    "2026-11-04",
    "2026-11-06",
  ])
    add(date, "Кафе", 30000);

  return state;
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function benchmark(engine, state, index, cutoff, rounds = 31) {
  for (let i = 0; i < 5; i++) engine.build(state, cutoff, index);
  const times = [];
  let output;
  for (let i = 0; i < rounds; i++) {
    const start = performance.now();
    output = engine.build(state, cutoff, index);
    times.push(performance.now() - start);
  }
  return { ms: median(times), output };
}

function release(engineOutput, date, type) {
  return engineOutput.packs.find(
    (pack) => pack.published === date && pack.type === type,
  );
}

function oldHeading(pack) {
  if (!pack) return "Нет выпуска";
  return `${pack.slides[0]?.title || pack.title}: ${pack.slides[0]?.value || ""}`;
}

function money(amount) {
  return (
    new Intl.NumberFormat("ru-RU", {
      maximumFractionDigits: 2,
    }).format(amount / 100) + " ₽"
  );
}

function proof(pack, index) {
  const slide = pack?.slides.find((item) => item.fingerprint);
  if (!slide) return "Нет объяснительного наблюдения";
  const [kind, entity] = JSON.parse(slide.fingerprint);
  if (kind === "category-change") {
    const sources = slide.sources
      .map((source) => {
        const rows = A.operations(index, source.period, source.category || "");
        const total = rows.reduce((sum, item) => sum + item.amount, 0);
        return `${source.label}: ${rows.length} записей / ${money(total)}`;
      })
      .join("; ");
    return `category-change · ${slide.category}: ${sources}`;
  }
  if (kind === "largest-purchase") {
    const ids = slide.sources
      .map((source) => `${source.label} → ${source.expenseId}`)
      .join("; ");
    return `largest-purchase · ${slide.caption} Источники: ${ids}`;
  }
  const sources = slide.sources?.map((source) => source.label).join(" / ");
  return [kind, entity, slide.value, sources].filter(Boolean).join(" · ");
}

function nearestCompetitor(output, date, pack) {
  const rejected = output.diagnostics.find(
    (item) =>
      item.date === date &&
      item.reason === "yielded-to-stronger-insight" &&
      (JSON.parse(pack?.primaryFingerprint || "[]")[0] === "largest-purchase"
        ? item.competitor === "category-change"
        : true),
  );
  if (rejected) return `${rejected.competitor}: ${rejected.reason}`;
  if (
    output.diagnostics.some(
      (item) =>
        item.date === date && item.reason === "no-material-comparison-insight",
    )
  )
    return "Нет изменения нужного размера; все вклады ниже порога";
  return "Другого допустимого наблюдения не было";
}

function formatMs(ms) {
  return `${ms.toFixed(2)} мс`;
}

function makeReport() {
  const state = syntheticHistory();
  const index = A.index(state);
  const cutoff = "2026-12-01";
  const legacy = benchmark(Legacy, state, index, cutoff);
  const current = benchmark(Current, state, index, cutoff);
  const scenarios = [
    { date: "2026-10-26", type: "week", label: "Неделя с крупной покупкой" },
    { date: "2026-11-09", type: "week", label: "Неделя с ростом частоты" },
    { date: "2026-11-30", type: "week", label: "Спокойная неделя" },
  ];
  const rows = scenarios.map((scenario) => {
    const oldPack = release(legacy.output, scenario.date, scenario.type);
    const newPack = release(current.output, scenario.date, scenario.type);
    assert.ok(oldPack, `legacy release missing: ${scenario.date}`);
    assert.ok(newPack, `v2 release missing: ${scenario.date}`);
    return `| ${scenario.label} · ${scenario.date} | ${oldHeading(oldPack)} | ${newPack.preview} | ${proof(newPack, index)} | ${nearestCompetitor(current.output, scenario.date, newPack)} |`;
  });
  const oldCount = legacy.output.packs.length;
  const newCount = current.output.packs.length;
  const operations = index.expenses.length;
  const difference =
    legacy.ms > 0 ? ((current.ms / legacy.ms - 1) * 100).toFixed(1) : "n/a";
  return `# Financial Stories v2: synthetic comparison

This report is generated by \`npm run simulate:stories -- --write docs/stories-v2/simulation.md\`.

## Method

- Baseline code: \`${BASE_SHA}\` (\`web/stories-core.js\` loaded directly from Git).
- Current code: the checked-out \`web/stories-core.js\`.
- Fixed history: 1 September–30 November 2026, ${operations} operations across three complete months.
- One expense index is prepared before timing. Each algorithm receives five warm-up builds followed by 31 full-history builds at cutoff \`${cutoff}\`; the table reports the median.
- Legacy and v2 use the same state, cutoff, Node process, analytics core and index. Results are indicative for this small local fixture, not a production latency guarantee.

## Outcomes

| Measure | MVP baseline | Stories v2 |
|---|---:|---:|
| Full build median | ${formatMs(legacy.ms)} | ${formatMs(current.ms)} |
| Difference from baseline | — | ${difference}% |
| Releases across backfill | ${oldCount} | ${newCount} |
| Daily releases | ${legacy.output.packs.filter((p) => p.type === "daily").length} | ${current.output.packs.filter((p) => p.type === "daily").length} |

## Selected release samples

| Scenario | MVP cover | V2 cover | Selected evidence | Nearest v2 competitor / suppression reason |
|---|---|---|---|---|
${rows.join("\n")}

The high-purchase week and frequency week produce different evidence-backed covers. The quiet week stays factual; the engine records that no material comparison insight cleared the threshold. In the baseline MVP, the cover shows only the period, while totals and relative percentages appear later in the story.
`;
}

const report = makeReport();
const writeIndex = process.argv.indexOf("--write");
if (writeIndex >= 0) {
  const target = path.resolve(
    process.argv[writeIndex + 1] || "docs/stories-v2/simulation.md",
  );
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, report);
  console.log(`Wrote ${path.relative(process.cwd(), target)}`);
} else {
  process.stdout.write(report);
}
