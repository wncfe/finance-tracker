const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const base = process.env.TEST_WORKER_URL;
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(base).hostname));
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.FINANCE_TEST_CHROMIUM
      ? { executablePath: process.env.FINANCE_TEST_CHROMIUM }
      : {}),
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.qaCopied = "";
      Object.defineProperty(navigator.clipboard, "writeText", {
        value: async (value) => {
          window.qaCopied = value;
        },
      });
    });
    const password = "finance-integration-ui-fixture";
    const account = await page.request.post(base + "/api/register", {
      data: {
        login: "expense-ui-" + Date.now(),
        password,
        invite: "local-test-invitation",
      },
    });
    assert.equal(account.status(), 200);
    await page.goto(base);
    await page.locator("#dashboard").waitFor({ state: "visible" });
    await page.locator("#accountMenuToggle").click();
    await page.locator("#settingsOpen").click();
    const open = page.locator("#integrationOpen");
    const dialog = page.locator("#integrationPanel");
    const secret = page.locator("#integrationSecret");
    const reveal = page.locator("#integrationSecretSection");
    const pw = page.locator("#integrationPassword");
    await open.click();
    await dialog.waitFor();
    await page.getByText("Ключей пока нет.").waitFor();
    await pw.fill("incorrect-fixture-password");
    await page.locator("#integrationCreate").click();
    await page.getByText("Неверный пароль аккаунта").waitFor();
    assert.equal(await pw.inputValue(), "");
    assert.ok(!(await reveal.isVisible()));
    await pw.fill(password);
    await page.locator("#integrationCreate").click();
    await reveal.waitFor();
    const key = await secret.inputValue();
    assert.match(key, /^fta_[A-Za-z0-9_-]{43}$/);
    assert.equal(await secret.getAttribute("value"), null);
    assert.equal(await pw.inputValue(), "");
    assert.equal(await page.evaluate(() => window.qaCopied), "");
    assert.equal(
      await page.evaluate(
        (k) =>
          [localStorage, sessionStorage].some((s) =>
            Object.keys(s).some((n) => s.getItem(n)?.includes(k)),
          ),
        key,
      ),
      false,
    );
    await page.locator("#integrationCopy").click();
    assert.equal(await page.evaluate(() => window.qaCopied), key);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await secret.inputValue(), "");
    await open.click();
    await dialog.waitFor();
    assert.equal(await secret.inputValue(), "");
    assert.ok(!(await reveal.isVisible()));
    const revoke = page.getByRole("button", { name: "Отозвать", exact: true });
    await revoke.click();
    await page
      .getByRole("button", { name: "Да, отозвать", exact: true })
      .click();
    await page
      .getByText("Запись из ChatGPT · отозван", { exact: true })
      .waitFor();
    const probe = await page.request.head(base + "/api/integrations/expenses", {
      headers: { Authorization: "Bearer " + key },
    });
    assert.equal(probe.status(), 401);
    console.log(
      "Integration UI: password reauth, one-time display, explicit copy, close cleanup and revocation passed",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
