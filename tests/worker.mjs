import assert from "node:assert/strict";
const base = process.env.TEST_WORKER_URL || "http://127.0.0.1:8787";
assert.ok(
  ["127.0.0.1", "localhost", "[::1]"].includes(new URL(base).hostname),
  "Worker test only runs against localhost",
);
const cookie = {};
async function api(client, path, data, origin) {
  if (path === "action")
    data = { ...data, operationId: data.operationId || crypto.randomUUID() };
  const r = await fetch(base + "/api/" + path, {
    method: data ? "POST" : "GET",
    headers: {
      ...(data ? { "Content-Type": "application/json" } : {}),
      ...(cookie[client] ? { Cookie: cookie[client] } : {}),
      ...(origin ? { Origin: origin } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (r.headers.get("set-cookie"))
    cookie[client] = r.headers.get("set-cookie").split(";")[0];
  return [r.status, await r.json()];
}
const suffix = Date.now();
assert.equal((await api("a", "state"))[0], 401);
assert.equal(
  (
    await api("a", "register", {
      login: "denied" + suffix,
      password: "test-password-123",
    })
  )[0],
  403,
);
for (const client of ["a", "b"])
  assert.equal(
    (
      await api(client, "register", {
        login: client + suffix,
        password: "test-password-123",
        invite: "local-test-invitation",
      })
    )[0],
    200,
  );
let [status, result] = await api("a", "action", {
  revision: 0,
  action: { type: "budget", month: "2026-11", amount: 300000 },
});
assert.equal(status, 200);
const revision = result.revision;
assert.deepEqual((await api("b", "state"))[1].state, { months: {} });
assert.equal(
  (
    await api("a", "action", {
      revision: 0,
      action: { type: "budget", month: "2026-11", amount: 5 },
    })
  )[0],
  409,
);
assert.equal((await api("a", "logout", {}, "https://evil.example"))[0], 403);
const responses = await Promise.all(
  [1, 2].map((n) =>
    api("a", "action", {
      revision,
      action: {
        type: "expense",
        month: "2026-11",
        week: 0,
        amount: n * 100,
        date: "2026-11-01",
        category: "Кафе",
        note: "test",
      },
    }),
  ),
);
assert.deepEqual(responses.map((r) => r[0]).sort(), [200, 409]);
assert.equal(
  (await api("a", "state"))[1].state.months["2026-11"].expenses.length,
  1,
);
const beforeRetry = (await api("a", "state"))[1];
const retry = {
  revision: beforeRetry.revision,
  operationId: crypto.randomUUID(),
  action: {
    type: "expense",
    month: "2026-11",
    week: 0,
    amount: 300,
    date: "2026-11-01",
    category: "Кафе",
  },
};
const saved = await api("a", "action", retry);
assert.deepEqual(await api("a", "action", retry), saved);
assert.equal(
  (await api("a", "import", { revision: saved[1].revision, backup: {} }))[0],
  404,
);
const batchBefore = (await api("a", "state"))[1];
const batch = {
  revision: batchBefore.revision,
  operationId: crypto.randomUUID(),
  action: {
    type: "expenses",
    items: [
      { date: "2025-12-31", amount: 101, category: "Кофейни", note: "Кофе" },
      {
        date: "2026-01-01",
        amount: 202,
        category: "Супермаркеты",
        note: "Супермаркеты",
      },
    ],
  },
};
const batchSaved = await api("a", "action", batch);
assert.equal(batchSaved[0], 200);
assert.deepEqual(await api("a", "action", batch), batchSaved);
assert.equal(batchSaved[1].state.months["2026-01"].expenses.length, 1);
const bad = await api("a", "action", {
  revision: batchSaved[1].revision,
  action: {
    type: "expenses",
    items: [batch.action.items[0], { ...batch.action.items[1], amount: -1 }],
  },
});
assert.equal(bad[0], 400);
assert.deepEqual((await api("a", "state"))[1].state, batchSaved[1].state);
assert.equal((await api("a", "state"))[1].revision, batchSaved[1].revision);
let current = (await api("a", "state"))[1];
const closed = await api("a", "action", {
  revision: current.revision,
  action: { type: "close", month: "2026-11", week: 0, mode: "next" },
});
assert.equal(closed[0], 200);
current = closed[1];
const expense = current.state.months["2026-11"].expenses[0];
const recat = {
  type: "recategorize",
  month: "2026-11",
  week: 0,
  id: expense.id,
  category: "Кофейни",
};
const changed = await api("a", "action", {
  revision: current.revision,
  action: recat,
});
assert.equal(changed[0], 200);
const expected = structuredClone(current.state);
expected.months["2026-11"].expenses[0].category = "Кофейни";
assert.deepEqual(changed[1].state, expected);
assert.equal(
  (
    await api("a", "action", {
      revision: changed[1].revision,
      action: { ...recat, amount: 999 },
    })
  )[0],
  400,
);
assert.equal(
  (
    await api("a", "action", {
      revision: changed[1].revision,
      action: { type: "reopen", month: "2026-11", week: 0 },
    })
  )[0],
  400,
);
assert.deepEqual((await api("a", "state"))[1].state, expected);
const merchant = {
  id: "c-" + "2".repeat(32),
  name: "Тестовый магазин",
  aliases: ["магазин тест"],
  category: "Кафе",
  hidden: false,
};
const merchantAction = {
  revision: changed[1].revision,
  operationId: crypto.randomUUID(),
  action: { type: "merchant_save", merchant },
};
const merchantSaved = await api("a", "action", merchantAction);
assert.equal(merchantSaved[0], 200);
assert.deepEqual(await api("a", "action", merchantAction), merchantSaved);
assert.deepEqual((await api("a", "state"))[1].state.merchants, [merchant]);
assert.equal((await api("b", "state"))[1].state.merchants, undefined);
const linkedItem = {
  date: "2026-10-01",
  amount: 121,
  category: "Кафе",
  note: "магазин тест",
  merchantId: merchant.id,
};
assert.equal(
  (
    await api("b", "action", {
      revision: 0,
      action: { type: "expenses", items: [linkedItem] },
    })
  )[0],
  400,
);
const linked = await api("a", "action", {
  revision: merchantSaved[1].revision,
  action: { type: "expenses", items: [linkedItem] },
});
assert.equal(linked[0], 200);
assert.equal(
  linked[1].state.months["2026-10"].expenses.at(-1).merchantId,
  merchant.id,
);
assert.deepEqual((await api("a", "state"))[1].state, linked[1].state);
const hidden = await api("a", "action", {
  revision: linked[1].revision,
  action: { type: "merchant_save", merchant: { ...merchant, hidden: true } },
});
assert.equal(hidden[0], 200);
assert.equal(
  hidden[1].state.months["2026-10"].expenses.at(-1).merchantId,
  merchant.id,
);
assert.equal(
  (
    await api("a", "action", {
      revision: hidden[1].revision,
      action: { type: "expenses", items: [linkedItem] },
    })
  )[0],
  400,
);
assert.equal((await api("a", "logout", {}))[0], 200);
assert.equal((await api("a", "state"))[0], 401);
console.log(
  "Worker/D1 passed: invitation, scrypt, sessions, isolation, CAS race, origin, persistence, logout",
);

// Server clock is authoritative; a future item rejects the entire batch.
await api("a", "login", { login: "a" + suffix, password: "test-password-123" });
const clockState = (await api("a", "state"))[1];
assert.equal(clockState.timeZone, "Asia/Yekaterinburg");
const date = new Date(clockState.today + "T12:00:00Z");
date.setUTCDate(date.getUTCDate() + 1);
const future = await api("a", "action", {
  revision: clockState.revision,
  action: {
    type: "expenses",
    items: [
      { date: clockState.today, amount: 100, category: "Кофейни" },
      {
        date: date.toISOString().slice(0, 10),
        amount: 100,
        category: "Кофейни",
      },
    ],
  },
});
assert.equal(future[0], 400);
assert.deepEqual((await api("a", "state"))[1].state, clockState.state);
assert.equal(
  (
    await api("a", "action", {
      revision: clockState.revision,
      action: {
        type: "transfer",
        month: clockState.today.slice(0, 7),
        amount: 1,
      },
    })
  )[0],
  400,
);
console.log("Worker date/removed-transfer validation passed");

let libraryState = (await api("a", "state"))[1];
const customCategory = { id: "uc-" + "d".repeat(32), name: "Техника" };
const categorySaved = await api("a", "action", {
  revision: libraryState.revision,
  action: { type: "category_save", category: customCategory },
});
assert.equal(categorySaved[0], 200);
assert.deepEqual(categorySaved[1].state.userCategories, [customCategory]);
assert.equal((await api("b", "state"))[1].state.userCategories, undefined);
const customMerchant = {
  id: "c-" + "d".repeat(32),
  name: "Магазин техники",
  aliases: [],
  category: "Техника",
  hidden: false,
};
const customMerchantSaved = await api("a", "action", {
  revision: categorySaved[1].revision,
  action: { type: "merchant_save", merchant: customMerchant },
});
assert.equal(customMerchantSaved[0], 200);
const customExpense = await api("a", "action", {
  revision: customMerchantSaved[1].revision,
  action: {
    type: "expense",
    month: "2026-11",
    week: 3,
    date: "2026-11-24",
    amount: 2500,
    category: "Кафе",
    note: "Наушники",
    merchantId: customMerchant.id,
  },
});
assert.equal(customExpense[0], 200);
assert.equal(
  customExpense[1].state.months["2026-11"].expenses.at(-1).category,
  "Техника",
);
const recategorized = await api("a", "action", {
  revision: customExpense[1].revision,
  action: {
    type: "merchant_save",
    merchant: { ...customMerchant, category: "Кофейни" },
  },
});
assert.equal(recategorized[0], 200);
assert.equal(
  recategorized[1].state.months["2026-11"].expenses.at(-1).category,
  "Кофейни",
);
console.log("Worker category isolation and merchant inheritance passed");

async function register(client) {
  const result = await api(client, "register", {
    login: client + suffix,
    password: "test-password-123",
    invite: "local-test-invitation",
  });
  assert.equal(result[0], 200);
  return result[1];
}

async function action(client, action) {
  const current = (await api(client, "state"))[1];
  return api(client, "action", { revision: current.revision, action });
}

function previousMonth(today) {
  let [year, month] = today.slice(0, 7).split("-").map(Number);
  if (--month === 0) {
    month = 12;
    year--;
  }
  return `${year}-${String(month).padStart(2, "0")}`;
}

const pastOpenClient = "past-open-" + suffix;
await register(pastOpenClient);
const pastMonth = "2025-12";
assert.equal(
  (
    await action(pastOpenClient, {
      type: "budget",
      month: pastMonth,
      amount: 300000,
    })
  )[0],
  200,
);
let pastOpenState = (await api(pastOpenClient, "state"))[1];
let pastOpenMonth = pastOpenState.state.months[pastMonth];
assert.deepEqual(
  [
    pastOpenMonth.weeks[1].start,
    pastOpenMonth.weeks[1].end,
    pastOpenMonth.weeks[1].closed,
  ],
  [8, 14, false],
  "December 8–14 is a past, open second week",
);
assert.equal(
  (
    await action(pastOpenClient, {
      type: "limit",
      month: pastMonth,
      week: 1,
      amount: 100000,
    })
  )[0],
  200,
  "Past open week limits remain editable",
);
const pastExpenseResult = await action(pastOpenClient, {
  type: "expenses",
  items: [
    {
      date: "2025-12-08",
      amount: 25000,
      category: "Кофейни",
      note: "кофе",
    },
  ],
});
assert.equal(pastExpenseResult[0], 200, "Past open week accepts expenses");
let pastExpense = pastExpenseResult[1].state.months[pastMonth].expenses[0];
assert.equal(pastExpense.date, "2025-12-08");
assert.equal(pastExpense.week, 1);
assert.equal(pastExpenseResult[1].state.months[pastMonth].weeks[1].closed, false);
assert.equal(
  (
    await action(pastOpenClient, {
      type: "expense_update",
      month: pastMonth,
      week: 1,
      id: pastExpense.id,
      date: "2025-12-09",
      amount: 30000,
    })
  )[0],
  200,
  "Past open week expenses remain editable",
);
pastOpenState = (await api(pastOpenClient, "state"))[1];
pastOpenMonth = pastOpenState.state.months[pastMonth];
pastExpense = pastOpenMonth.expenses[0];
assert.equal(pastExpense.date, "2025-12-09");
assert.equal(pastExpense.amount, 30000);
assert.equal(
  pastOpenMonth.budget -
    pastOpenMonth.expenses.reduce((sum, item) => sum + item.amount, 0),
  270000,
  "Monthly balance remains budget less stored expenses",
);
assert.equal(
  pastOpenMonth.weeks[1].limit -
    pastOpenMonth.expenses
      .filter((item) => item.week === 1)
      .reduce((sum, item) => sum + item.amount, 0),
  70000,
  "Open-week balance reflects the updated expense",
);
for (const index of [0, 1])
  assert.equal(
    (
      await action(pastOpenClient, {
        type: "close",
        month: pastMonth,
        week: index,
        mode: "next",
      })
    )[0],
    200,
  );
const closedPastState = (await api(pastOpenClient, "state"))[1];
const closedPastMonth = closedPastState.state.months[pastMonth];
assert.equal(closedPastMonth.weeks[1].closed, true);
const rejectedPastAdd = await action(pastOpenClient, {
  type: "expenses",
  items: [
    {
      date: "2025-12-10",
      amount: 10000,
      category: "Кофейни",
      note: "закрытая неделя",
    },
  ],
});
assert.equal(rejectedPastAdd[0], 400, "Closed week still rejects new expenses");
assert.equal(
  (
    await action(pastOpenClient, {
      type: "expense_update",
      month: pastMonth,
      week: 1,
      id: pastExpense.id,
      date: "2025-12-10",
      amount: 40000,
    })
  )[0],
  400,
  "Closed week still rejects amount/date edits",
);
assert.equal(
  (
    await action(pastOpenClient, {
      type: "limit",
      month: pastMonth,
      week: 1,
      amount: 90000,
    })
  )[0],
  400,
  "Closed week still rejects limit edits",
);
assert.deepEqual(
  (await api(pastOpenClient, "state"))[1].state.months[pastMonth],
  closedPastMonth,
  "Rejected closed-week writes do not change stored data",
);

const refundAction = {
  type: "expense_refund", month: pastMonth, week: 1, id: pastExpense.id, refunded: true,
};
const refundRequest = {
  revision: closedPastState.revision,
  operationId: crypto.randomUUID(),
  action: refundAction,
};
assert.equal((await api(pastOpenClient, "action", refundRequest))[0], 200);
assert.equal((await api(pastOpenClient, "action", refundRequest))[0], 200);
const refundedState = (await api(pastOpenClient, "state"))[1];
assert.equal(refundedState.revision, closedPastState.revision + 1);
const refundedMonth = refundedState.state.months[pastMonth];
assert.equal(refundedMonth.budget, closedPastMonth.budget);
assert.equal(refundedMonth.weeks[1].closed, true);
assert.equal(refundedMonth.weeks[1].limit, closedPastMonth.weeks[1].limit);
assert.deepEqual(refundedMonth.expenses[0], { ...closedPastMonth.expenses[0], refunded: true });
const available = (m) => m.weeks.reduce((sum, w) => sum + (w.closed ? 0 : w.limit), 0);
assert.equal(available(refundedMonth), available(closedPastMonth) + pastExpense.amount);
assert.equal((await action(pastOpenClient, { ...refundAction, refunded: "true" }))[0], 400);
assert.equal((await action(pastOpenClient, { ...refundAction, id: "another-expense" }))[0], 400);
assert.equal((await action(pastOpenClient, { ...refundAction, refunded: false }))[0], 200);
const unmarkedMonth = (await api(pastOpenClient, "state"))[1].state.months[pastMonth];
assert.deepEqual(unmarkedMonth.expenses, closedPastMonth.expenses);
assert.equal(available(unmarkedMonth), available(closedPastMonth));

const closeClient = "close-all-" + suffix;
const today = (await register(closeClient)).today;
const historicMonth = previousMonth(today);
assert.equal(
  (
    await action(closeClient, {
      type: "budget",
      month: historicMonth,
      amount: 300000,
    })
  )[0],
  200,
);
let closeState = (await api(closeClient, "state"))[1];
const closeMonth = closeState.state.months[historicMonth];
const initialWeeks = structuredClone(closeMonth.weeks);
const closeItems = initialWeeks.map((week, index) => ({
  date: `${historicMonth}-${String(week.start).padStart(2, "0")}`,
  amount: week.limit + (index >= initialWeeks.length - 2 ? 100000 : 0),
  category: "Кофейни",
  note: `close-week-${index}`,
}));
assert.equal(
  (await action(closeClient, { type: "expenses", items: closeItems }))[0],
  200,
);
for (let index = 0; index < initialWeeks.length; index++) {
  const [closedStatus] = await action(closeClient, {
    type: "close",
    month: historicMonth,
    week: index,
    mode: "next",
  });
  assert.equal(closedStatus, 200, `Week ${index} must close successfully`);
  closeState = (await api(closeClient, "state"))[1];
  const savedMonth = closeState.state.months[historicMonth];
  assert.equal(savedMonth.weeks[index].closed, true);
  assert.equal(
    savedMonth.expenses
      .filter((expense) => expense.note === `close-week-${index}`)
      .reduce((sum, expense) => sum + expense.amount, 0),
    closeItems[index].amount,
    `Week ${index} expense must survive the separate state read`,
  );
  if (index >= initialWeeks.length - 2)
    assert.ok(savedMonth.weeks[index].closed, `Final week ${index} must close`);
}
const closedMonth = closeState.state.months[historicMonth];
assert.ok(closedMonth.weeks.every((week) => week.closed));
assert.equal(closedMonth.weeks.at(-2).settled, closeItems.at(-2).amount);
assert.equal(
  closedMonth.budget -
    closedMonth.expenses.reduce((sum, expense) => sum + expense.amount, 0),
  -200000,
);
assert.equal(closedMonth.weeks.at(-1).limit, 0);

const exhaustedClient = "exhaust-" + suffix;
await register(exhaustedClient);
assert.equal(
  (
    await action(exhaustedClient, {
      type: "budget",
      month: historicMonth,
      amount: 300000,
    })
  )[0],
  200,
);
let exhaustedState = (await api(exhaustedClient, "state"))[1];
const exhaustedMonth = exhaustedState.state.months[historicMonth];
const firstWeek = exhaustedMonth.weeks[0];
const excessiveAmount = exhaustedMonth.budget + 100000;
assert.equal(
  (
    await action(exhaustedClient, {
      type: "expenses",
      items: [
        {
          date: `${historicMonth}-${String(firstWeek.start).padStart(2, "0")}`,
          amount: excessiveAmount,
          category: "Кофейни",
          note: "drain-open-weeks",
        },
      ],
    })
  )[0],
  200,
);
assert.equal(
  (
    await action(exhaustedClient, {
      type: "close",
      month: historicMonth,
      week: 0,
      mode: "next",
    })
  )[0],
  200,
);
exhaustedState = (await api(exhaustedClient, "state"))[1];
const remainingWeeks = exhaustedState.state.months[historicMonth].weeks.filter(
  (week) => !week.closed,
);
assert.ok(remainingWeeks.length > 0);
assert.ok(remainingWeeks.every((week) => week.limit >= 0));
assert.ok(remainingWeeks.every((week) => week.limit === 0));
assert.equal(
  exhaustedState.state.months[historicMonth].expenses[0].amount,
  excessiveAmount,
);
console.log(
  "Worker overspending: persisted month boundary, final week closures, expense reads, and zero remaining limits passed",
);
