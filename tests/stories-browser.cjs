const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { once } = require("node:events");
const { createServer } = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

(async () => {
  const server = createServer(async (req, res) => {
    const file = path.basename(req.url) || "index.html";
    try {
      const body = await fs.readFile(
        path.join("web", req.url.startsWith("/icons/") ? "icons" : "", file),
      );
      res.writeHead(200, {
        "Content-Type": {
          html: "text/html",
          js: "text/javascript",
          css: "text/css",
          json: "application/json",
          svg: "image/svg+xml",
        }[file.split(".").pop()],
        "Content-Security-Policy":
          "default-src 'self'; style-src 'self'; script-src 'self'",
      });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage({
      viewport: { width: 1280, height: 900 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.setFixedTime(new Date("2026-12-01T04:05:00Z"));
    let login = "first",
      authenticated = true;
    const expenses = Array.from({ length: 30 }, (_, i) => ({
      id: "ex-" + i,
      date: "2026-11-" + String(i + 1).padStart(2, "0"),
      category: i % 2 ? "Кофейни" : "Покупки",
      note: "Кофе <тест>",
      amount: (i + 1) * 10000,
      week: 0,
    }));
    const state = {
      months: {
        "2026-11": {
          budget: 5000000,
          weeks: [
            { start: 1, end: 30, days: 30, limit: 5000000, closed: false },
          ],
          expenses,
        },
      },
      merchants: [],
      userCategories: [],
    };
    await page.route("**/api/**", (route) => {
      const endpoint = new URL(route.request().url()).pathname;
      if (endpoint === "/api/logout") authenticated = false;
      const guest = endpoint === "/api/state" && !authenticated;
      return route.fulfill({
        status: guest ? 401 : 200,
        json: guest
          ? { error: "Войдите в аккаунт" }
          : {
              login,
              state,
              revision: 1,
              today: "2026-12-01",
              timeZone: "Asia/Yekaterinburg",
            },
      });
    });
    await page.goto("http://127.0.0.1:" + server.address().port);
    const month = page.locator('#storyFeed [data-pack="month-2026-11-01"]');
    await month.click();
    assert.match(await page.locator("#storyTitle").innerText(), /ноябрь/);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await page.reload();
    await month.click();
    assert.equal(
      await page.locator("#storyTitle").innerText(),
      "Сколько ты потратил",
    );
    await page.keyboard.press("ArrowRight");
    await page.locator("#storyExplanation summary").click();
    assert.match(await page.locator("#storyMethod").innerText(), /категории/);
    await page.locator("#storySource").click();
    assert.equal(await page.locator("#analysisDetails .entry").count(), 15);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#storyViewer").isVisible(), true);
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator("#storyAll").click();
    await page.locator('#storyArchive [data-pack="month-2026-11-01"]').click();
    const box = await page.locator("#storyViewer").boundingBox();
    assert.equal(box.width, 390);
    assert.equal(box.height, 844);
    const canvas = await page.locator("#storyCanvas").boundingBox();
    const x = canvas.x + canvas.width * 0.8,
      y = canvas.y + canvas.height * 0.5;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 100, y);
    await page.mouse.up();
    assert.equal(await page.locator("#storyTitle").innerText(), "Ритм месяца");
    while (
      (await page.locator("#storyNext").getAttribute("aria-label")) !==
      "Завершить просмотр"
    )
      await page.locator("#storyNext").click();
    await page.locator("#storyNext").click();
    await page
      .locator('#storyArchive [data-pack="month-2026-11-01"].seen')
      .waitFor();
    await page.keyboard.press("Escape");
    await page.locator("#logout").click();
    await page.locator("#auth").waitFor({ state: "visible" });
    authenticated = true;
    login = "second";
    await page.reload();
    await month.click();
    assert.match(await page.locator("#storyTitle").innerText(), /ноябрь/);
    assert.deepEqual(errors, []);
    console.log(
      "Financial Stories: desktop, mobile, swipe, archive, sources, resume and account isolation passed",
    );
  } finally {
    await browser?.close();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
