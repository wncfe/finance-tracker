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
    const expenses = [];
    for (const month of ["2026-10", "2026-11"]) {
      const lastDay = month === "2026-10" ? 31 : 30;
      for (let day = 1; day <= lastDay; day++) {
        const category = day % 2 ? "Кофейни" : "Покупки";
        expenses.push({
          id: `ex-${month}-${day}`,
          date: `${month}-${String(day).padStart(2, "0")}`,
          category,
          note: "Кофе <тест>",
          amount: (day + 1) * 10000,
          week: 0,
        });
      }
    }
    const state = {
      months: {
        "2026-10": {
          budget: 5000000,
          weeks: [
            { start: 1, end: 31, days: 31, limit: 5000000, closed: false },
          ],
          expenses: expenses.filter((item) => item.date.startsWith("2026-10")),
        },
        "2026-11": {
          budget: 5000000,
          weeks: [
            { start: 1, end: 30, days: 30, limit: 5000000, closed: false },
          ],
          expenses: expenses.filter((item) => item.date.startsWith("2026-11")),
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
    await page.setViewportSize({ width: 360, height: 800 });
    await fs.mkdir("artifacts/stories-v2", { recursive: true });
    await page.locator("#storyShelf").screenshot({
      path: "artifacts/stories-v2/mobile-shelf.png",
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await month.click();
    assert.equal((await page.locator("#storyViewer").boundingBox()).width, 440);
    assert.match(await page.locator("#storyTitle").innerText(), /ноябрь/);
    const preview = await month.locator("strong").innerText();
    assert.equal(await page.locator(".story-value").innerText(), preview);
    await page.locator("#storyNext").click();
    assert.equal(await page.locator("#storyTitle").innerText(), preview);
    await page.locator("#storyExplanation summary").click();
    assert.match(
      await page.locator("#storyMethod").innerText(),
      /полных сумм|не меньше восьми дат/,
    );
    await page.setViewportSize({ width: 360, height: 800 });
    await page.screenshot({
      path: "artifacts/stories-v2/comparison-explanation.png",
    });
    const sourceOptions = page.locator("#storySourceOptions button");
    assert.equal(await sourceOptions.count(), 2);
    assert.match(await sourceOptions.nth(0).innerText(), /Этот месяц/);
    assert.match(await sourceOptions.nth(1).innerText(), /Прошлый месяц/);
    await sourceOptions.nth(0).click();
    assert.equal(await page.locator("#analysisDetails .entry").count(), 15);
    assert.match(
      await page.locator("#analysisDetailsBody").innerText(),
      /Всего:/,
    );
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#storyViewer").isVisible(), true);
    assert.equal(await page.locator("#storyTitle").innerText(), preview);
    await page.locator("#storySourceOptions button").nth(1).click();
    assert.equal(await page.locator("#analysisDetails .entry").count(), 16);
    assert.match(
      await page.locator("#analysisDetailsBody").innerText(),
      /Всего:/,
    );
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#storyTitle").innerText(), preview);
    await page.keyboard.press("Escape");
    assert.equal(
      await page.evaluate(() => document.activeElement?.dataset.pack),
      "month-2026-11-01",
    );
    state.months["2026-10"].expenses[0].amount += 500;
    await page.reload();
    await month.click();
    const changedPreview = await month.locator("strong").innerText();
    assert.notEqual(changedPreview, preview);
    assert.equal(await page.locator("#storyTitle").innerText(), changedPreview);
    await page.locator("#storyExplanation summary").click();
    assert.match(await page.locator("#storyMethod").innerText(), /версия 2/);
    await page.keyboard.press("Escape");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.locator("#storyAll").click();
    await page.locator('#storyArchive [data-pack="month-2026-11-01"]').click();
    const box = await page.locator("#storyViewer").boundingBox();
    assert.equal(box.width, 360);
    assert.equal(box.height, 800);
    while ((await page.locator("#storyTitle").innerText()) !== "Твой ноябрь")
      await page.locator("#storyPrev").click();
    const canvas = await page.locator("#storyCanvas").boundingBox();
    const x = canvas.x + canvas.width * 0.8,
      y = canvas.y + canvas.height * 0.5;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 100, y);
    await page.mouse.up();
    assert.equal(await page.locator("#storyTitle").innerText(), changedPreview);
    while (
      (await page.locator("#storyNext").getAttribute("aria-label")) !==
      "Завершить просмотр"
    )
      await page.locator("#storyNext").click();
    await page.locator("#storyNext").click();
    await page
      .locator('#storyArchive [data-pack="month-2026-11-01"].seen')
      .waitFor();
    assert.equal(
      await page.evaluate(
        () =>
          JSON.parse(
            localStorage.getItem("financial-stories:v1:first:month-2026-11-01"),
          ).complete,
      ),
      true,
    );
    await page.keyboard.press("Escape");
    if (await page.locator("#accountMenuToggle").count()) {
      await page.waitForFunction(() =>
        matchMedia("(max-width: 680px)").matches &&
        document.querySelector("#accountMenu").contains(document.querySelector("#logout")),
      );
      await page.locator("#accountMenuToggle").click();
    }
    await page.locator("#logout").click();
    await page.locator("#auth").waitFor({ state: "visible" });
    authenticated = true;
    login = "second";
    await page.reload();
    await month.click();
    assert.match(await page.locator("#storyTitle").innerText(), /ноябрь/);
    assert.equal(
      await page.evaluate(
        () =>
          JSON.parse(
            localStorage.getItem(
              "financial-stories:v1:second:month-2026-11-01",
            ),
          ).position,
      ),
      0,
    );
    assert.equal(
      await page.evaluate(
        () =>
          JSON.parse(
            localStorage.getItem("financial-stories:v1:first:month-2026-11-01"),
          ).complete,
      ),
      true,
    );
    await page.keyboard.press("Escape");
    await page.evaluate(() =>
      localStorage.setItem(
        "financial-stories:v1:second:month-2026-11-01",
        JSON.stringify({ position: 999, complete: false }),
      ),
    );
    await page.reload();
    await month.click();
    assert.equal(
      await page.locator("#storyNext").getAttribute("aria-label"),
      "Завершить просмотр",
    );
    await page.keyboard.press("Escape");
    const previousRows = [
        {
          id: "review-home-before-1",
          date: "2026-10-26",
          category: "Дом",
          note: "Крупная покупка",
          amount: 100000,
          week: 0,
        },
        {
          id: "review-home-before-2",
          date: "2026-10-27",
          category: "Дом",
          note: "Покупки для дома",
          amount: 40000,
          week: 0,
        },
      ],
      currentRows = [
        {
          id: "review-home-current",
          date: "2026-11-02",
          category: "Дом",
          note: "Крупная покупка",
          amount: 310000,
          week: 0,
        },
      ];
    for (let i = 0; i < 7; i++) {
      const beforeDate = new Date(Date.UTC(2026, 9, 26 + i))
          .toISOString()
          .slice(0, 10),
        currentDate = new Date(Date.UTC(2026, 10, 2 + i))
          .toISOString()
          .slice(0, 10);
      previousRows.push({
        id: `review-groceries-before-${i}`,
        date: beforeDate,
        category: "Продукты",
        note: "Продукты",
        amount: 94285 + (i < 5 ? 1 : 0),
        week: 0,
      });
      currentRows.push({
        id: `review-groceries-current-${i}`,
        date: currentDate,
        category: "Продукты",
        note: "Продукты",
        amount: 98571 + (i < 3 ? 1 : 0),
        week: 0,
      });
    }
    state.months["2026-10"].expenses = previousRows.filter((item) =>
      item.date.startsWith("2026-10"),
    );
    state.months["2026-11"].expenses = [
      ...previousRows.filter((item) => item.date.startsWith("2026-11")),
      ...currentRows,
    ];
    await page.reload();
    const weeklyCard = page.locator(
        '#storyFeed [data-pack="week-2026-11-02"]',
      ),
      weeklyPreview = await weeklyCard.locator("strong").innerText();
    assert.match(weeklyPreview.replace(/[\s\u00a0\u202f]/g, ""), /2000/);
    await weeklyCard.click();
    assert.match(
      (await page.locator(".story-value").innerText()).replace(
        /[\s\u00a0\u202f]/g,
        "",
      ),
      /2000/,
    );
    await page.locator("#storyNext").click();
    const largestCaption = (await page.locator(".story-caption").innerText()).replace(
      /[\s\u00a0\u202f]/g,
      "",
    );
    assert.match(largestCaption, /8000.*10000.*2000.*2100.*100/);
    assert.match(
      (await page.locator(".story-value").innerText()).replace(
        /[\s\u00a0\u202f]/g,
        "",
      ),
      /2000/,
    );
    const purchaseSources = page.locator("#storySourceOptions button");
    assert.equal(await purchaseSources.count(), 4);
    await purchaseSources.nth(0).click();
    assert.equal(await page.locator("#analysisDetails .entry").count(), 8);
    await page.keyboard.press("Escape");
    await purchaseSources.nth(1).click();
    assert.equal(await page.locator("#analysisDetails .entry").count(), 9);
    await page.keyboard.press("Escape");
    await purchaseSources.nth(2).click();
    assert.equal(await page.locator("#analysisDetails .entry").count(), 1);
    await page.keyboard.press("Escape");
    await purchaseSources.nth(3).click();
    assert.equal(await page.locator("#analysisDetails .entry").count(), 1);
    await page.keyboard.press("Escape");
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
