import merchantDefaults from "../web/merchants.json" with { type: "json" };

export const categories = [
  "Фастфуд",
  "Рестораны",
  "Кофейни",
  "Транспорт",
  "Общественный транспорт",
  "Такси",
  "Дом",
  "Здоровье",
  "Покупки",
  "Одежда и обувь",
  "Красота",
  "Спорт",
  "Дети",
  "Подарки и творчество",
  "Книги и образование",
  "Связь и интернет",
  "Подписки и цифровые сервисы",
  "Путешествия",
  "Развлечения",
  "Другое",
  "Супермаркеты",
  "Кафе",
];
const categoryKey = (value) =>
  String(value || "")
    .normalize("NFKC")
    .toLocaleLowerCase("ru-RU")
    .replace(/ё/g, "е")
    .replace(/\s+/g, " ")
    .trim();
const availableCategories = (state) => [
  ...categories,
  ...(state.userCategories || []).map((item) => item.name),
];
const merchantFor = (state, id) =>
  (state.merchants || []).find((item) => item.id === id) ||
  merchantDefaults.find((item) => item.id === id);
function check(ok, message = "Некорректные данные") {
  if (!ok) throw Error(message);
}
export function amount(n, positive = false) {
  check(
    Number.isSafeInteger(n) && n >= (positive ? 1 : 0) && n <= 1e10,
    "Некорректная сумма",
  );
  return n;
}
export function weeks(key) {
  check(
    typeof key === "string" && /^(20\d\d|2100)-(0[1-9]|1[0-2])$/.test(key),
    "Некорректный месяц",
  );
  const [y, m] = key.split("-").map(Number),
    days = new Date(Date.UTC(y, m, 0)).getUTCDate(),
    result = [];
  for (let start = 1; start <= days;) {
    const end = Math.min(
      days,
      start + 6 - ((new Date(Date.UTC(y, m - 1, start)).getUTCDay() + 6) % 7),
    );
    result.push({ start, end, days: end - start + 1 });
    start = end + 1;
  }
  if (result[0].days <= 2) {
    const first = result.shift();
    result[0].start = first.start;
    result[0].days += first.days;
  }
  if (result.at(-1).days <= 2) {
    const last = result.pop();
    result.at(-1).end = last.end;
    result.at(-1).days += last.days;
  }
  return result;
}
export function allocate(total, weights) {
  check(total >= 0, "Бюджета недостаточно для сохранения закрытых лимитов");
  if (!weights.length) {
    check(total === 0, "Нет открытых недель для перераспределения");
    return [];
  }
  const sum = weights.reduce((a, b) => a + b, 0);
  let used = 0,
    cumulative = 0;
  return weights.map((w) => {
    cumulative += w;
    const target = Math.floor((total * cumulative) / sum),
      value = target - used;
    used = target;
    return value;
  });
}
function rebalance(m, ids, total) {
  allocate(
    total,
    ids.map((i) => m.weeks[i].days),
  ).forEach((n, j) => (m.weeks[ids[j]].limit = n));
}
function ensure(state, key) {
  weeks(key);
  return (state.months[key] ??= {
    budget: 0,
    weeks: weeks(key).map((w) => ({ ...w, limit: 0, closed: false })),
    expenses: [],
  });
}
export const spent = (m, i) =>
  m.expenses
    .filter((e) => i === undefined || e.week === i)
    .reduce((s, e) => s + (e.refunded ? 0 : e.amount), 0);
const openWeeks = (m) => m.weeks.flatMap((w, i) => (w.closed ? [] : [i]));

