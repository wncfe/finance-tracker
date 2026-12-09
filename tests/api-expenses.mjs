import assert from "node:assert/strict";

const base = process.env.TEST_WORKER_URL || "http://127.0.0.1:8787";
assert.ok(
  ["127.0.0.1", "localhost", "[::1]"].includes(new URL(base).hostname),
  "Expense API test only runs against localhost",
);
const cookies = {};
async function web(client, path, data, method) {
  const verb = method || (data ? "POST" : "GET"),
    headers = {
      ...(data ? { "Content-Type": "application/json" } : {}),
      ...(cookies[client] ? { Cookie: cookies[client] } : {}),
    },
    response = await fetch(base + path, {
      method: verb,
      headers,
      body: data ? JSON.stringify(data) : undefined,
    });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookies[client] = setCookie.split(";")[0];
  return { status: response.status, body: await response.json() };
}
async function expense(token, key, body, cookieClient) {
  const headers = {
    "Content-Type": "application/json",
    "Idempotency-Key": key,
    ...(token ? { Authorization: "Bearer " + token } : {}),
    ...(cookieClient && cookies[cookieClient]
      ? { Cookie: cookies[cookieClient] }
      : {}),
  };
  const response = await fetch(base + "/api/integrations/expenses", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}
const suffix = Date.now(),
  password = "expense-api-test-password",
  loginA = "expense_api_a_" + suffix,
  loginB = "expense_api_b_" + suffix;

assert.equal(
  (
    await web("a", "/api/register", {
      login: loginA,
      password,
      invite: "local-test-invitation",
    })
  ).status,
  200,
);
assert.equal(
  (
    await web("b", "/api/register", {
      login: loginB,
      password,
      invite: "local-test-invitation",
    })
  ).status,
  200,
);

assert.equal(
  (await web("none", "/api/integration-credentials", null, "GET")).status,
  401,
);
assert.equal(
  (
    await web("a", "/api/integration-credentials", {
      password: "incorrect-password",
      label: "Dot expenses",
    })
  ).status,
  401,
);
const created = await web("a", "/api/integration-credentials", {
  password,
  label: "Dot expenses",
});
assert.equal(created.status, 201);
const { token, id: credentialId, scope } = created.body;
assert.match(token, /^fta_[A-Za-z0-9_-]{43}$/);
assert.equal(scope, "expenses:create");
const listed = await web("a", "/api/integration-credentials", null, "GET");
assert.equal(listed.status, 200);
assert.equal(listed.body.credentials.length, 1);
assert.equal(listed.body.credentials[0].id, credentialId);
assert.equal(listed.body.credentials[0].scope, scope);
assert.equal(JSON.stringify(listed.body).includes(token), false);
assert.equal(
  (await web("b", "/api/integration-credentials", null, "GET")).body.credentials
    .length,
  0,
);

const initialState = (await web("a", "/api/state")).body;
async function probe(token) {
  const response = await fetch(base + "/api/integrations/expenses", {
    method: "HEAD",
    headers: token ? { Authorization: "Bearer " + token } : {},
  });
  assert.equal(await response.text(), "");
  return response.status;
}
assert.equal(await probe(), 401);
assert.equal(await probe("fta_" + "z".repeat(43)), 401);
assert.equal(await probe(token), 204);
assert.deepEqual((await web("a", "/api/state")).body, initialState);

let current = initialState;
async function action(value) {
  const saved = await web("a", "/api/action", {
    revision: current.revision,
    operationId: crypto.randomUUID(),
    action: value,
  });
  assert.equal(saved.status, 200);
  current = (await web("a", "/api/state")).body;
}
await action({ type: "budget", month: "2025-12", amount: 1000000 });
const before = current.state.months["2025-12"];
assert.equal(before.weeks[1].closed, false);
const openWeekLimit = before.weeks[1].limit;
const idempotencyKey = "dot-expense-" + crypto.randomUUID(),
  text = "2025-12-08 кофе 250";

assert.equal(
  (await expense("", idempotencyKey, { text }, "a")).status,
  401,
  "A session cookie alone cannot authorize the write API",
);
assert.equal(
  (await expense(token, idempotencyKey, { text, userId: 1 })).status,
  400,
  "The caller cannot select an account",
);
const saved = await expense(token, idempotencyKey, { text });
assert.equal(saved.status, 201);
assert.deepEqual(Object.keys(saved.body).sort(), [
  "amountMinor",
  "currency",
  "date",
  "receiptId",
  "status",
]);
assert.deepEqual(
  [
    saved.body.status,
    saved.body.date,
    saved.body.amountMinor,
    saved.body.currency,
  ],
  ["recorded", "2025-12-08", 25000, "RUB"],
);
assert.match(saved.body.receiptId, /^[a-f0-9]{32}$/);

const afterSave = (await web("a", "/api/state")).body,
  monthAfter = afterSave.state.months["2025-12"],
  savedExpense = monthAfter.expenses[0];
current = afterSave;
assert.equal(savedExpense.date, "2025-12-08");
assert.equal(savedExpense.week, 1);
assert.equal(monthAfter.weeks[1].closed, false);
assert.equal(savedExpense.amount, 25000);
assert.equal(savedExpense.category, "Кофейни");
assert.ok(savedExpense.note.length > 0);
const spentInWeek = monthAfter.expenses
  .filter((entry) => entry.week === 1)
  .reduce((sum, entry) => sum + entry.amount, 0);
assert.equal(spentInWeek, 25000);
assert.equal(monthAfter.weeks[1].limit - spentInWeek, openWeekLimit - 25000);

const revisionAfterSave = afterSave.revision,
  duplicate = await expense(token, idempotencyKey, { text });
assert.equal(duplicate.status, 200);
assert.deepEqual(duplicate.body, saved.body);
assert.equal((await web("a", "/api/state")).body.revision, revisionAfterSave);
assert.equal(
  (await expense(token, idempotencyKey, { text: "2025-12-08 кофе 300" }))
    .status,
  409,
  "The same key with a changed payload must conflict",
);

const multipleKey = "dot-expense-" + crypto.randomUUID(),
  multiple = await expense(token, multipleKey, {
    text: "2025-12-10 кофе 100; 2025-12-11 такси 200",
  });
assert.equal(multiple.status, 400, "One API request is exactly one expense");
const ambiguous = await expense(token, "dot-expense-" + crypto.randomUUID(), {
  text: "кофе 200 или 350",
});
assert.equal(ambiguous.status, 400, "Ambiguous parser results are rejected");
assert.equal((await web("a", "/api/state")).body.revision, revisionAfterSave);

assert.equal(
  (
    await web("b", "/api/integration-credentials/revoke", {
      id: credentialId,
    })
  ).body.revoked,
  false,
  "A different account cannot revoke this credential",
);
assert.deepEqual(
  (await expense(token, idempotencyKey, { text })).body,
  saved.body,
  "A failed cross-account revocation leaves the bound credential usable",
);

await action({ type: "close", month: "2025-12", week: 0, mode: "next" });
await action({ type: "close", month: "2025-12", week: 1, mode: "next" });
assert.equal(current.state.months["2025-12"].weeks[1].closed, true);
const closedRevision = current.revision,
  closed = await expense(token, "dot-expense-" + crypto.randomUUID(), {
    text: "2025-12-09 кофе 300",
  });
assert.equal(closed.status, 400);
assert.match(closed.body.error, /Неделя закрыта/);
assert.equal((await web("a", "/api/state")).body.revision, closedRevision);
assert.deepEqual(
  (await expense(token, idempotencyKey, { text })).body,
  saved.body,
  "A retry returns its original receipt even after the week closes",
);

assert.equal(
  (
    await fetch(base + "/api/state", {
      headers: { Authorization: "Bearer " + token },
    })
  ).status,
  401,
  "The write credential cannot read state",
);
assert.equal(
  (
    await web("a", "/api/integration-credentials/revoke", {
      id: credentialId,
    })
  ).body.revoked,
  true,
);
assert.equal(
  (
    await expense(token, "dot-expense-" + crypto.randomUUID(), {
      text: "2025-12-15 кофе 100",
    })
  ).status,
  401,
  "Revoked credentials cannot write",
);
assert.equal(
  await probe(token),
  401,
  "Revoked token fails the read-only status probe",
);
console.log(
  "Expense API passed: owner reauth, account scope, parser, past-open write, minimal receipt, replay/conflict, closed-week refusal, revocation",
);
