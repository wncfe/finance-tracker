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
  function covered(state, first, period, before = "9999-12-31") {
    if (!first || first > period.from) return false;
    for (let day = period.from; day <= period.to;) {
      const month = state.months[monthKey(day)];
      const monthEnd = A.range("month", day).to;
      if (
        !month?.expenses.length ||
        !month.expenses.some(
          (e) => e.date <= before && e.date <= period.to && e.date <= monthEnd,
        )
      )
        return false;
      day = A.shift(monthEnd, 1);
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
  function merchantStats(source, p) {
    const groups = new Map();
    for (const e of A.operations(source, p)) {
      if (!e.merchantId || !e.merchantName) continue;
      const g = groups.get(e.merchantId) || {
        name: e.merchantName,
        count: 0,
        total: 0,
        dates: new Set(),
        id: e.merchantId,
      };
      g.count++;
      g.total += e.amount;
      g.dates.add(e.date);
      groups.set(g.id, g);
    }
    return [...groups.values()].sort(
      (a, b) =>
        b.count - a.count ||
        b.total - a.total ||
        a.id.localeCompare(b.id),
    );
  }
  function merchantSlide(source, p) {
    const ranked = merchantStats(source, p);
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
  function recordedDates(source, period) {
    return [...new Set(A.operations(source, period).map((e) => e.date))].sort();
  }
  function sign(value) {
    return value > 0 ? "up" : value < 0 ? "down" : "flat";
  }
  function signedMoney(value) {
    return (value > 0 ? "+" : value < 0 ? "−" : "") + money(Math.abs(value));
  }
  function categoryOf(expense) {
    return expense.category || "Без категории";
  }
  function rowsByCategory(rows) {
    const result = new Map();
    for (const e of rows) {
      const key = categoryOf(e);
      result.set(key, (result.get(key) || 0) + e.amount);
    }
    return result;
  }
  function evidence(role, period, category, rows) {
    const item = { role, period: { from: period.from, to: period.to } };
    if (category) item.category = category;
    const matched = category
      ? rows.filter((e) => categoryOf(e) === category)
      : rows;
    if (matched.length <= 100) item.expenseIds = matched.map((e) => e.id);
    return item;
  }
  function evidenceKeyFromIds(ids) {
    const unique = [...new Set(ids.filter((id) => id != null).map(String))].sort();
    return unique.length ? JSON.stringify(unique) : null;
  }
  function evidenceKeyFromItems(items) {
    return evidenceKeyFromIds(
      items.flatMap((item) => item.expenseIds || []),
    );
  }
  function fractionDifferenceAtLeast(
    aNumerator,
    aDenominator,
    bNumerator,
    bDenominator,
    percent,
  ) {
    if (!aDenominator || !bDenominator) return false;
    const difference =
        BigInt(aNumerator) * BigInt(bDenominator) -
        BigInt(bNumerator) * BigInt(aDenominator),
      absolute = difference < 0n ? -difference : difference;
    return (
      absolute * 100n >=
      BigInt(aDenominator) * BigInt(bDenominator) * BigInt(percent)
    );
  }
  function comparisonKey(current, previous) {
    return JSON.stringify([
      previous.from,
      previous.to,
      current.from,
      current.to,
    ]);
  }
  function fingerprint(kind, entityKey, direction) {
    return JSON.stringify([kind, entityKey, direction]);
  }
  function makeInsight(data) {
    const item = {
      kind: data.kind,
      entityKey: String(data.entityKey),
      direction: data.direction,
      period: data.period,
      baseline: data.baseline,
      metrics: data.metrics,
      quality: data.quality || "eligible",
      evidence: data.evidence,
      evidenceKey:
        data.evidenceKey ||
        evidenceKeyFromIds(data.evidenceIds || []) ||
        evidenceKeyFromItems(data.evidence || []),
      fingerprint: fingerprint(
        data.kind,
        String(data.entityKey),
        data.direction,
      ),
      comparisonKey: comparisonKey(data.period, data.baseline),
      category: data.category,
      leading: data.leading,
      counterpart: data.counterpart,
      frequency: data.frequency,
      largest: data.largest,
      currentTotal: data.currentTotal,
      previousTotal: data.previousTotal,
      currentCount: data.currentCount,
      previousCount: data.previousCount,
      opposites: data.opposites || [],
    };
    for (const field of ["headline", "summary", "value", "method"]) {
      let rendered = false,
        value;
      Object.defineProperty(item, field, {
        enumerable: true,
        get() {
          if (!rendered) {
            value = typeof data[field] === "function" ? data[field]() : data[field];
            rendered = true;
          }
          return value;
        },
      });
    }
    return item;
  }
  function frequencyBreakdown(previousRows, currentRows, category, delta) {
    const before = previousRows.filter((e) => categoryOf(e) === category),
      after = currentRows.filter((e) => categoryOf(e) === category),
      n0 = before.length,
      n1 = after.length,
      s0 = before.reduce((sum, e) => sum + e.amount, 0),
      s1 = after.reduce((sum, e) => sum + e.amount, 0);
    if (n0 < 3 || n1 < 3)
      return {
        eligible: false,
        n0,
        n1,
        s0,
        s1,
        reason:
          n0 === 0
            ? "В прошлом периоде записей в этой категории не было."
            : "Для сравнения среднего чека нужно минимум три записи в каждой части.",
      };
    const a0 = s0 / n0,
      a1 = s1 / n1,
      countEffectNumerator = BigInt(n1 - n0) * BigInt(s0),
      averageEffectNumerator = BigInt(delta) * BigInt(n0) - countEffectNumerator,
      countEffect = Math.round(Number(countEffectNumerator) / n0),
      averageEffect = delta - countEffect,
      denominator =
        (countEffectNumerator < 0n ? -countEffectNumerator : countEffectNumerator) +
        (averageEffectNumerator < 0n
          ? -averageEffectNumerator
          : averageEffectNumerator),
      sameDirection = (value) =>
        value > 0n ? delta > 0 : value < 0n ? delta < 0 : false,
      dominant =
        denominator > 0n &&
        sameDirection(countEffectNumerator) &&
        (countEffectNumerator < 0n ? -countEffectNumerator : countEffectNumerator) *
          10n >=
          denominator * 7n
          ? "frequency"
          : denominator > 0n &&
              sameDirection(averageEffectNumerator) &&
              (averageEffectNumerator < 0n
                ? -averageEffectNumerator
                : averageEffectNumerator) *
                10n >=
                denominator * 7n
            ? "average"
            : "mixed";
    return {
      eligible: true,
      n0,
      n1,
      s0,
      s1,
      a0,
      a1,
      countEffect,
      averageEffect,
      dominant,
      averageChange: a0 > 0 ? Math.abs(a1 - a0) / a0 : null,
    };
  }
  function comparePeriods(state, index, current, previous, mode, cutoff) {
    const source = windowIndex(index, previous.from, current.to),
      currentRows = A.operations(source, current),
      previousRows = A.operations(source, previous),
      currentTotal = currentRows.reduce((sum, e) => sum + e.amount, 0),
      previousTotal = previousRows.reduce((sum, e) => sum + e.amount, 0),
      deltaTotal = currentTotal - previousTotal,
      minDays = mode === "month" ? 8 : 3,
      currentDays = recordedDates(source, current),
      previousDays = recordedDates(source, previous),
      coveredCurrent = covered(state, index.first, current, cutoff),
      coveredPrevious = covered(state, index.first, previous, cutoff),
      sufficientlyRecorded =
        currentDays.length >= minDays && previousDays.length >= minDays,
      quality = coveredCurrent && coveredPrevious && sufficientlyRecorded,
      periodMethod =
        "Сравнение полных сумм за " +
        span(previous) +
        " и " +
        span(current) +
        ". Учтены записанные расходы на " +
        previousDays.length +
        " днях прошлого периода и " +
        currentDays.length +
        " днях текущего периода. " +
        (mode === "month"
          ? "Для объяснения изменения нужно не меньше восьми дат в каждом месяце."
          : "Для объяснения изменения нужно не меньше трёх дат в каждой неделе.") +
        " Закрытие бюджетных недель не считается подтверждением полноты учёта.";
    if (!quality)
      return {
        source,
        currentRows,
        previousRows,
        currentTotal,
        previousTotal,
        deltaTotal,
        currentDays,
        previousDays,
        coveredCurrent,
        coveredPrevious,
        sufficientlyRecorded,
        quality:
          coveredCurrent && coveredPrevious
            ? "insufficient-dates"
            : "insufficient-coverage",
        insights: [],
      };
    const changes = [],
      beforeCats = rowsByCategory(previousRows),
      currentCats = rowsByCategory(currentRows),
      categories = [
        ...new Set([...beforeCats.keys(), ...currentCats.keys()]),
      ].sort((a, b) => a.localeCompare(b, "ru"));
    for (const category of categories) {
      const before = beforeCats.get(category) || 0,
        after = currentCats.get(category) || 0;
      changes.push({ category, before, after, delta: after - before });
    }
    const categoryDeltaTotal = changes.reduce((sum, row) => sum + row.delta, 0);
    if (categoryDeltaTotal !== deltaTotal)
      throw Error("Сумма вкладов категорий не совпала с общей разницей");
    const insights = [];
    if (deltaTotal !== 0 && Math.abs(deltaTotal) >= 50000) {
      const rate = previousTotal > 0 ? deltaTotal / previousTotal : null;
      insights.push(
        makeInsight({
          kind: "total-change",
          entityKey: "all-expenses",
          direction: sign(deltaTotal),
          period: current,
          baseline: previous,
          metrics: {
            currentTotal,
            previousTotal,
            deltaTotal,
            rate,
            currentDays: currentDays.length,
            previousDays: previousDays.length,
          },
          evidence: [
            evidence("previous", previous, "", previousRows),
            evidence("current", current, "", currentRows),
          ],
          evidenceIds: [...previousRows, ...currentRows].map((e) => e.id),
          headline: () =>
            "Всего записано на " +
            money(Math.abs(deltaTotal)) +
            (deltaTotal > 0 ? " больше" : " меньше"),
          summary: () =>
            "Полная сумма периода " +
            signedMoney(deltaTotal) +
            (rate == null
              ? "; в прошлом окне не было записанных расходов, поэтому процент не рассчитывается."
              : " (" + pct(Math.abs(rate)) + " от прошлой суммы)."),
          value: () => signedMoney(deltaTotal),
          method: () => periodMethod,
          currentTotal,
          previousTotal,
          currentCount: currentRows.length,
          previousCount: previousRows.length,
        }),
      );
    }
      const increasing = changes
        .filter((row) => row.delta >= 50000)
        .sort(
          (a, b) =>
            b.delta - a.delta || a.category.localeCompare(b.category, "ru"),
        ),
      decreasing = changes
        .filter((row) => row.delta <= -50000)
        .sort(
          (a, b) =>
            a.delta - b.delta || a.category.localeCompare(b.category, "ru"),
        );
    if (deltaTotal === 0 && increasing.length && decreasing.length) {
      const leading = increasing[0],
        counterpart = decreasing[0];
      insights.push(
        makeInsight({
          kind: "category-structure",
          entityKey: "structure",
          direction: "flat",
          period: current,
          baseline: previous,
          metrics: {
            currentTotal,
            previousTotal,
            deltaTotal,
            leadingDelta: leading.delta,
            counterpartDelta: counterpart.delta,
          },
          evidence: [
            evidence("previous", previous, leading.category, previousRows),
            evidence("current", current, leading.category, currentRows),
            evidence("previous", previous, counterpart.category, previousRows),
            evidence("current", current, counterpart.category, currentRows),
          ],
          evidenceIds: [...previousRows, ...currentRows]
            .filter(
              (e) =>
                categoryOf(e) === leading.category ||
                categoryOf(e) === counterpart.category,
            )
            .map((e) => e.id),
          headline: () =>
            "Сумма та же: " +
            leading.category +
            " " +
            signedMoney(leading.delta) +
            ", " +
            counterpart.category +
            " " +
            signedMoney(counterpart.delta),
          summary: () =>
            leading.category +
            " " +
            signedMoney(leading.delta) +
            ", " +
            counterpart.category +
            " " +
            signedMoney(counterpart.delta) +
            ". Всего " +
            signedMoney(deltaTotal) +
            ".",
          value: () =>
            signedMoney(leading.delta) + " · " + signedMoney(counterpart.delta),
          method: () => periodMethod,
          leading,
          counterpart,
          currentTotal,
          previousTotal,
          currentCount: currentRows.length,
          previousCount: previousRows.length,
        }),
      );
    }
    if (deltaTotal !== 0 && Math.abs(deltaTotal) >= 50000) {
      const eligibleCategories = changes
        .filter(
          (row) =>
            Math.sign(row.delta) === Math.sign(deltaTotal) &&
            Math.abs(row.delta) >= 50000 &&
            Math.abs(row.delta) / Math.abs(deltaTotal) >= 0.25,
        )
        .sort(
          (a, b) =>
            Math.abs(b.delta) - Math.abs(a.delta) ||
            a.category.localeCompare(b.category, "ru"),
        );
      for (const row of eligibleCategories) {
        const frequency = frequencyBreakdown(
          previousRows,
          currentRows,
          row.category,
          row.delta,
        );
        const opposites = changes
          .filter(
            (candidate) =>
              candidate.delta !== 0 &&
              Math.sign(candidate.delta) === -Math.sign(deltaTotal),
          )
          .sort(
            (a, b) =>
              Math.abs(b.delta) - Math.abs(a.delta) ||
              a.category.localeCompare(b.category, "ru"),
          );
        const offsetTotal = opposites.reduce((sum, item) => sum + item.delta, 0),
          offsetEvidence = opposites.flatMap((item) => [
            evidence("previous-offset", previous, item.category, previousRows),
            evidence("current-offset", current, item.category, currentRows),
          ]);
        const rate = previousTotal > 0 ? deltaTotal / previousTotal : null;
        const share = row.delta / deltaTotal;
        const categoryDirection = row.delta > 0 ? "выросли" : "снизились";
        const detail =
          row.before === 0
            ? " В прошлом периоде записей в этой категории не было."
            : "";
        insights.push(
          makeInsight({
            kind: "category-change",
            entityKey: row.category,
            direction: sign(row.delta),
            period: current,
            baseline: previous,
            metrics: {
              currentTotal,
              previousTotal,
              deltaTotal,
              categoryBefore: row.before,
              categoryCurrent: row.after,
              categoryDelta: row.delta,
              contributionShare: share,
              offsetTotal,
              rate,
              currentDays: currentDays.length,
              previousDays: previousDays.length,
            },
            evidence: [
              evidence("previous", previous, row.category, previousRows),
              evidence("current", current, row.category, currentRows),
              ...offsetEvidence,
            ],
            evidenceIds: [...previousRows, ...currentRows]
              .filter((e) =>
                [row.category, ...opposites.map((item) => item.category)].includes(
                  categoryOf(e),
                ),
              )
              .map((e) => e.id),
            headline: () =>
              "Расходы на «" +
              row.category +
              "» " +
              categoryDirection +
              " на " +
              money(Math.abs(row.delta)),
            summary: () =>
              "В категории " +
              signedMoney(row.delta) +
              " (" +
              pct(Math.abs(share)) +
              " чистой разницы), всего " +
              signedMoney(deltaTotal) +
              (rate == null
                ? ". Процент к прошлому периоду не рассчитывается."
                : " (" + pct(Math.abs(rate)) + " к прошлому периоду).") +
              (opposites.length
                ? " Совокупный встречный вклад: " +
                  signedMoney(offsetTotal) +
                  ". В частности: " +
                  opposites
                    .slice(0, 2)
                    .map(
                      (item) => item.category + " " + signedMoney(item.delta),
                    )
                    .join(", ") +
                  "."
                : "") +
              detail,
            value: () => signedMoney(row.delta),
            method: () => periodMethod,
            category: row.category,
            leading: row,
            counterpart: opposites[0] || null,
            frequency,
            opposites,
            currentTotal,
            previousTotal,
            currentCount: currentRows.length,
            previousCount: previousRows.length,
          }),
        );
      }
    }
    if (deltaTotal !== 0 && Math.abs(deltaTotal) >= 50000) {
      function largest(rows) {
        return rows
          .slice()
          .sort(
            (a, b) =>
              b.amount - a.amount ||
              String(a.id || "").localeCompare(String(b.id || "")),
          )[0];
      }
      const before = largest(previousRows),
        after = largest(currentRows);
      if (before && after) {
        const deltaMax = after.amount - before.amount,
          deltaRest = deltaTotal - deltaMax;
        if (
          Math.sign(deltaMax) === Math.sign(deltaTotal) &&
          Math.abs(deltaRest) <= Math.abs(deltaTotal) * 0.5
        ) {
          const labelOf = (e) =>
            (e.merchantName || e.note || categoryOf(e)) + " · " + label(e.date);
          insights.push(
            makeInsight({
              kind: "largest-purchase",
              entityKey: "largest-purchase",
              direction: sign(deltaTotal),
              period: current,
              baseline: previous,
              metrics: {
                currentTotal,
                previousTotal,
                deltaTotal,
                previousLargest: before.amount,
                currentLargest: after.amount,
                deltaMax,
                deltaRest,
              },
              evidence: [
                evidence("previous", previous, "", [before]),
                evidence("current", current, "", [after]),
              ],
              evidenceIds: [before.id, after.id],
              headline: () =>
                "Расходы " +
                (deltaTotal > 0 ? "выросли на " : "снизились на ") +
                money(Math.abs(deltaTotal)) +
                "; крупные покупки внесли " +
                signedMoney(deltaMax),
              summary: () =>
                "Всего записано: " +
                money(previousTotal) +
                " → " +
                money(currentTotal) +
                " (" +
                signedMoney(deltaTotal) +
                "). Крупнейшая запись изменилась на " +
                signedMoney(deltaMax) +
                ". После исключения по одной крупнейшей записи из каждого " +
                (mode === "month" ? "месяце" : "периоде") +
                " остаток изменения составляет " +
                signedMoney(deltaRest) +
                ". " +
                labelOf(before) +
                " — " +
                money(before.amount) +
                "; " +
                labelOf(after) +
                " — " +
                money(after.amount) +
                ".",
              value: () => signedMoney(deltaTotal),
              method: () =>
                periodMethod +
                " Отдельно вычли по одной крупнейшей записи из каждого окна; это не говорит о назначении платежа.",
              largest: { before, after },
              currentTotal,
              previousTotal,
              currentCount: currentRows.length,
              previousCount: previousRows.length,
            }),
          );
        }
      }
    }
    return {
      source,
      currentRows,
      previousRows,
      currentTotal,
      previousTotal,
      deltaTotal,
      currentDays,
      previousDays,
      coveredCurrent,
      coveredPrevious,
      sufficientlyRecorded,
      quality: "eligible",
      changes,
      insights,
    };
  }
  function wrappedPriority(item) {
    return item.kind === "category-change" || item.kind === "largest-purchase"
      ? 0
      : item.kind === "category-structure"
        ? 1
        : item.kind === "total-change"
          ? 2
          : 3;
  }
  function sortedWrappedInsights(insights) {
    return insights.slice().sort((a, b) => {
      const priority = wrappedPriority(a) - wrappedPriority(b);
      if (priority) return priority;
      if (priority === 0) {
        const restA = Math.abs(
            a.kind === "largest-purchase"
              ? a.metrics.deltaRest
              : a.metrics.deltaTotal - a.metrics.categoryDelta,
          ),
          restB = Math.abs(
            b.kind === "largest-purchase"
              ? b.metrics.deltaRest
              : b.metrics.deltaTotal - b.metrics.categoryDelta,
          );
        if (restA !== restB) return restA - restB;
        const freqA = a.kind === "category-change" && a.frequency.eligible,
          freqB = b.kind === "category-change" && b.frequency.eligible;
        if (freqA !== freqB) return freqA ? -1 : 1;
      }
      return a.entityKey.localeCompare(b.entityKey, "ru");
    });
  }
  function sourceOption(labelText, period, extra = {}) {
    return { label: labelText, period, ...extra };
  }
  function insightSources(item, mode) {
    const currentLabel = mode === "month" ? "Этот месяц" : "Эта неделя",
      previousLabel = mode === "month" ? "Прошлый месяц" : "Прошлая неделя";
    if (item.kind === "category-change") {
      const sources = [
        sourceOption(currentLabel, item.period, { category: item.category }),
        sourceOption(previousLabel, item.baseline, {
          category: item.category,
        }),
      ];
      const offsetCategories = item.opposites.map((entry) => entry.category);
      if (offsetCategories.length) {
        sources.push(
          sourceOption(currentLabel + " · встречные категории", item.period, {
            categories: offsetCategories,
          }),
          sourceOption(previousLabel + " · встречные категории", item.baseline, {
            categories: offsetCategories,
          }),
        );
      }
      return sources;
    }
    if (item.kind === "largest-purchase")
      return [
        sourceOption(currentLabel, item.period),
        sourceOption(previousLabel, item.baseline),
        sourceOption(currentLabel, item.period, {
          label: currentLabel + " · крупнейшая запись",
          expenseId: item.largest.after.id,
        }),
        sourceOption(previousLabel, item.baseline, {
          label: previousLabel + " · крупнейшая запись",
          expenseId: item.largest.before.id,
        }),
      ];
    if (item.kind === "category-structure")
      return [
        sourceOption(
          currentLabel + " · " + item.leading.category,
          item.period,
          { category: item.leading.category },
        ),
        sourceOption(
          previousLabel + " · " + item.leading.category,
          item.baseline,
          { category: item.leading.category },
        ),
        sourceOption(
          currentLabel + " · " + item.counterpart.category,
          item.period,
          { category: item.counterpart.category },
        ),
        sourceOption(
          previousLabel + " · " + item.counterpart.category,
          item.baseline,
          { category: item.counterpart.category },
        ),
      ];
    return [
      sourceOption(currentLabel, item.period),
      sourceOption(previousLabel, item.baseline),
    ];
  }
  function insightSlide(item, mode) {
    return slide(
      "comparison",
      item.headline,
      item.value,
      item.summary,
      item.method,
      item.period,
      {
        key:
          "insight-" +
          item.kind +
          "-" +
          item.entityKey +
          "-" +
          item.period.from,
        fingerprint: item.fingerprint,
        comparisonKey: item.comparisonKey,
        sources: insightSources(item, mode),
        category: item.category,
        expenseId: item.largest?.after?.id,
      },
    );
  }
  function frequencySlide(item, mode) {
    const detail = item.frequency,
      sources = insightSources(item, mode),
      period = item.period;
    if (!detail.eligible) {
      return slide(
        "ranking",
        "Частота записей в категории",
        detail.n0 + " → " + detail.n1,
        "операций в «" + item.category + "»",
        detail.reason +
          " Одна операция — одна запись о покупке, а не посещение или изменение цены товаров.",
        period,
        {
          key: "category-count-" + item.category + "-" + period.from,
          sources,
          category: item.category,
        },
      );
    }
    let title = "Частота и средний чек",
      caption =
        detail.n0 +
        " → " +
        detail.n1 +
        " записей; средний чек " +
        money(detail.a0) +
        " → " +
        money(detail.a1) +
        ".",
      explanation =
        "Вклад числа записей: (" +
        detail.n1 +
        " − " +
        detail.n0 +
        ") × средний чек прошлого окна = " +
        money(detail.countEffect) +
        ". Вклад изменения среднего чека — точная разница до копейки: " +
        money(detail.averageEffect) +
        ". Средние не округлялись до расчёта.";
    if (detail.dominant === "frequency") {
      title = "Изменилось число покупок";
      caption =
        "Покупок в записи стало " +
        detail.n0 +
        " → " +
        detail.n1 +
        "; средний чек " +
        money(detail.a0) +
        " → " +
        money(detail.a1) +
        ".";
      explanation =
        "В основном изменение суммы объясняет число записей о покупке: вклад " +
        money(detail.countEffect) +
        ", вклад среднего чека " +
        money(detail.averageEffect) +
        ".";
      if (detail.averageChange != null && detail.averageChange <= 0.05)
        explanation += " Средний чек почти не изменился (до 5%).";
    } else if (detail.dominant === "average") {
      title = "Изменился средний чек";
      caption =
        "Средний чек " +
        money(detail.a0) +
        " → " +
        money(detail.a1) +
        " при " +
        detail.n0 +
        " → " +
        detail.n1 +
        " записях.";
      explanation =
        "В основном изменение объясняет средний чек: вклад " +
        money(detail.averageEffect) +
        ", вклад числа записей " +
        money(detail.countEffect) +
        ".";
    }
    return slide(
      "ranking",
      title,
      detail.n0 + " → " + detail.n1,
      caption,
      explanation +
        " Суммы категории: " +
        money(detail.s0) +
        " → " +
        money(detail.s1) +
        ". Одна операция означает запись, а не посещение заведения.",
      period,
      {
        key: "category-frequency-" + item.category + "-" + period.from,
        sources,
        category: item.category,
      },
    );
  }
  function wrapped(state, index, mode, period, published, claims, diagnostics) {
    const monthly = mode === "month",
      priorDay = A.shift(period.from, -1),
      previous = A.valid(priorDay) && A.range(mode, priorDay),
      source = windowIndex(
        index,
        previous ? previous.from : period.from,
        period.to,
      ),
      rows = A.operations(source, period);
    if (!rows.length) return null;
    const summary = A.summarize(source, period),
      days = A.daily(source, period, period.to),
      full = covered(state, index.first, period, published),
      title = monthly
        ? "Твой " + monthFmt.format(A.date(period.from))
        : "Как прошла неделя",
      limit = monthly
        ? state.months[monthKey(period.from)]?.budget
        : weekLimit(state, period),
      budget = limit > 0 && full,
      dayCount = recordedDates(source, period).length,
      scope =
        "По записям в трекере. " +
        (full ? "" : "Период учтён частично. ") +
        "Операций: " +
        summary.count +
        " на " +
        dayCount +
        " днях.",
      compared =
        previous &&
        comparePeriods(state, index, period, previous, mode, published),
      candidates = compared?.insights || [];
    let primary = null;
    for (const item of sortedWrappedInsights(candidates)) {
      const duplicate = duplicateClaim(item, published, claims);
      if (duplicate) {
        diagnostics.push({
          date: published,
          fingerprint: item.fingerprint,
          reason: "same-thesis-and-evidence-within-14-days",
          competitor: item.kind,
        });
        continue;
      }
      primary = item;
      break;
    }
    for (const item of candidates) {
      if (primary && item.fingerprint === primary.fingerprint) continue;
      if (
        !primary ||
        item.kind !== primary.kind ||
        item.entityKey !== primary.entityKey
      )
        diagnostics.push({
          date: published,
          fingerprint: item.fingerprint,
          reason: primary ? "yielded-to-stronger-insight" : "not-selected",
          competitor: item.kind,
        });
    }
    const headline = primary
        ? primary.headline
        : "За " +
          (monthly ? "месяц записано " : "неделю записано ") +
          money(summary.total),
      slides = [
        slide(
          "cover",
          title,
          headline,
          scope,
          "Выпуск по календарному " +
            (monthly ? "месяцу" : "периоду с понедельника по воскресенье") +
            " " +
            span(period) +
            ". Доступны только данные, записанные к " +
            label(A.shift(published, -1)) +
            ". Закрытие бюджетных недель вручную не требуется.",
          period,
          { key: "cover", headline },
        ),
      ];
    if (primary) slides.push(insightSlide(primary, mode));
    else
      slides.push(
        slide(
          "bars",
          headline,
          money(summary.total),
          summary.count + " операций на " + dayCount + " днях; " + span(period),
          scope,
          period,
          { key: "spending-" + period.from, days },
        ),
      );
    if (primary?.kind === "category-change")
      slides.push(frequencySlide(primary, mode));
    if (primary) {
      slides.push(
        slide(
          "bars",
          "Сколько ты потратил",
          money(summary.total),
          summary.count + " операций на " + dayCount + " днях",
          "Сумма записанных операций за " +
            span(period) +
            ". " +
            (full ? "Покрытие проверено по началу учёта и месяцам." : scope),
          period,
          { key: "spending-" + period.from, days },
        ),
      );
    }
    const category = categorySlide(summary, period);
    if (
      category &&
      !(
        primary?.kind === "category-change" &&
        primary.category === category.category
      )
    )
      slides.push({
        ...category,
        key: "category-" + period.from + "-" + category.category,
      });
    if (monthly && rows.length > 1) {
      const recorded = days.filter((d) => d.amount > 0);
      slides.push(
        slide(
          "calendar",
          "Ритм месяца",
          recorded.length + " из " + days.length,
          "дней с записанными расходами",
          "Каждая клетка — календарный день. Медиана среди дней с расходами: " +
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
          { key: "calendar-" + period.from, days },
        ),
      );
    }
    if (
      rows.length > 1 &&
      primary?.kind !== "largest-purchase" &&
      (monthly || !primary)
    ) {
      const expense = rows
        .slice()
        .sort(
          (a, b) =>
            b.amount - a.amount ||
            String(a.id || "").localeCompare(String(b.id || "")),
        )[0];
      slides.push(
        slide(
          "purchase",
          "Крупнейшая покупка",
          money(expense.amount),
          (expense.merchantName || expense.note || categoryOf(expense)) +
            " · " +
            label(expense.date),
          "Самая крупная запись за " +
            span(period) +
            ". По одной большой сумме нельзя определить назначение платежа.",
          period,
          {
            key: "purchase-" + period.from,
            expenseId: expense.id,
            sources: [
              sourceOption("Эта запись", period, { expenseId: expense.id }),
            ],
          },
        ),
      );
    }
    if (monthly) {
      const habit = merchantSlide(source, period);
      if (habit)
        slides.push({
          ...habit,
          key: "merchant-" + period.from + "-" + habit.merchantId,
        });
    }
    if (budget)
      slides.push(
        slide(
          "final",
          "Итог бюджета",
          money(limit - summary.total),
          "Остаток плана после записанных расходов",
          "Из плана " +
            money(limit) +
            " вычтены расходы " +
            money(summary.total) +
            ".",
          period,
          {
            key: "budget-" + period.from,
            action: monthly ? "plan" : "analytics",
          },
        ),
      );
    const maxSlides = monthly ? 12 : 6,
      limited = slides.slice(0, maxSlides);
    limited.forEach((item, position) => {
      if (!item.key)
        item.key = [
          item.kind,
          item.category || item.merchantId || item.expenseId || position,
          item.period?.from || period.from,
        ].join(":");
    });
    const pack = {
      id: mode + "-" + period.from,
      type: mode,
      published,
      title,
      preview: headline,
      period,
      slides: limited,
      primaryFingerprint: primary?.fingerprint || null,
      primaryEvidenceKey:
        primary?.evidenceKey || primary?.comparisonKey || null,
    };
    if (primary) {
      claims.push({
        published,
        fingerprint: primary.fingerprint,
        comparisonKey: primary.comparisonKey,
        evidenceKey: primary.evidenceKey,
        type: mode,
      });
      diagnostics.push({
        date: published,
        fingerprint: primary.fingerprint,
        reason: "selected-wrapped",
        competitor: primary.kind,
      });
    } else if (!compared?.quality || compared.quality !== "eligible") {
      diagnostics.push({
        date: published,
        fingerprint: null,
        reason: compared?.quality || "no-comparison-base",
        competitor: mode,
      });
    } else {
      diagnostics.push({
        date: published,
        fingerprint: null,
        reason: "no-material-comparison-insight",
        competitor: mode,
      });
    }
    return pack;
  }
  function candidateFromInsight(item, mode) {
    const effect =
        item.kind === "category-change"
          ? Math.abs(item.metrics.categoryDelta)
          : Math.abs(item.metrics.deltaTotal || 0);
    return {
      kind: item.kind,
      fingerprint: item.fingerprint,
      comparisonKey: item.comparisonKey,
      level: 2,
      effect,
      observations: item.currentCount || 0,
      stableKey: item.entityKey,
      metric: null,
      persistentType: "",
      evidenceKey: item.evidenceKey,
      render: () =>
        item.kind === "category-change"
          ? [insightSlide(item, mode), frequencySlide(item, mode)]
          : [insightSlide(item, mode)],
    };
  }
  function dailyCandidates(state, index, day) {
    const end = A.shift(day, -1),
      wide = { from: A.shift(end, -62), to: end },
      source = windowIndex(index, wide.from, end),
      candidates = [],
      allRecordedDates = new Set(source.expenses.map((e) => e.date));
    const currentMonth = monthKey(day),
      monthStart = currentMonth + "-01",
      monthEnd = A.range("month", day).to,
      monthPeriod = {
        from: monthStart,
        to: end >= monthStart ? end : monthStart,
      },
      budget = state.months[currentMonth]?.budget,
      remaining =
        day <= monthEnd ? A.length({ from: day, to: monthEnd }) : 0,
      recent28 = { from: A.shift(end, -27), to: end },
      continuous28 = Array.from({ length: 28 }, (_, i) =>
        A.shift(recent28.from, i),
      ).every((date) => allRecordedDates.has(date));
    if (
      budget > 0 &&
      remaining > 0 &&
      continuous28 &&
      covered(state, index.first, recent28, day) &&
      (end < monthStart || covered(state, index.first, monthPeriod, day))
    ) {
      const sample = A.daily(source, recent28, end).map((d) => d.amount),
        total = A.summarize(source, monthPeriod).total,
        balance = (q) =>
          budget - total - Math.round(A.quantile(sample, q) * remaining),
        medianBalance = balance(0.5);
      if (medianBalance < 0) {
        const low = balance(0.75),
          high = balance(0.25),
          render = () => [slide(
            "forecast",
            "По текущему темпу план будет превышен",
            money(low) + " … " + money(high),
            "Сценарный остаток бюджета на конец месяца",
            "Остаток считаем от плана " +
              money(budget) +
              " и расходов по " +
              label(end) +
              ". Диапазон для " +
              remaining +
              " оставшихся дней рассчитан по квартилям дневных сумм за " +
              span(recent28) +
              " (28 дней с записями). Предполагаем, что темп сохранится; это сценарий, а не обещание.",
            monthPeriod,
            {
              key: "forecast-" + monthKey(end) + "-" + day,
              sources: [sourceOption("Расходы этого месяца", monthPeriod)],
            },
          )];
        candidates.push({
          kind: "risk",
          fingerprint: fingerprint("risk", "monthly-budget", "down"),
          comparisonKey: JSON.stringify([recent28.from, recent28.to, day]),
          level: 3,
          effect: Math.abs(medianBalance),
          observations: 28,
          stableKey: "monthly-budget",
          metric: medianBalance,
          persistentType: "",
          evidenceKey: evidenceKeyFromIds(
            source.expenses
              .filter((e) => e.date >= recent28.from && e.date <= recent28.to)
              .map((e) => e.id),
          ),
          render,
        });
      }
    }
    const dayPeriod = { from: end, to: end },
      dayRows = A.operations(source, dayPeriod);
    if (dayRows.length) {
      const baseline = { from: A.shift(end, -28), to: A.shift(end, -1) };
      if (covered(state, index.first, baseline, day)) {
        const sample = A.daily(source, baseline, end)
            .filter((d) => allRecordedDates.has(d.date))
            .map((d) => d.amount),
          total = A.summarize(source, dayPeriod).total,
          median = A.quantile(sample, 0.5),
          mad = A.quantile(
            sample.map((value) => Math.abs(value - median)),
            0.5,
          );
        if (
          sample.length >= 14 &&
          total - median > Math.max(50000, 3 * mad, median * 0.5)
        ) {
          const render = () => [slide(
            "comparison",
            "День с необычно высокой суммой записей",
            money(total),
            "Обычно среди дней с записями — " +
              money(Math.round(median)) +
              " (" +
              sample.length +
              " дней в выборке)",
            "Сравнили " +
              label(end) +
              " с медианой по " +
              sample.length +
              " дням с записями за " +
              span(baseline) +
              ". Разница больше 500 ₽, половины медианы и трёх медианных абсолютных отклонений.",
            dayPeriod,
            {
              key: "spike-" + end,
              sources: [
                sourceOption("Этот день", dayPeriod),
                sourceOption("Базовый период", baseline),
              ],
            },
          )];
          candidates.push({
            kind: "spike",
            fingerprint: fingerprint("spike", "daily-total", "up"),
            comparisonKey: JSON.stringify([baseline.from, baseline.to, end]),
            level: 2,
            effect: total - median,
            observations: sample.length,
            stableKey: "daily-total",
            metric: total,
            persistentType: "",
            evidenceKey: evidenceKeyFromIds(
              source.expenses
                .filter((e) => e.date >= baseline.from && e.date <= end)
                .map((e) => e.id),
            ),
            render,
          });
        }
      }
    }
    const currentWeek = A.range("week", end),
      previousWeekAnchor = A.shift(currentWeek.from, -1);
    if (currentWeek.to === end && A.valid(previousWeekAnchor)) {
      const previousWeek = A.range("week", previousWeekAnchor),
        comparison = comparePeriods(
          state,
          index,
          currentWeek,
          previousWeek,
          "week",
          day,
        );
      const categories = comparison.insights.filter(
        (item) => item.kind === "category-change",
      );
      for (const item of sortedWrappedInsights(categories))
        candidates.push(candidateFromInsight(item, "week"));
    }
    const currentCalendarWeek = A.range("week", end),
      lastCompleteWeekEnd =
        currentCalendarWeek.to === end
          ? end
          : A.shift(currentCalendarWeek.from, -1),
      lastCompleteWeek = {
        from: A.shift(lastCompleteWeekEnd, -55),
        to: lastCompleteWeekEnd,
      };
    if (covered(state, index.first, lastCompleteWeek, day)) {
      const daily = A.daily(source, lastCompleteWeek, end),
        groups = Array.from({ length: 7 }, () => []);
      for (const item of daily)
        if (allRecordedDates.has(item.date) && item.amount > 0)
          groups[A.weekday(item.date)].push(item.amount);
      const usable = groups
        .map((values, weekday) => ({
          weekday,
          values,
          median: values.length ? A.quantile(values, 0.5) : null,
        }))
        .filter((item) => item.values.length >= 4);
      if (usable.length >= 3) {
        const sortedMedians = usable.map((item) => item.median),
          middle = A.quantile(sortedMedians, 0.5),
          maximum = Math.max(...sortedMedians),
          leaders = usable.filter((item) => item.median === maximum);
        if (
          leaders.length === 1 &&
          maximum - middle > 50000 &&
          maximum > middle * 1.5
        ) {
          const names = [
            "Понедельник",
            "Вторник",
            "Среда",
            "Четверг",
            "Пятница",
            "Суббота",
            "Воскресенье",
          ];
          const leader = leaders[0],
            render = () => [slide(
              "bars",
              names[leader.weekday] + " — суммы выше обычного",
              names[leader.weekday],
              "Медиана " +
                money(Math.round(leader.median)) +
                " среди " +
                leader.values.length +
                " дней с записями",
              "Сравнили восемь завершённых календарных недель " +
                span(lastCompleteWeek) +
                ". В расчёт вошли " +
                usable
                  .map(
                    (item) =>
                      names[item.weekday] + " (n=" + item.values.length + ")",
                  )
                  .join(", ") +
                ". Сравнение только среди дней, когда ты записывал расходы.",
              lastCompleteWeek,
              {
                key: "weekday-" + leader.weekday + "-" + day,
                sources: [sourceOption("Эти восемь недель", lastCompleteWeek)],
              },
            )];
          candidates.push({
            kind: "weekday",
            fingerprint: fingerprint("weekday", String(leader.weekday), "up"),
            comparisonKey: JSON.stringify([
              lastCompleteWeek.from,
              lastCompleteWeek.to,
            ]),
            level: 2,
            effect: maximum - middle,
            observations: leader.values.length,
            stableKey: String(leader.weekday),
            metric: null,
            persistentType: "",
            evidenceKey: evidenceKeyFromIds(
              source.expenses
                .filter(
                  (e) =>
                    e.date >= lastCompleteWeek.from &&
                    e.date <= lastCompleteWeek.to,
                )
                .map((e) => e.id),
            ),
            render,
          });
        }
      }
    }
    const recent = { from: A.shift(end, -13), to: end },
      previousRecent = {
        from: A.shift(recent.from, -14),
        to: A.shift(recent.from, -1),
      },
      recentDays = recordedDates(source, recent),
      previousRecentDays = recordedDates(source, previousRecent);
    if (
      covered(state, index.first, recent, day) &&
      covered(state, index.first, previousRecent, day) &&
      recentDays.length >= 3 &&
      previousRecentDays.length >= 3
    ) {
      const beforeRows = A.operations(source, previousRecent),
        currentRows = A.operations(source, recent),
        beforeTotal = beforeRows.reduce((sum, e) => sum + e.amount, 0),
        currentTotal = currentRows.reduce((sum, e) => sum + e.amount, 0),
        beforeCats = rowsByCategory(beforeRows),
        currentCats = rowsByCategory(currentRows),
        cats = [...new Set([...beforeCats.keys(), ...currentCats.keys()])].sort(
          (a, b) => a.localeCompare(b, "ru"),
        );
      if (beforeTotal > 0 && currentTotal > 0) {
        const shareChanges = cats
          .map((category) => {
            const previousShare = (beforeCats.get(category) || 0) / beforeTotal,
              previousAmount = beforeCats.get(category) || 0,
              currentAmount = currentCats.get(category) || 0,
              currentShare = currentAmount / currentTotal;
            return {
              category,
              previousShare,
              currentShare,
              previousAmount,
              currentAmount,
              delta: currentShare - previousShare,
              amount: currentAmount,
            };
          })
          .filter(
            (item) =>
              fractionDifferenceAtLeast(
                item.currentAmount,
                currentTotal,
                item.previousAmount,
                beforeTotal,
                5,
              ) && item.amount >= 50000,
          )
          .sort(
            (a, b) =>
              Math.abs(b.delta) - Math.abs(a.delta) ||
              a.category.localeCompare(b.category, "ru"),
          );
        for (const item of shareChanges) {
          const direction = sign(item.delta),
            render = () => [slide(
              "comparison",
              "Доля «" +
                item.category +
                "» " +
                (item.delta > 0 ? "выросла на " : "снизилась на ") +
                new Intl.NumberFormat("ru-RU", {
                  maximumFractionDigits: 1,
                }).format(Math.abs(item.delta) * 100) +
                " п.п.",
              item.category,
              pct(item.previousShare) +
                " → " +
                pct(item.currentShare) +
                " (" +
                (item.delta > 0 ? "+" : "−") +
                new Intl.NumberFormat("ru-RU", {
                  maximumFractionDigits: 1,
                }).format(Math.abs(item.delta) * 100) +
                " п.п.)",
              "Доля записанных расходов за " +
                span(previousRecent) +
                " и " +
                span(recent) +
                ". Выборка: " +
                previousRecentDays.length +
                " и " +
                recentDays.length +
                " дат с расходами. Доля рассчитана от суммы записей каждого окна.",
              recent,
              {
                key: "category-share-" + item.category + "-" + day,
                category: item.category,
                sources: [
                  sourceOption("Последние 14 дней", recent, {
                    category: item.category,
                  }),
                  sourceOption("Предыдущие 14 дней", previousRecent, {
                    category: item.category,
                  }),
                ],
              },
            )];
          candidates.push({
            kind: "category-share",
            fingerprint: fingerprint(
              "category-share",
              item.category,
              direction,
            ),
            comparisonKey: JSON.stringify([
              previousRecent.from,
              previousRecent.to,
              recent.from,
              recent.to,
            ]),
            level: 2,
            effect: Math.round(Math.abs(item.delta) * currentTotal),
            observations: currentRows.filter(
              (e) => categoryOf(e) === item.category,
            ).length,
            stableKey: item.category,
            metric: item.currentShare,
            persistentType: "share",
            metricNumerator: item.currentAmount,
            metricDenominator: currentTotal,
            evidenceKey: evidenceKeyFromIds(
              [...beforeRows, ...currentRows].map((e) => e.id),
            ),
            render,
          });
        }
      }
    }
    if (
      covered(state, index.first, recent, day) &&
      recentDays.length >= 3
    )
      for (const habit of merchantStats(source, recent)) {
        if (habit.count < 3 || habit.dates.size < 3) continue;
        const rows = A.operations(source, recent).filter(
            (e) => e.merchantId === habit.id,
          ),
          previousRows = A.operations(source, previousRecent).filter(
            (e) => e.merchantId === habit.id,
          ),
          previousCount = previousRows.length,
          count = habit.count,
          dateCount = habit.dates.size,
          total = habit.total,
          name = habit.name,
          direction = sign(count - previousCount),
          render = () => [
            slide(
              "ranking",
              "Покупки в «" + name + "» за две недели",
              count + " записей",
              money(total) + " на " + dateCount + " датах",
              "В магазине «" +
                name +
                "» записано " +
                count +
                " покупок; за предыдущие 14 дней — " +
                previousCount +
                ". Считаем записи, а не посещения.",
              recent,
              {
                key: "habit-" + habit.id + "-" + day,
                merchantId: habit.id,
                sources: [
                  sourceOption("Последние 14 дней", recent, {
                    merchantId: habit.id,
                  }),
                  sourceOption("Предыдущие 14 дней", previousRecent, {
                    merchantId: habit.id,
                  }),
                ],
              },
            ),
          ];
        candidates.push({
          kind: "merchant-habit",
          fingerprint: fingerprint("merchant-habit", habit.id, direction),
          comparisonKey: JSON.stringify([
            previousRecent.from,
            previousRecent.to,
            recent.from,
            recent.to,
          ]),
          level: 1,
          effect: count,
          secondary: total,
          observations: count,
          stableKey: habit.id,
          metric: count,
          persistentType: "count",
          evidenceKey: evidenceKeyFromIds(
            [...previousRows, ...rows].map((e) => e.id),
          ),
          render,
        });
      }
    return candidates.sort(
      (a, b) =>
        b.level - a.level ||
        b.effect - a.effect ||
        (b.secondary || 0) - (a.secondary || 0) ||
        b.observations - a.observations ||
        a.stableKey.localeCompare(b.stableKey, "ru"),
    );
  }
  function dayDifference(a, b) {
    return Math.abs(Math.round((A.date(a) - A.date(b)) / 86400000));
  }
  function sameClaim(candidate, claim) {
    const sameEvidence =
      candidate.evidenceKey &&
      claim.evidenceKey &&
      candidate.evidenceKey === claim.evidenceKey;
    return (
      claim.fingerprint === candidate.fingerprint &&
      (claim.comparisonKey === candidate.comparisonKey || sameEvidence)
    );
  }
  function repeatClaim(candidate, claim, published) {
    return (
      sameClaim(candidate, claim) &&
      dayDifference(claim.published, published) < 14
    );
  }
  function duplicateClaim(item, published, claims) {
    return claims.find((claim) => repeatClaim(item, claim, published));
  }
  function candidateDuplicate(candidate, published, claims) {
    return claims.find((claim) => repeatClaim(candidate, claim, published));
  }
  function indexBefore(index, before) {
    const rows = index.expenses;
    let low = 0,
      high = rows.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (rows[middle].date < before) low = middle + 1;
      else high = middle;
    }
    const expenses = rows.slice(0, low);
    return { expenses, first: expenses[0]?.date || null };
  }
  function build(state, cutoff, index = A.index(state)) {
    const packs = [],
      periods = new Map(),
      claims = [],
      diagnostics = [],
      lastDaily = new Map(),
      periodKeys = new Map();
    let nextDaily = "",
      suppressed = 0,
      deferred = 0;
    const rows = (index.expenses || [])
        .filter((expense) => expense.date < cutoff)
        .slice()
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) ||
            String(a.id || "").localeCompare(String(b.id || "")),
        ),
      fullIndex = { expenses: rows, first: rows[0]?.date || null };
    function periodEvent(published, mode, period) {
      if (!periods.has(published)) periods.set(published, []);
      if (!periodKeys.has(published)) periodKeys.set(published, new Set());
      const key = mode + "|" + period.from;
      if (periodKeys.get(published).has(key)) return;
      periodKeys.get(published).add(key);
      periods.get(published).push({ mode, period });
    }
    for (const expense of rows) {
      for (const mode of ["month", "week"]) {
        const period = A.range(mode, expense.date),
          published = A.shift(period.to, 1);
        if (period.to < cutoff) periodEvent(published, mode, period);
      }
    }
    const dates = [];
    if (fullIndex.first) {
      for (
        let published = A.shift(fullIndex.first, 1);
        published <= cutoff;
        published = A.shift(published, 1)
      )
        dates.push(published);
    }
    const dailyDates = new Set(dates);
    const publicationDates = [...new Set([...dates, ...periods.keys()])].sort(
      (a, b) => a.localeCompare(b),
    );
    for (const published of publicationDates) {
      const snapshot = indexBefore(fullIndex, published),
        editions = (periods.get(published) || []).sort(
          (a, b) => (a.mode === "month" ? 0 : 1) - (b.mode === "month" ? 0 : 1),
        );
      for (const edition of editions) {
        const pack = wrapped(
          state,
          snapshot,
          edition.mode,
          edition.period,
          published,
          claims,
          diagnostics,
        );
        if (pack) packs.push(pack);
      }
      if (!dailyDates.has(published)) continue;
      const candidates = dailyCandidates(state, snapshot, published);
      let chosen = null,
        chosenIndex = -1;
      for (
        let candidateIndex = 0;
        candidateIndex < candidates.length;
        candidateIndex++
      ) {
        const candidate = candidates[candidateIndex];
        let reason = "";
        if (published < nextDaily) reason = "daily-cadence-three-days";
        else if (candidateDuplicate(candidate, published, claims))
          reason = "same-thesis-and-evidence-within-14-days";
        else {
          const last = lastDaily.get(candidate.fingerprint);
          if (last && published < A.shift(last.date, 14))
            reason = "fingerprint-cooldown-14-days";
          else if (
            last?.persistentType === "count" &&
            candidate.persistentType === "count" &&
            Math.abs(candidate.metric - last.metric) < 2
          )
            reason = "habit-change-under-two-purchases";
          else if (
            last?.persistentType === "share" &&
            candidate.persistentType === "share" &&
            !fractionDifferenceAtLeast(
              candidate.metricNumerator,
              candidate.metricDenominator,
              last.metricNumerator,
              last.metricDenominator,
              5,
            )
          )
            reason = "category-share-change-under-five-points";
        }
        if (reason) {
          if (
            reason === "same-thesis-and-evidence-within-14-days" ||
            reason === "fingerprint-cooldown-14-days" ||
            reason === "habit-change-under-two-purchases" ||
            reason === "category-share-change-under-five-points"
          )
            suppressed++;
          else deferred++;
          diagnostics.push({
            date: published,
            fingerprint: candidate.fingerprint,
            reason,
            competitor: candidate.kind,
          });
          continue;
        }
        chosen = candidate;
        chosenIndex = candidateIndex;
        break;
      }
      if (!chosen) continue;
      const slides = chosen.render(),
        title = slides[0].title,
        pack = {
          id: "daily-" + published,
          type: "daily",
          published,
          title,
          preview: title + " · " + slides[0].value,
          period: slides[0].period,
          slides,
          primaryFingerprint: chosen.fingerprint,
          primaryEvidenceKey: chosen.evidenceKey || chosen.comparisonKey,
        };
      pack.slides.forEach((item, position) => {
        if (!item.key)
          item.key = "daily-" + chosen.fingerprint + "-" + position;
      });
      packs.push(pack);
      claims.push({
        published,
        fingerprint: chosen.fingerprint,
        comparisonKey: chosen.comparisonKey,
        evidenceKey: chosen.evidenceKey,
        type: "daily",
      });
      lastDaily.set(chosen.fingerprint, {
        date: published,
        metric: chosen.metric,
        metricNumerator: chosen.metricNumerator,
        metricDenominator: chosen.metricDenominator,
        persistentType: chosen.persistentType,
      });
      nextDaily = A.shift(published, 3);
      diagnostics.push({
        date: published,
        fingerprint: chosen.fingerprint,
        reason: "selected-daily",
        competitor: chosen.kind,
      });
      for (const candidate of candidates.slice(chosenIndex + 1)) {
        diagnostics.push({
          date: published,
          fingerprint: candidate.fingerprint,
          reason: "yielded-to-higher-ranked-daily-candidate",
          competitor: candidate.kind,
        });
      }
    }
    const priority = { month: 0, week: 1, daily: 2 };
    packs.sort(
      (a, b) =>
        b.published.localeCompare(a.published) ||
        priority[a.type] - priority[b.type],
    );
    return { packs, suppressed, deferred, diagnostics };
  }
  const publicApi = {
    build,
    publicationDay,
    weekLimit,
    span,
    label,
    comparePeriods,
  };
  root.FinancialStories = publicApi;
  if (typeof module !== "undefined")
    module.exports = { ...publicApi, __test: { sameClaim, repeatClaim } };
})(globalThis);
