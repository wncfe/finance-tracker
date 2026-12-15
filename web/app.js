"use strict";
const $ = (id) => document.getElementById(id),
  baseCats = CategoryData.baseCats,
  iconNames = [
    "burger",
    "utensils",
    "coffee",
    "bus",
    "bus",
    "car",
    "house",
    "heart-pulse",
    "shopping-bag",
    "shirt",
    "sparkles",
    "dumbbell",
    "baby",
    "gift",
    "book",
    "phone",
    "monitor",
    "plane",
    "clapperboard",
    "wallet",
    "shopping-basket",
    "coffee",
  ];
let cats = [...baseCats];
const categoryColors = [
  "#ce7044", "#ae674d", "#a76b39", "#567fa0", "#477694", "#5571a2",
  "#427a64", "#a75666", "#8461a3", "#775798", "#a85b88", "#42766e",
  "#a06658", "#9063a9", "#8a7844", "#526d8b", "#615faa", "#35818a",
  "#b45d86", "#537787", "#56844e", "#895e3f",
];
const customCategoryIcons = [
  "wallet", "sparkles", "shopping-bag", "house", "gift", "coffee",
  "book", "monitor", "shirt", "burger", "car", "plane", "phone",
  "heart-pulse", "dumbbell", "baby", "clapperboard", "utensils",
];
const categoryIndex = (category) =>
  baseCats.indexOf(CategoryUtils.canonical(category));
function customCategoryIndex(category) {
  let hash = 0;
  for (const char of category)
    hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return hash;
}
const categoryIcon = (category) => {
  const index = categoryIndex(category);
  return index >= 0 && index < iconNames.length
    ? iconNames[index]
    : customCategoryIcons[customCategoryIndex(category) % customCategoryIcons.length];
};
const categoryColor = (category) => {
  const index = categoryIndex(category);
  return index >= 0 && index < categoryColors.length
    ? categoryColors[index]
    : categoryColors[customCategoryIndex(category) % categoryColors.length];
};
const icon = (name) =>
  `<img class="svgicon" src="/icons/${name}.svg" alt="" aria-hidden="true">`;
const money = (n) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: n % 100 ? 2 : 0,
  }).format(n / 100);
const moneyWholeRubles = (n) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    maximumFractionDigits: 0,
  }).format(Math.round(n / 100));
let overviewRemainders = null;
function updateOverviewRemainders() {
  if (!overviewRemainders) return;
  const compact =
    window.matchMedia("(max-width: 680px)").matches &&
    $("dashboard").dataset.view === "overview";
  for (const [id, value, label] of [
    ["balance", overviewRemainders.month, "месяца"],
    ["weekBalance", overviewRemainders.week, "недели"],
  ]) {
    const element = $(id);
    const exact = money(value);
    const display = compact ? moneyWholeRubles(value) : exact;
    element.textContent = display;
    if (compact) {
      const length = Array.from(display).length;
      const base = id === "balance"
        ? Math.min(56, Math.max(34, window.innerWidth * 0.13))
        : 20;
      const shrinkPerExtra = id === "balance" ? 2.5 : 1;
      const minSize = id === "balance" ? 22 : 18;
      const size = Math.max(minSize, base - Math.max(0, length - 8) * shrinkPerExtra);
      element.style.setProperty("--overview-remainder-size", `${size}px`);
      element.setAttribute("aria-label", `Точный остаток ${label}: ${exact}`);
      element.title = `Точное значение: ${exact}`;
    } else {
      element.style.removeProperty("--overview-remainder-size");
      element.removeAttribute("aria-label");
      element.removeAttribute("title");
    }
  }
}
document.addEventListener("finance-navigation", updateOverviewRemainders);
document.addEventListener("finance-viewport-change", updateOverviewRemainders);
window.addEventListener("resize", updateOverviewRemainders, { passive: true });
const signedRubles = (n) =>
  `${n > 0 ? "+" : n < 0 ? "−" : ""}${money(Math.abs(n))}`;