export function reconcileBudgets(state) {
  for (const m of Object.values(state.months)) {
    const open = openWeeks(m);
    if (!open.length) continue;
    let reserved = 0;
    m.weeks.forEach((w, i) => {
      if (!w.closed) return;
      w.settled = spent(m, i);
      reserved += w.settled;
    });
    const allocated = open.reduce((sum, i) => sum + m.weeks[i].limit, 0);
    const adjustment = Math.max(0, m.budget - reserved) - allocated;
    if (adjustment > 0) {
      const shares = allocate(
        adjustment,
        open.map(() => 1),
      );
      open.forEach((i, j) => (m.weeks[i].limit += shares[j]));
    } else if (adjustment < 0) {
      // Old records lack the closing mode. Split the debit across open weeks,
      // capping smaller limits first so every week's limit stays nonnegative.
      const byLimit = open
        .map((i) => m.weeks[i])
        .sort((a, b) => a.limit - b.limit);
      let deficit = -adjustment;
      byLimit.forEach((w, i) => {
        const take = Math.min(
          w.limit,
          Math.floor(deficit / (byLimit.length - i)),
        );
        w.limit -= take;
        deficit -= take;
      });
    }
  }
  return state;
}
function validDate(value, key, w) {
  check(
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value),
    "Некорректная дата",
  );
  const d = new Date(value + "T12:00:00Z");
  check(
    !isNaN(d) &&
      d.toISOString().slice(0, 10) === value &&
      value.slice(0, 7) === key &&
      d.getUTCDate() >= w.start &&
      d.getUTCDate() <= w.end,
    "Дата должна попадать в выбранную неделю",
  );
}
function redistribute(m) {
  const available = m.budget;
  const ids = openWeeks(m);
  if (ids.length) {
    const reserved = m.weeks
      .filter((w) => w.closed)
      .reduce((sum, w) => sum + w.settled, 0);
    rebalance(m, ids, available - reserved);
  } else {
    const reserved = m.weeks
      .slice(0, -1)
      .reduce((sum, _, i) => sum + spent(m, i), 0);
    check(available >= reserved, "Бюджета недостаточно для закрытых недель");
    m.weeks.at(-1).limit = available - reserved;
    delete m.weeks.at(-1).settled;
  }
}

export function todayAt(instant = new Date()) {
  return new Date(instant.getTime() + 5 * 3600000).toISOString().slice(0, 10);
}
export function apply(original, action, today = todayAt()) {
  return applyAction(
    reconcileBudgets(structuredClone(original)),
    action,
    today,
  );
}

