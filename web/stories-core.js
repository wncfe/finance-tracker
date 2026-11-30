/* All amounts use the tracker's integer kopecks. Publication dates are local dates. */
(function (root) {
  "use strict";
  const A = root.ExpenseAnalytics;
  const currency = new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  const money = (n) => currency.format(n / 100);
  const pct = (n) =>
    new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(
      100 * n,
    ) + "%";
  const dateFmt = new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const monthFmt = new Intl.DateTimeFormat("ru-RU", {
    month: "long",
    timeZone: "UTC",
  });
  const label = (d) => dateFmt.format(A.date(d));
  const span = (p) => label(p.from) + " — " + label(p.to);
  const monthKey = (d) => d.slice(0, 7);
  const clock = new Map();
  function publicationDay(now = new Date(), zone = "Asia/Yekaterinburg") {
    if (!clock.has(zone))
      clock.set(
        zone,
        new Intl.DateTimeFormat("en-GB", {
          timeZone: zone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          hourCycle: "h23",
        }),
      );
    const parts = Object.fromEntries(
      clock
        .get(zone)
        .formatToParts(now)
        .map((p) => [p.type, p.value]),
    );
    const day = [parts.year, parts.month, parts.day].join("-");
    return +parts.hour >= 9 ? day : A.shift(day, -1);
  }
  // Restrict each analyzer to its own window, including during multi-year backfill.
  function windowIndex(index, from, to) {
    const rows = index.expenses;
    function lower(day) {
      let lo = 0,
        hi = rows.length;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (rows[mid].date < day) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }
    return {
      expenses: rows.slice(lower(from), lower(A.shift(to, 1))),
      first: index.first,
    };
  }
  function slide(kind, title, value, caption, method, period, extras = {}) {
    return { kind, title, value, caption, method, period, ...extras };
  }
  function covered(state, first, period) {
    if (!first || first > period.from) return false;
    for (let day = period.from; day <= period.to;) {
      const month = state.months[monthKey(day)];
      if (
        !month?.expenses.length ||
        !month.expenses.some((e) => e.date <= period.to)
      )
        return false;
      day = A.shift(A.range("month", day).to, 1);
    }
    return true;
  }
  function weekLimit(state, period) {
    let limit = 0;
    for (let d = period.from; d <= period.to; d = A.shift(d, 1)) {
      const m = state.months[monthKey(d)],
        day = Number(d.slice(8));
      const w = m?.weeks.find((w) => w.start <= day && day <= w.end);
      if (!w || !m.budget) return null;
      const days = w.end - w.start + 1;
      // The difference between cumulative allocations preserves every kopeck.
      limit +=
        Math.floor((w.limit * (day - w.start + 1)) / days) -
        Math.floor((w.limit * (day - w.start)) / days);
    }
    return limit;
  }
  function categorySlide(summary, p) {
    const top = summary.categories[0];
    if (!top || summary.count < 5 || summary.total <= 0) return null;
    return slide(
      "ring",
      top.category,
      pct(top.amount / summary.total),
      money(top.amount) + " в самой крупной категории",
      "Сумма категории / все записанные расходы за " + span(p) + ".",
      p,
      { category: top.category, share: top.amount / summary.total },
    );
  }
  function merchantSlide(source, p) {
    const groups = new Map();
    for (const e of A.operations(source, p)) {
      if (!e.merchantId || !e.merchantName) continue;
      const g = groups.get(e.merchantId) || {
        name: e.merchantName,
        count: 0,
        id: e.merchantId,
      };
      g.count++;
      groups.set(g.id, g);
    }
    const ranked = [...groups.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );
    if (!ranked.length || ranked[0].count < 3) return null;
    return slide(
      "ranking",
      "Куда ты заходил чаще",
      ranked[0].name,
      "Покупок в этом магазине · " + ranked[0].count,
      "Рейтинг по числу операций с выбранным магазином за " +
        span(p) +
        ". Разные написания объединяются по ID магазина.",
      p,
      { ranking: ranked.slice(0, 3), merchantId: ranked[0].id },
    );
  }
  function wrapped(state, index, mode, period, published) {
    const monthly = mode === "month";
    const priorDay = A.shift(period.from, -1);
    const prior = A.valid(priorDay)
      ? A.range(mode, priorDay)
      : { from: priorDay, to: priorDay };
    const source = windowIndex(index, prior.from, period.to);
    const rows = A.operations(source, period);
    if (!rows.length) return null;
    const summary = A.summarize(source, period);
    const days = A.daily(source, period, period.to);
    const full = covered(state, index.first, period);
    const title = monthly
      ? "Твой " + monthFmt.format(A.date(period.from))
      : "Как прошла неделя";
    const limit = monthly
      ? state.months[monthKey(period.from)]?.budget
      : weekLimit(state, period);
    const budget = limit > 0 && full;
    const scope =
      "По записям в трекере. " +
      (full ? "" : "Период учтён частично. ") +
      "Операций: " +
      summary.count +
      ".";
    const slides = [
      slide(
        "cover",
        title,
        monthly ? period.from.slice(0, 4) : span(period),
        scope,
        "Календарный " +
          (monthly ? "месяц" : "период с понедельника по воскресенье") +
          ", " +
          span(period) +
          ". Закрытие бюджетных недель вручную не требуется.",
        period,
      ),
      slide(
        "bars",
        "Сколько ты потратил",
        money(summary.total),
        budget
          ? pct(summary.total / limit) + " от плана " + money(limit)
          : scope,
        "Сумма записанных операций за " +
          span(period) +
          "." +
          (budget
            ? monthly
              ? " Сравнение с сохранённым бюджетом месяца."
              : " План недели — сумма дневных долей сохранённых лимитов по обе стороны границы месяца."
            : ""),
        period,
        { days },
      ),
    ];
    const category = categorySlide(summary, period);
    if (category) slides.push(category);
    if (monthly && rows.length > 1) {
      const recorded = days.filter((d) => d.amount > 0);
      slides.push(
        slide(
          "calendar",
          "Ритм месяца",
          recorded.length + " из " + days.length,
          "дней с записанными расходами",
          "Каждая клетка — календарный день. Пунктиром отмечены дни без записей. Медиана среди дней с расходами: " +
            money(
              Math.round(
                A.quantile(
                  recorded.map((d) => d.amount),
                  0.5,
                ),
              ),
            ) +
            ".",
          period,
          { days },
        ),
      );
    }
    if (rows.length > 1) {
      const e = rows.reduce((a, b) => (b.amount > a.amount ? b : a));
      slides.push(
        slide(
          "purchase",
          "Крупнейшая покупка",
          money(e.amount),
          (e.merchantName || e.note || e.category) + " · " + label(e.date),
          "Операция с наибольшей суммой за " + span(period) + ".",
          period,
          { expenseId: e.id },
        ),
      );
    }
    if (monthly) {
      const habit = merchantSlide(source, period);
      if (habit) slides.push(habit);
    }
    const previous = A.summarize(source, prior);
    if (full && covered(state, index.first, prior) && previous.total > 0) {
      const delta = summary.total - previous.total;
      const earlierDay = A.shift(prior.from, -1);
      const earlier = A.valid(earlierDay) && A.range(mode, earlierDay);
      const otherTotal =
        earlier &&
        covered(state, index.first, earlier) &&
        A.summarize(windowIndex(index, earlier.from, earlier.to), earlier)
          .total;
      const record =
        otherTotal > 0 && summary.total > Math.max(otherTotal, previous.total);
      slides.push(
        slide(
          "comparison",
          record
            ? "Максимум за три " + (monthly ? "месяца" : "недели")
            : "По сравнению с прошлым " + (monthly ? "месяцем" : "периодом"),
          (delta > 0 ? "+" : delta < 0 ? "−" : "") +
            pct(Math.abs(delta) / previous.total),
          span(prior) + " → " + span(period),
          (record
            ? "Окно рекорда: " +
              span({ from: earlier.from, to: period.to }) +
              ". "
            : "") +
            "Разница сумм двух завершённых календарных периодов, делённая на сумму предыдущего. Учитываются записанные расходы.",
          period,
          {
            ranking: [
              {
                name: "Раньше",
                count: previous.total,
                display: money(previous.total),
              },
              {
                name: "Сейчас",
                count: summary.total,
                display: money(summary.total),
              },
            ],
          },
        ),
      );
    }
    if (budget || rows.length >= 5)
      slides.push(
        slide(
          "final",
          budget ? "Итог бюджета" : "Итоги собраны",
          budget ? money(limit - summary.total) : String(rows.length),
          budget
            ? "Остаток плана после записанных расходов"
            : "операций за период",
          budget
            ? "Из плана " +
                money(limit) +
                " вычтены расходы " +
                money(summary.total) +
                "."
            : scope,
          period,
          { action: monthly ? "plan" : "analytics" },
        ),
      );
    return {
      id: mode + "-" + period.from,
      type: mode,
      published,
      title,
      period,
      slides,
    };
  }
  function dailyCandidates(state, index, day) {
    const end = A.shift(day, -1),
      start = A.shift(end, -27);
    const recent = { from: A.shift(end, -13), to: end };
    const wide = { from: A.shift(end, -55), to: end };
    const source = windowIndex(index, wide.from, end);
    const candidates = [];
    if (!A.operations(source, { from: end, to: end }).length) return candidates;
    const history = { from: start, to: end };
    const p = { from: monthKey(end) + "-01", to: end };
    const budget = state.months[monthKey(end)]?.budget;
    const remaining = A.length({ from: day, to: A.range("month", end).to });
    if (
      budget > 0 &&
      remaining &&
      covered(state, index.first, history) &&
      covered(state, index.first, p)
    ) {
      const sample = A.daily(source, history, end).map((d) => d.amount);
      const total = A.summarize(source, p).total;
      const balance = (q) =>
        budget - total - Math.round(A.quantile(sample, q) * remaining);
      if (sample.filter((x) => x > 0).length >= 14 && balance(0.5) < 0) {
        candidates.push([
          "risk",
          slide(
            "forecast",
            "Хватит ли до конца месяца?",
            money(balance(0.75)) + " … " + money(balance(0.25)),
            "Диапазон остатка при недавнем темпе трат",
            "Из текущего плана вычитаем записи по " +
              label(end) +
              " и прогноз на " +
              remaining +
              " дн. Темп — 25-й и 75-й процентили дневных сумм за " +
              span(history) +
              ". Это сценарии, будущие покупки неизвестны.",
            p,
          ),
        ]);
      }
    }
    const dayPeriod = { from: end, to: end },
      dayTotal = A.summarize(source, dayPeriod).total;
    const baseline = { from: A.shift(end, -28), to: A.shift(end, -1) };
    if (covered(state, index.first, baseline)) {
      const samples = A.daily(source, baseline, end).map((d) => d.amount);
      const median = A.quantile(samples, 0.5);
      const mad = A.quantile(
        samples.map((value) => Math.abs(value - median)),
        0.5,
      );
      if (
        samples.filter((n) => n > 0).length >= 14 &&
        dayTotal - median > Math.max(50000, 3 * mad, median * 0.5)
      ) {
        candidates.push([
          "spike",
          slide(
            "comparison",
            "День с необычными тратами",
            money(dayTotal),
            "Обычно в записях — " + money(Math.round(median)) + " в день",
            "Сравнили " +
              label(end) +
              " с медианой за " +
              span(baseline) +
              ". Разница больше 500 ₽, половины медианы и трёх медианных абсолютных отклонений.",
            dayPeriod,
            {
              ranking: [
                {
                  name: "Обычно",
                  count: median,
                  display: money(Math.round(median)),
                },
                { name: label(end), count: dayTotal, display: money(dayTotal) },
              ],
            },
          ),
        ]);
      }
    }
    if (covered(state, index.first, wide)) {
      const groups = Array.from({ length: 7 }, () => []);
      for (const d of A.daily(source, wide, end))
        if (d.amount > 0) groups[A.weekday(d.date)].push(d.amount);
      if (groups.every((group) => group.length >= 8)) {
        const medians = groups.map((group) => A.quantile(group, 0.5)),
          high = Math.max(...medians);
        const mid = A.quantile(medians, 0.5),
          weekday = medians.indexOf(high);
        if (high - mid > Math.max(50000, mid * 0.5)) {
          const name = [
            "Понедельник",
            "Вторник",
            "Среда",
            "Четверг",
            "Пятница",
            "Суббота",
            "Воскресенье",
          ][weekday];
          candidates.push([
            "weekday",
            slide(
              "bars",
              "В какой день траты выше",
              name,
              "Медиана за день — " + money(Math.round(high)),
              "Сравнили медианы каждого дня недели за " +
                span(wide) +
                ". На каждый приходится восемь дней с записями. Порог отличия от средней по рангу медианы — 50% и 500 ₽.",
              wide,
            ),
          ]);
        }
      }
    }
    const habit =
      covered(state, index.first, recent) && merchantSlide(source, recent);
    if (habit) candidates.push(["merchant", habit]);
    const summary = A.summarize(source, recent);
    const cat = categorySlide(summary, recent);
    if (
      cat &&
      cat.share >= 0.25 &&
      summary.categories[0].amount >= 50000 &&
      covered(state, index.first, recent)
    )
      candidates.push(["category", cat]);
    return candidates;
  }
  function build(state, cutoff, index = A.index(state)) {
    const packs = [],
      periods = new Map(),
      active = new Set(),
      lastTopic = new Map();
    let nextDaily = "",
      suppressed = 0;
    for (const e of index.expenses) {
      if (e.date >= cutoff) break;
      active.add(e.date);
      for (const mode of ["month", "week"]) {
        const p = A.range(mode, e.date);
        if (p.to < cutoff) periods.set(mode + p.from, [mode, p]);
      }
    }
    for (const [mode, period] of periods.values()) {
      const pack = wrapped(state, index, mode, period, A.shift(period.to, 1));
      if (pack) packs.push(pack);
    }
    for (const date of active) {
      const published = A.shift(date, 1);
      if (published < nextDaily) continue;
      const candidates = dailyCandidates(state, index, published);
      const chosen = candidates.find(
        ([topic]) => !(published < (lastTopic.get(topic) || "")),
      );
      suppressed += candidates.filter(
        ([topic]) => published < (lastTopic.get(topic) || ""),
      ).length;
      if (!chosen) continue;
      const [topic, item] = chosen;
      lastTopic.set(topic, A.shift(published, 14));
      nextDaily = A.shift(published, 3);
      packs.push({
        id: "daily-" + published,
        type: "daily",
        published,
        title: item.title,
        period: item.period,
        slides: [item],
      });
    }
    const priority = { month: 0, week: 1, daily: 2 };
    packs.sort(
      (a, b) =>
        b.published.localeCompare(a.published) ||
        priority[a.type] - priority[b.type],
    );
    return { packs, suppressed };
  }
  root.FinancialStories = { build, publicationDay, weekLimit, span, label };
  if (typeof module !== "undefined") module.exports = root.FinancialStories;
})(globalThis);