const monthWithDay = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
let storyTimeZone = "Asia/Yekaterinburg";
let serverToday = ExpenseAnalytics.todayAt();
const todayDate = () => serverToday;
let selected = serverToday.slice(0, 7),
  state = { months: {} },
  revision = 0,
  week = 0,
  busy = false,
  accountLogin = "";
function categoryOptions() {
  return CategoryUtils.rank(cats, state);
}
function refreshCategories() {
  cats = [
    ...baseCats,
    ...(state.userCategories || []).map((item) => item.name),
  ];
}
function merchantDetails(id) {
  return id
    ? MerchantDictionary.all(state.merchants || [], true).find(
        (merchant) => merchant.id === id,
      )
    : null;
}
function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => ($("toast").hidden = true), 6000);
}
async function api(path, data) {
  const r = await fetch("/api/" + path, {
    method: data ? "POST" : "GET",
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await r.json();
  if (result.timeZone) storyTimeZone = result.timeZone;
  if (result.today) serverToday = result.today;
  if (!r.ok) {
    if (r.status === 401) {
      StoriesView.reset();
      $("sessionLoading").hidden = true;
      $("auth").hidden = false;
      $("dashboard").hidden = true;
      $("logout").hidden = true;
      if ($("weekdialog").open) $("weekdialog").close();
      if ($("quickdialog").open) $("quickdialog").close();
      if ($("categoryEditor").open) $("categoryEditor").close();
      for (const id of [
        "expenseDetails",
        "historyRemainderDialog",
        "analysisDetails",
        "reportDialog",
        "integrationPanel",
      ])
        if ($(id).open) $(id).close();
    }
    const error = Error(result.error);
    error.status = r.status;
    throw error;
  }
  return result;
}
function calendar(key) {
  const [y, m] = key.split("-").map(Number),
    end = new Date(y, m, 0).getDate(),
    ws = [];
  for (let start = 1; start <= end;) {
    let stop = Math.min(
      end,
      start + 6 - ((new Date(y, m - 1, start).getDay() + 6) % 7),
    );
    ws.push({
      start,
      end: stop,
      days: stop - start + 1,
      limit: 0,
      closed: false,
    });
    start = stop + 1;
  }
  if (ws[0].days <= 2) {
    const first = ws.shift();
    ws[0].start = first.start;
    ws[0].days += first.days;
  }
  if (ws.at(-1).days <= 2) {
    const last = ws.pop();
    ws.at(-1).end = last.end;
    ws.at(-1).days += last.days;
  }
  return ws;
}
function current() {
  return (
    state.months[selected] || {
      budget: 0,
      weeks: calendar(selected),
      expenses: [],
    }
  );
}
const spent = (m, i) =>
  m.expenses
    .filter((e) => i === undefined || e.week === i)
    .reduce((s, e) => s + (e.refunded ? 0 : e.amount), 0);
function expenseDate(value, today, yesterday) {
  if (value === today) return "Сегодня";
  if (value === yesterday) return "Вчера";
  return ExpenseAnalytics.date(value)
    .toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "long",
      timeZone: "UTC",
      ...(value.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}),
    })
    .replace(" г.", "");
}
function expenseTitle(expense, merchant) {
  return expense.merchantId
    ? merchant || "Магазин"
    : expense.note || expense.category;
}
function sumExpenses(expenses) {
  return expenses.reduce((total, expense) => total + (expense.refunded ? 0 : expense.amount), 0);
}
function renderEntries(container, expenses, heading = "") {
  if (!expenses.length) {
    container.innerHTML = heading + '<p class="muted">Пока нет трат</p>';
    return;
  }
  const today = todayDate(),
    yesterday = ExpenseAnalytics.shift(today, -1);
  const merchants = new Map(
    MerchantDictionary.all(state.merchants, true).map((m) => [m.id, m.name]),
  );
  const groups = new Map();
  for (const expense of expenses) {
    if (!groups.has(expense.date)) groups.set(expense.date, []);
    groups.get(expense.date).push(expense);
  }
  const rowsByDay = [...groups.keys()]
    .sort((a, b) => b.localeCompare(a))
    .map((day) => {
      const items = groups.get(day),
        total = money(sumExpenses(items));
      const rows = items.map((expense) => {
        const iconName = categoryIcon(expense.category);
        const title = expenseTitle(expense, merchants.get(expense.merchantId));
        return `<button type="button" class="entry" data-expense-id="${esc(expense.id)}" data-month="${esc(day.slice(0, 7))}" aria-haspopup="dialog" aria-controls="expenseDetails">
          <span class="icon" data-icon="${iconName}" data-entry-color="${categoryColor(expense.category)}" aria-hidden="true">${icon(iconName)}</span>
          <span class="description"><span class="expense-title">${esc(title)}</span><small>${esc(expense.category)}${expense.refunded ? " · Возврат" : ""}</small></span>
          <strong>${expense.refunded ? "<s>" + money(expense.amount) + "</s>" : money(expense.amount)}</strong>
        </button>`;
      });
      return `<section class="entry-group">
        <h3 class="entry-date"><time datetime="${esc(day)}">${esc(expenseDate(day, today, yesterday))}</time><span class="entry-day-total" aria-label="Траты за день: ${total}">${total}</span></h3>
        ${rows.join("")}
      </section>`;
    })
    .join("");
  container.innerHTML = heading + rowsByDay;
  for (const entryIcon of container.querySelectorAll("[data-entry-color]"))
    entryIcon.style.setProperty("--category-color", entryIcon.dataset.entryColor);
}
function render() {
  refreshCategories();
  const m = current(),
    effective = m.budget,
    total = spent(m);
  $("title").textContent = new Date(selected + "-01T12:00:00")
    .toLocaleDateString("ru-RU", { month: "long", year: "numeric" })
    .replace(" г.", "");
  $("month").value = selected;
  overviewRemainders = { month: effective - total, week: 0 };
  $("total").textContent = money(effective);
  $("spent").textContent = money(total);
  const today = todayDate(),
    currentWeekIndex = selected === today.slice(0, 7)
      ? m.weeks.findIndex((w) => w.start <= Number(today.slice(8)) && w.end >= Number(today.slice(8)))
      : selected < today.slice(0, 7)
        ? m.weeks.length - 1
        : 0,
    safeWeekIndex = Math.max(0, currentWeekIndex),
    currentPeriod = m.weeks[safeWeekIndex],
    weekSpent = spent(m, safeWeekIndex),
    weekLeft = currentPeriod.limit - weekSpent,
    currentWeekStart = `${selected}-${String(currentPeriod.start).padStart(2, "0")}`,
    currentWeekEnd = `${selected}-${String(currentPeriod.end).padStart(2, "0")}`,
    monthDays = new Date(Number(selected.slice(0, 4)), Number(selected.slice(5, 7)), 0).getDate(),
    monthPeriod = { from: `${selected}-01`, to: `${selected}-${String(monthDays).padStart(2, "0")}`, limit: effective, spent: total },
    budgetSource = ExpenseAnalytics.index(state),
    weekSmart = ExpenseAnalytics.smartBudget(budgetSource, { from: currentWeekStart, to: currentWeekEnd, limit: currentPeriod.limit, spent: weekSpent, closed: currentPeriod.closed }, today),
    monthSmart = ExpenseAnalytics.smartBudget(budgetSource, monthPeriod, today);
  overviewRemainders.week = weekLeft;
  updateOverviewRemainders();
  $("weekLimit").textContent = money(currentPeriod.limit);
  $("weekSpent").textContent = money(weekSpent);
  $("weekProgress").style.width = `${currentPeriod.limit ? Math.min(100, Math.max(0, weekSpent / currentPeriod.limit * 100)) : 0}%`;
  $("monthProgress").style.width = `${effective ? Math.min(100, Math.max(0, total / effective * 100)) : 0}%`;
  const setForecast = (id, result) => {
    const el = $(id);
    el.querySelector("strong").textContent = result.status === "forecast"
      ? signedRubles(result.forecast)
      : { closed: "Неделя закрыта", actual: "Период завершён", insufficient: "Недостаточно истории" }[result.status];
    el.querySelector("strong").classList.toggle("negative", result.status === "forecast" && result.forecast < 0);
  };
  setForecast("weekForecast", weekSmart);
  setForecast("monthForecast", monthSmart);
  $("budget").value = m.budget / 100;
  const monthName = monthWithDay
    .formatToParts(new Date(selected + "-01T12:00:00"))
    .find(({ type }) => type === "month").value;
  $("weeksTitle").textContent = `Недели ${monthName}`;
  $("openOverviewWeek").onclick = () => openWeek(safeWeekIndex);
  renderWeekInsights(currentPeriod, currentWeekStart, currentWeekEnd, monthName, today, weekSmart);
  $("weeks").innerHTML = m.weeks
    .map((w, i) => {
      const weekTotal = spent(m, i);
      const left = w.limit - weekTotal;
      const dates = w.start === w.end ? w.start : `${w.start}–${w.end}`;
      const isCurrent = selected === today.slice(0, 7) && i === currentWeekIndex;
      const status = w.closed ? "Закрытая неделя" : isCurrent ? "Текущая неделя" : `Неделя ${i + 1}`;
      const progress = w.limit > 0
        ? Math.min(100, Math.max(0, (weekTotal / w.limit) * 100))
        : Number(weekTotal > 0) * 100;
      const displayBalance = signedRubles(left);
      const label = `${status}, ${dates} ${monthName}. Осталось ${money(left)}. Потрачено ${money(weekTotal)} из ${money(w.limit)}`;
      return `<button type="button" class="week-row${isCurrent ? " is-current" : ""}${left < 0 ? " is-over-budget" : ""}"
        data-week="${i}" aria-label="${esc(label)}"${isCurrent ? ' aria-current="date"' : ""}>
        <span class="week-row-date">${dates}</span>
        <progress max="100" value="${progress}" aria-hidden="true"></progress>
        <span class="week-row-balance">${displayBalance}</span>
      </button>`;
    })
    .join("");
  StoriesView.render(budgetSource);
  ExpenseHistoryView.render();
}
const weekdays = ["Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота", "Воскресенье"];
function renderWeekInsights(period, from, to, monthName, today, budget) {
  const isPast = to < today;
  const isFuture = from > today;
  const canSpend = !period.closed && !isPast && !isFuture;
  const remaining = budget.remainingDays;
  const dates = period.start === period.end ? period.start : `${period.start}–${period.end}`;
  $("dailyBudget").textContent = canSpend ? money(budget.perDay) : "—";
  $("dailyBudgetNote").textContent = period.closed
    ? "Неделя закрыта"
    : isPast ? "Неделя завершилась"
    : isFuture ? "Неделя ещё не началась"
    : "Чтобы уложиться в бюджет недели";
  $("weekCalendarHeading").textContent = isPast ? "Прошедшая неделя" : isFuture ? "Будущая неделя" : "Текущая неделя";
  $("weekCalendarDates").textContent = `${dates} ${monthName}`;
  $("weekCalendarNote").textContent = canSpend
    ? `Осталось ${remaining} ${remaining === 1 ? "день" : remaining <= 4 ? "дня" : "дней"}`
    : $("dailyBudgetNote").textContent;
  $("weekCalendarDays").innerHTML = Array.from({ length: period.end - period.start + 1 }, (_, i) => {
    const date = ExpenseAnalytics.shift(from, i);
    const label = weekdays[ExpenseAnalytics.weekday(date)];
    return `<li${date < today ? ' class="is-elapsed"' : ""}${date === today ? ' aria-current="date"' : ""}><time datetime="${date}" aria-label="${label}, ${period.start + i} ${monthName}">${label[0]}</time></li>`;
  }).join("");
}
$("settingsOpen").addEventListener("click", () =>
  window.financeNavigate("budget"),
);
function renderWeek() {
  const m = current(),
    w = m.weeks[week],
    firstOpen = m.weeks.findIndex((item) => !item.closed),
    blocked = !w.closed && week > firstOpen;
  $("weektitle").textContent =
    `Неделя ${week + 1}${w.closed ? " · закрыта" : ""}`;
  $("weekdates").textContent = `${w.start}–${w.end} / ${selected}`;
  const weekTotal = spent(m, week);
  const left = w.limit - weekTotal;
  $("weekDetailLimit").textContent = money(w.limit);
  $("weekDetailSpent").textContent = money(weekTotal);
  $("weekDetailBalance").textContent = money(left);
  $("weekDetailBalance").classList.toggle("negative", left < 0);
  const firstDate = `${selected}-${String(w.start).padStart(2, "0")}`;
  $("weekAddExpense").hidden = w.closed || firstDate > todayDate();
  $("weekeditable").hidden = w.closed;
  $("limit").value = w.limit / 100;
  $("closeform").hidden = blocked;
  $("weekCloseAction").setAttribute("aria-disabled", String(blocked));
  if (blocked) $("weekCloseSection").open = false;
  $("closenote").hidden = !blocked;
  $("closenote").textContent = blocked
    ? `Сначала закройте неделю ${firstOpen + 1}.`
    : "";
}
async function mutate(action) {
  if (busy) return false;
  busy = true;
  document.dispatchEvent(new CustomEvent("finance-saving", { detail: true }));
  const buttonStates = new Map(
    [...document.querySelectorAll("button")].map((b) => [b, b.disabled]),
  );
  buttonStates.forEach((_, b) => (b.disabled = true));
  $("saveStatus").textContent = "Сохраняем…";
  try {
    const { result, recoveredOther } = await sendPendingOperation(
      api,
      revision,
      {
        month: selected,
        week,
        ...action,
      },
      sessionStorage,
      "pending-operation:" + accountLogin,
    );
    state = result.state;
    revision = result.revision;
    render();
    if ($("weekdialog").open) renderWeek();
    $("saveStatus").textContent = "Все изменения сохранены на сервере";
    if (recoveredOther) {
      toast(
        "Предыдущее изменение подтверждено. Проверьте данные и повторите новое действие.",
      );
      return false;
    }
    return true;
  } catch (e) {
    if (e.uncertain || e.status === 409) {
      try {
        const latest = await api("state");
        state = latest.state;
        revision = latest.revision;
        render();
        if ($("weekdialog").open) renderWeek();
      } catch {}
    }
    const message = e.uncertain
      ? "Не удалось подтвердить результат операции. Проверьте список трат перед повтором."
      : e.message;
    toast(message);
    $("saveStatus").textContent = e.uncertain
      ? "Результат сохранения требует проверки"
      : "Изменение не сохранено";
    return false;
  } finally {
    busy = false;
    document.dispatchEvent(
      new CustomEvent("finance-saving", { detail: false }),
    );
    buttonStates.forEach((disabled, b) => {
      if (b.isConnected) b.disabled = disabled;
    });
  }
}
async function load() {
  const loading = $("dashboard").hidden && $("auth").hidden;
  if (loading) {
    $("sessionLoading").hidden = false;
    $("sessionLoading").setAttribute("aria-busy", "true");
    $("sessionStatus").textContent = "Загружаем ваш бюджет…";
    $("sessionRetry").hidden = true;
  }
  try {
    await MerchantDictionary.loadDefaults();
    const result = await api("state");
    accountLogin = result.login;
    state = result.state;
    revision = result.revision;
    $("sessionLoading").hidden = true;
    $("auth").hidden = true;
    $("dashboard").hidden = false;
    $("logout").hidden = false;
    render();
  } catch (e) {
    if (loading && e.status !== 401) {
      $("sessionStatus").textContent =
        "Не удалось загрузить бюджет. Проверьте подключение и попробуйте снова.";
      $("sessionRetry").hidden = false;
    }
    if (e.message !== "Войдите в аккаунт") toast(e.message);
  } finally {
    $("sessionLoading").setAttribute("aria-busy", "false");
  }
}
$("sessionRetry").onclick = () => load();
async function auth(register) {
  if (busy) return;
  const form = $("authform");
  if (!form.reportValidity()) return;
  busy = true;
  try {
    await api(register ? "register" : "login", {
      login: form.elements.login.value,
      password: form.elements.password.value,
      invite: form.elements.invite.value,
    });
    form.elements.password.value = "";
    await load();
  } catch (e) {
    toast(e.message);
  } finally {
    busy = false;
  }
}
$("authform").onsubmit = (e) => {
  e.preventDefault();
  auth(false);
};
$("register").onclick = () => auth(true);
$("logout").onclick = async () => {
  try {
    await api("logout", {});
    state = { months: {} };
    await load();
  } catch (e) {
    toast(e.message);
  }
};
function select(key) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$|^2100-(0[1-9]|1[0-2])$/.test(key)) return;
  selected = key;
  ExpenseHistoryView.reset();
  render();
}
$("month").onchange = (e) => select(e.target.value);
for (const [id, n] of [
  ["prev", -1],
  ["next", 1],
])
  $(id).onclick = () => {
    const d = new Date(selected + "-01T12:00:00");
    d.setMonth(d.getMonth() + n);
    select(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
$("weeks").onclick = (e) => {
  const b = e.target.closest("[data-week]");
  if (b) openWeek(Number(b.dataset.week));
};
function openWeek(index) {
  week = index;
  for (const section of $("weekeditable").querySelectorAll("details"))
    section.open = false;
  renderWeek();
  $("weekdialog").showModal();
}
$("dismiss").onclick = () => $("weekdialog").close();
$("weekAddExpense").onclick = () => {
  const w = current().weeks[week],
    firstDate = `${selected}-${String(w.start).padStart(2, "0")}`,
    lastDate = `${selected}-${String(w.end).padStart(2, "0")}`,
    today = todayDate(),
    date = firstDate <= today && today <= lastDate ? today : firstDate;
  $("weekdialog").close();
  document.dispatchEvent(
    new CustomEvent("finance-open-quick-add", { detail: { date } }),
  );
};
$("weekCloseAction").onclick = (event) => {
  if ($("closeform").hidden) event.preventDefault();
};
const cents = (v) => Math.round(Number(v) * 100);
for (const [form, type, input] of [
  ["budgetform", "budget", "budget"],
  ["limitform", "limit", "limit"],
])
  $(form).onsubmit = (e) => {
    e.preventDefault();
    mutate({ type, amount: cents($(input).value) });
  };
$("closeform").onsubmit = async (e) => {
  e.preventDefault();
  if (await mutate({ type: "close", mode: $("closemode").value }))
    toast("Неделя закрыта");
};

ExpenseHistoryView.init();
load();

fetch("/api/config")
  .then((r) => (r.ok ? r.json() : {}))
  .then((c) => {
    $("inviteLabel").hidden = !c.invitationRequired;
  })
  .catch(() => {});

// Refresh date on wake and across Yekaterinburg midnight, using the server clock.
async function refreshToday() {
  if (document.hidden || $("dashboard").hidden || busy) return;
  const before = todayDate();
  try {
    await api("config");
    StoriesView.render();
    if (before !== todayDate()) {
      render();
      document.dispatchEvent(new Event("finance-date-change"));
    }
  } catch {
    /* Retry on the next wake/tick; writes still validate on the server. */
  }
}
document.addEventListener("visibilitychange", refreshToday);
window.addEventListener("focus", refreshToday);
setInterval(refreshToday, 60000);
