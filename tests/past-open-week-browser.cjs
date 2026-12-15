const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const base = process.env.TEST_WORKER_URL || "http://127.0.0.1:8787";
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(base).hostname));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const login = "past-open-week-" + Date.now();
    const registration = await page.request.post(base + "/api/register", {
      data: {
        login,
        password: "test-password-123",
        invite: "local-test-invitation",
      },
    });
    assert.equal(registration.status(), 200);
    const state = async () => (await page.request.get(base + "/api/state")).json();
    const action = async (value) => {
      const current = await state();
      const response = await page.request.post(base + "/api/action", {
        data: {
          revision: current.revision,
          operationId: crypto.randomUUID(),
          action: value,
        },
      });
      assert.equal(response.status(), 200, JSON.stringify(await response.json()));
      return response.json();
    };
    const amountText = (cents) => page.evaluate((value) => money(value), cents);
    const selectDecember = async () => {
      await page.locator(".monthnav .picker-trigger").click();
      const picker = page.locator(".picker[open]");
      let year = Number(await picker.locator(".picker-head strong").textContent());
      while (year !== 2025) {
        const direction = year > 2025 ? -1 : 1;
        await picker.locator('[data-move="' + direction + '"]').click();
        year += direction;
      }
      await picker.locator('[data-value="2025-12"]').click();
      assert.equal(await page.locator("#month").inputValue(), "2025-12");
    };

    await action({ type: "budget", month: "2025-12", amount: 300000 });
    let current = await state();
    const weeks = current.state.months["2025-12"].weeks;
    assert.deepEqual([weeks[1].start, weeks[1].end, weeks[1].closed], [8, 14, false]);

    await page.goto(base);
    await page.locator("#dashboard").waitFor({ state: "visible" });
    await page.locator("#tab-overview").click();
    await selectDecember();
    await page.locator('#weeks [data-week="1"]').click();
    await page.locator("#weekdialog").waitFor({ state: "visible" });
    assert.equal(await page.locator("#weektitle").textContent(), "Неделя 2");
    assert.equal(await page.locator("#weekAddExpense").isVisible(), true);
    await page.locator("#weekeditable details").first().locator("summary").click();
    await page.locator("#limit").fill("1000");
    await page.locator("#limitform button").click();
    await page.waitForFunction(() =>
      document.querySelector("#saveStatus").textContent.includes("сохранены"),
    );
    current = await state();
    assert.equal(current.state.months["2025-12"].weeks[1].limit, 100000);
    assert.equal(current.state.months["2025-12"].weeks[1].closed, false);
    assert.equal(await page.locator("#weekAddExpense").isVisible(), true);

    await page.locator("#weekAddExpense").click();
    await page.locator("#weekdialog").waitFor({ state: "hidden" });
    await page.locator("#quickdialog").waitFor({ state: "visible" });
    assert.match(await page.locator("#quickDateContext").textContent(), /8 декабря 2025/);
    await page.locator("#quicktext").fill("кофе 250");
    await page.locator("#quickparse button").click();
    const quickRow = page.locator('#quickrows [data-row="0"]');
    await quickRow.waitFor({ state: "visible" });
    const rowDate = quickRow.locator('[data-field="date"]');
    assert.equal(await rowDate.inputValue(), "2025-12-08");
    assert.equal(await page.locator('#quickrows [data-field="amount"]').inputValue(), "250");
    assert.equal(await page.locator("#quicksubmit").isEnabled(), true);
    await page.locator("#quicksubmit").click();
    await page.locator("#quickdialog").waitFor({ state: "hidden" });

    current = await state();
    let savedMonth = current.state.months["2025-12"];
    assert.equal(savedMonth.expenses.length, 1);
    let expense = savedMonth.expenses[0];
    assert.equal(expense.date, "2025-12-08");
    assert.equal(expense.week, 1);
    assert.equal(expense.amount, 25000);
    assert.equal(savedMonth.budget - expense.amount, 275000);
    assert.equal(savedMonth.weeks[1].limit - expense.amount, 75000);
    assert.equal(await page.locator("#balance").textContent(), await amountText(275000));

    await page.reload();
    await page.locator("#dashboard").waitFor({ state: "visible" });
    await selectDecember();
    await page.locator("#tab-history").click();
    let historyRow = page.locator('#history [data-expense-id="' + expense.id + '"]');
    await historyRow.waitFor({ state: "visible" });
    assert.equal(await historyRow.locator("strong").textContent(), await amountText(25000));
    await historyRow.click();
    await page.locator("#expenseDetails").waitFor({ state: "visible" });
    assert.equal(await page.locator("#expenseDetailsDate").getAttribute("datetime"), "2025-12-08");
    await page.locator("#expenseDetailsEdit").click();
    await page.locator("#categoryEditor").waitFor({ state: "visible" });
    await page.locator("#editExpenseAmount").fill("300");
    await page.locator("#editExpenseDate").fill("2025-12-09");
    await page.locator("#categoryEditorForm button.primary").click();
    await page.locator("#categoryEditor").waitFor({ state: "hidden" });

    current = await state();
    savedMonth = current.state.months["2025-12"];
    expense = savedMonth.expenses.find((item) => item.id === expense.id);
    assert.equal(expense.date, "2025-12-09");
    assert.equal(expense.week, 1);
    assert.equal(expense.amount, 30000);
    assert.equal(savedMonth.budget - expense.amount, 270000);
    assert.equal(savedMonth.weeks[1].limit - expense.amount, 70000);

    await page.reload();
    await page.locator("#dashboard").waitFor({ state: "visible" });
    await selectDecember();
    await page.locator("#tab-history").click();
    historyRow = page.locator('#history [data-expense-id="' + expense.id + '"]');
    await historyRow.waitFor({ state: "visible" });
    assert.equal(await historyRow.locator("strong").textContent(), await amountText(30000));
    await page.locator("#tab-overview").click();
    assert.equal(await page.locator("#balance").textContent(), await amountText(270000));
    await page.locator('#weeks [data-week="1"]').click();
    assert.equal(await page.locator("#weekDetailBalance").textContent(), await amountText(70000));

    for (const index of [0, 1])
      await action({
        type: "close",
        month: "2025-12",
        week: index,
        mode: "next",
      });
    await page.reload();
    await page.locator("#dashboard").waitFor({ state: "visible" });
    await selectDecember();
    await page.locator('#weeks [data-week="1"]').click();
    await page.locator("#weekdialog").waitFor({ state: "visible" });
    assert.equal(await page.locator("#weekeditable").isVisible(), false);
    assert.equal(await page.locator("#weekAddExpense").isVisible(), false);
    await page.locator("#dismiss").click();

    await page.locator("#quickopen").click();
    await page.locator("#quickdialog").waitFor({ state: "visible" });
    await page.locator("#quicktext").fill("кофе 350");
    await page.locator("#quickparse button").click();
    await page.locator('#quickrows [data-row="0"]').waitFor({ state: "visible" });
    await page.locator('#quickrows [data-field="date"] + .picker-trigger').click();
    const datePicker = page.locator(".picker[open]");
    for (let index = 0; index < 12; index++)
      await datePicker.locator('[data-month-move="-1"]').click();
    await datePicker.locator('[data-value="2025-12-09"]').click();
    await page.waitForFunction(() =>
      document.querySelector('[data-status="0"]').textContent.includes("Неделя закрыта"),
    );
    assert.equal(await page.locator("#quicksubmit").isEnabled(), false);
    await page.locator("#quickclose").click();

    const beforeRejectedWrites = await state();
    const closedAdd = await page.request.post(base + "/api/action", {
      data: {
        revision: beforeRejectedWrites.revision,
        operationId: crypto.randomUUID(),
        action: {
          type: "expenses",
          items: [{
            date: "2025-12-10",
            amount: 10000,
            category: "Кофейни",
            note: "Закрытая неделя",
          }],
        },
      },
    });
    assert.equal(closedAdd.status(), 400);
    const afterRejectedWrites = await state();
    assert.deepEqual(
      afterRejectedWrites.state.months["2025-12"],
      beforeRejectedWrites.state.months["2025-12"],
    );
    await page.locator("#tab-history").click();
    await historyRow.click();
    assert.equal(await page.locator("#expenseDetailsDelete").isDisabled(), true);
    page.once("dialog", dialog => dialog.accept());
    await page.locator("#expenseDetailsRefund").click();
    await historyRow.locator("s").waitFor();
    assert.match(await historyRow.textContent(), /Возврат/);
    let refundState = (await state()).state.months["2025-12"];
    assert.equal(refundState.weeks[1].closed, true);
    assert.deepEqual(refundState.expenses[0], { ...expense, refunded: true });
    assert.equal(await page.evaluate(() => ExpenseAnalytics.index(state).expenses.length), 0);
    await page.locator("#tab-overview").click();
    assert.equal(await page.locator("#balance").textContent(), await amountText(300000));

    await page.reload();
    await page.locator("#dashboard").waitFor({ state: "visible" });
    await selectDecember();
    await page.locator("#tab-history").click();
    await historyRow.locator("s").waitFor();
    await historyRow.click();
    assert.equal(await page.locator("#expenseDetailsRefunded").isVisible(), true);
    page.once("dialog", dialog => dialog.accept());
    await page.locator("#expenseDetailsRefund").click();
    await historyRow.locator("s").waitFor({ state: "detached" });
    refundState = (await state()).state.months["2025-12"];
    assert.deepEqual(refundState.expenses[0], expense);
    await page.locator("#tab-overview").click();
    assert.equal(await page.locator("#balance").textContent(), await amountText(270000));
    assert.deepEqual(errors, []);
    console.log(
      "Past open week PWA: limit edit, contextual quick add, expense edit, reload, history/balances, closed-week rejection, and persistent refund/undo passed",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