function applyAction(state, action, today) {
  if (action.type === "transfer")
    throw Error("Переносы между месяцами больше не поддерживаются");
  if (action.type === "category_save") {
    const item = action.category;
    check(
      item && typeof item === "object" && !Array.isArray(item),
      "Некорректная категория",
    );
    check(
      Object.keys(item).every((key) => ["id", "name"].includes(key)),
      "Некорректная категория",
    );
    check(
      typeof item.id === "string" && /^uc-[0-9a-f]{32}$/.test(item.id),
      "Некорректный идентификатор категории",
    );
    check(
      typeof item.name === "string" &&
        item.name.trim().length > 0 &&
        item.name.trim().length <= 60,
      "Название категории: от 1 до 60 символов",
    );
    const known = availableCategories(state);
    check(
      !(state.userCategories || []).some((c) => c.id === item.id),
      "Некорректный идентификатор категории",
    );
    check(
      !known.some((name) => categoryKey(name) === categoryKey(item.name)),
      "Такая категория уже существует",
    );
    state.userCategories = [
      ...(state.userCategories || []),
      {
        id: item.id,
        name: item.name.trim(),
      },
    ].sort((a, b) => a.id.localeCompare(b.id));
    return state;
  }
  if (action.type === "merchant_save") {
    const item = action.merchant;
    check(
      item && typeof item === "object" && !Array.isArray(item),
      "Некорректный магазин",
    );
    check(
      Object.keys(item).every((key) =>
        ["id", "name", "aliases", "category", "hidden"].includes(key),
      ),
      "Некорректный магазин",
    );
    check(
      typeof item.id === "string" &&
        (merchantDefaults.some((m) => m.id === item.id) ||
          /^c-[0-9a-f]{32}$/.test(item.id)),
      "Некорректный идентификатор магазина",
    );
    check(
      typeof item.name === "string" &&
        item.name.trim().length > 0 &&
        item.name.trim().length <= 100,
      "Название: от 1 до 100 символов",
    );
    check(
      Array.isArray(item.aliases) &&
        item.aliases.length <= 30 &&
        item.aliases.every(
          (alias) =>
            typeof alias === "string" &&
            alias.trim().length > 0 &&
            alias.trim().length <= 100,
        ),
      "Некорректные варианты названия",
    );
    check(
      typeof item.category === "string" &&
        availableCategories(state).includes(item.category),
      "Выберите категорию магазина",
    );
    check(typeof item.hidden === "boolean", "Некорректный статус магазина");
    const merchants = (state.merchants || []).filter((m) => m.id !== item.id);
    merchants.push({
      id: item.id,
      name: item.name.trim(),
      aliases: item.aliases.map((s) => s.trim()),
      ...(item.category ? { category: item.category } : {}),
      hidden: item.hidden,
    });
    merchants.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    state.merchants = merchants;
    for (const month of Object.values(state.months))
      for (const expense of month.expenses)
        if (expense.merchantId === item.id) expense.category = item.category;
    return state;
  }
  if (action.category === "Продукты")
    action = { ...action, category: "Супермаркеты" };
  if (action.type === "expenses") {
    check(
      Array.isArray(action.items) &&
        action.items.length > 0 &&
        action.items.length <= 50,
      "Добавьте от 1 до 50 расходов",
    );
    for (const item of action.items) {
      check(
        item && typeof item === "object" && !Array.isArray(item),
        "Некорректный расход",
      );
      check(
        typeof item.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date),
        "Некорректная дата",
      );
      const month = item.date.slice(0, 7),
        day = Number(item.date.slice(8));
      const week = ensure(state, month).weeks.findIndex(
        (w) => w.start <= day && day <= w.end,
      );
      applyAction(state, { ...item, type: "expense", month, week }, today);
    }
    return state;
  }
  if (action.type === "expense_refund") {
    check(
      typeof action.refunded === "boolean" &&
        Number.isInteger(action.week) &&
        Object.keys(action).every((k) =>
          ["type", "month", "week", "id", "refunded"].includes(k),
        ),
      "Некорректные данные возврата",
    );
    const expense = state.months[action.month]?.expenses?.find(
      (e) => e.id === action.id && e.week === action.week,
    );
    check(expense, "Расход не найден");
    if (action.refunded) expense.refunded = true;
    else delete expense.refunded;
    return reconcileBudgets(state);
  }
  if (action.type === "expense_update") {
    check(Number.isInteger(action.week), "Некорректная неделя");
    check(
      Object.keys(action).every((k) =>
        [
          "type",
          "month",
          "week",
          "id",
          "amount",
          "date",
          "category",
          "merchantId",
        ].includes(k),
      ),
      "Неизвестные поля изменения расхода",
    );
    const source = state.months[action.month];
    const expense = source?.expenses.find(
      (e) => e.id === action.id && e.week === action.week,
    );
    check(expense, "Расход не найден");
    const updated = { ...expense };
    for (const field of ["amount", "date", "category", "merchantId"])
      if (Object.hasOwn(action, field)) updated[field] = action[field];
    check(
      !expense.refunded ||
        (updated.amount === expense.amount && updated.date === expense.date),
      "Сначала отмените отметку о возврате",
    );
    amount(updated.amount, true);
    check(
      typeof updated.date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(updated.date),
      "Некорректная дата",
    );
    const key = updated.date.slice(0, 7),
      day = Number(updated.date.slice(8));
    const target = ensure(state, key),
      index = target.weeks.findIndex((w) => w.start <= day && day <= w.end);
    check(index >= 0, "Некорректная дата");
    validDate(updated.date, key, target.weeks[index]);
    check(updated.date <= today, "Расход не может быть в будущем");
    const financial =
      updated.amount !== expense.amount || updated.date !== expense.date;
    if (financial) {
      check(
        !source.weeks[expense.week].closed,
        "В закрытой неделе нельзя менять сумму и дату",
      );
      check(
        !target.weeks[index].closed,
        "Нельзя перенести расход в закрытую неделю",
      );
    }
    const merchantId = updated.merchantId;
    check(
      merchantId == null || typeof merchantId === "string",
      "Неизвестный магазин",
    );
    const merchant = merchantId ? merchantFor(state, merchantId) : null;
    if (merchantId)
      check(
        merchant && (merchantId === expense.merchantId || !merchant.hidden),
        "Неизвестный или скрытый магазин",
      );
    if (merchantId) {
      check(
        typeof merchant.category === "string" &&
          availableCategories(state).includes(merchant.category),
        "Сначала задайте категорию магазину",
      );
      updated.category = merchant.category;
    } else
      check(
        availableCategories(state).includes(updated.category),
        "Неизвестная категория",
      );
    if (!merchantId) delete updated.merchantId;
    updated.week = index;
    if (source === target)
      source.expenses[source.expenses.indexOf(expense)] = updated;
    else {
      source.expenses.splice(source.expenses.indexOf(expense), 1);
      target.expenses.push(updated);
    }
    return state;
  }
  const key = action.month,
    m = ensure(state, key),
    effective = m.budget,
    type = action.type;
  const open = () => openWeeks(m),
    closedTotal = () =>
      m.weeks.filter((w) => w.closed).reduce((s, w) => s + w.settled, 0);
  if (type === "budget") {
    m.budget = amount(action.amount);
    redistribute(m);
  } else {
    const i = action.week;
    check(
      Number.isInteger(i) && i >= 0 && i < m.weeks.length,
      "Некорректная неделя",
    );
    const w = m.weeks[i];
    if (type === "recategorize") {
      check(
        Object.keys(action).every((k) =>
          ["type", "month", "week", "id", "category"].includes(k),
        ),
        "Можно изменить только категорию",
      );
      const expense = m.expenses.find(
        (e) => e.id === action.id && e.week === i,
      );
      check(expense, "Расход не найден");
      if (expense.merchantId) {
        const merchant = merchantFor(state, expense.merchantId);
        check(
          merchant && availableCategories(state).includes(merchant.category),
          "Сначала задайте категорию магазину",
        );
        expense.category = merchant.category;
      } else {
        check(
          availableCategories(state).includes(action.category),
          "Неизвестная категория",
        );
        expense.category = action.category;
      }
      return state;
    }
    check(!w.closed, "Неделя закрыта");
    if (type === "expense") {
      validDate(action.date, key, w);
      check(action.date <= today, "Расход не может быть в будущем");
      const note = String(action.note || "").trim();
      check(note.length <= 200, "Описание слишком длинное");
      const merchantId = action.merchantId;
      if (
        merchantId !== undefined &&
        merchantId !== null &&
        merchantId !== ""
      ) {
        check(typeof merchantId === "string", "Неизвестный магазин");
        const merchant = merchantFor(state, merchantId);
        check(merchant && !merchant.hidden, "Неизвестный или скрытый магазин");
        check(
          typeof merchant.category === "string" &&
            availableCategories(state).includes(merchant.category),
          "Сначала задайте категорию магазину",
        );
      }
      const expenseCategory = merchantId
        ? merchantFor(state, merchantId).category
        : action.category;
      check(
        availableCategories(state).includes(expenseCategory),
        "Выберите категорию",
      );
      m.expenses.push({
        id: crypto.randomUUID().replaceAll("-", ""),
        week: i,
        amount: amount(action.amount, true),
        date: action.date,
        category: expenseCategory,
        note,
        ...(merchantId ? { merchantId } : {}),
      });
    } else if (type === "delete") {
      check(
        !m.expenses.some(
          (e) => e.id === action.id && e.week === i && e.refunded,
        ),
        "Сначала отмените отметку о возврате",
      );
      m.expenses = m.expenses.filter(
        (e) => !(e.id === action.id && e.week === i),
      );
    } else if (type === "limit") {
      const value = amount(action.amount);
      rebalance(
        m,
        open().filter((j) => j !== i),
        effective - closedTotal() - value,
      );
      w.limit = value;
    } else if (type === "close") {
      check(
        m.weeks.slice(0, i).every((w) => w.closed),
        "Сначала закройте предыдущие недели",
      );
      check(
        ["next", "remaining", "month"].includes(action.mode),
        "Выберите способ распределения",
      );
      let ids = open().filter((j) => j > i);
      if (action.mode === "next") ids = ids.slice(0, 1);
      if (ids.length) {
        const actual = spent(m, i);
        const total =
          ids.reduce((s, j) => s + m.weeks[j].limit, 0) + w.limit - actual;
        if (total < 0 && action.mode === "next") {
          // Overspend larger than the next week's limit drains the following open weeks in order.
          const later = open().filter((j) => j > ids[0]);
          let deficit = -total;
          m.weeks[ids[0]].limit = 0;
          for (const j of later) {
            const take = Math.min(m.weeks[j].limit, deficit);
            m.weeks[j].limit -= take;
            deficit -= take;
          }
        } else {
          rebalance(m, ids, Math.max(0, total));
        }
        w.settled = actual;
      }
      w.closed = true;
    } else throw Error("Неизвестное действие");
  }
  return state;
}
