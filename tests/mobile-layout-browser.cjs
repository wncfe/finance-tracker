const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { once } = require("node:events");
const { createServer } = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

(async () => {
  const expected = process.env.PORCELAIN_EXPECT_HISTORY_LAYOUT || "after";
  assert.ok(["before", "after"].includes(expected));
  const captureDir = process.env.PORCELAIN_CAPTURE_DIR || "";
  const categories = [
    "Кофейни",
    "Покупки",
    "Кафе",
    "Транспорт",
    "Супермаркеты",
    "Дом",
  ];
  const makeExpenses = (prefix, month, count) =>
    Array.from({ length: count }, (_, index) => ({
      id: prefix + "-" + index,
      date: month + (index % 2 ? "-01" : "-02"),
      category: categories[index % categories.length],
      note: "Синтетическая операция " + String(index + 1).padStart(2, "0"),
      amount: 12345 + index * 1379,
      week: 0,
    }));
  const decemberExpenses = makeExpenses("dec", "2026-12", 30);
  const state = {
    months: {
      "2026-11": {
        budget: 5000000,
        weeks: [{ start: 1, end: 30, days: 30, limit: 5000000, closed: false }],
        expenses: makeExpenses("nov", "2026-11", 12),
      },
      "2026-12": {
        budget: 8000000,
        weeks: [
          { start: 1, end: 6, days: 6, limit: 4000000, closed: false },
          { start: 7, end: 13, days: 7, limit: 2000000, closed: false },
          { start: 14, end: 20, days: 7, limit: 1000000, closed: false },
          { start: 21, end: 27, days: 7, limit: 600000, closed: false },
          { start: 28, end: 31, days: 4, limit: 400000, closed: false },
        ],
        expenses: decemberExpenses,
      },
    },
    merchants: [],
    userCategories: [],
  };
  const assetRoot = path.resolve("web");
  const server = createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    const relative = pathname.replace(/^\/+/, "") || "index.html";
    const file = path.resolve(assetRoot, relative);
    if (!file.startsWith(assetRoot + path.sep)) {
      res.writeHead(403);
      return res.end();
    }
    try {
      const body = await fs.readFile(file);
      const ext = path.extname(file).slice(1);
      res.writeHead(200, {
        "Content-Type": {
          html: "text/html",
          js: "text/javascript",
          css: "text/css",
          json: "application/json",
          svg: "image/svg+xml",
          woff2: "font/woff2",
        }[ext] || "application/octet-stream",
        "Content-Security-Policy": "default-src 'self'; style-src 'self'; script-src 'self'",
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
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-12-02T07:00:00Z"));
    await page.route("**/api/**", (route) =>
      route.fulfill({
        status: 200,
        json: {
          login: "porcelain-synthetic-layout-review",
          state,
          revision: 1,
          today: "2026-12-02",
          timeZone: "Asia/Yekaterinburg",
        },
      }),
    );
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.locator("#dashboard").waitFor({ state: "visible" });
    await page.locator("#tab-history").click();
    await page.locator("#history .entry").last().waitFor();
    assert.equal(await page.locator("#history .entry").count(), decemberExpenses.length);
    assert.ok(await page.locator("#historyChart").count());
    assert.ok((await page.locator("#historyChart .history-ring-segment").count()) > 0);

    const originalCount = await page.locator("#history .entry").count();
    const firstCategory = page.locator("#historyCategories .history-category").first();
    await firstCategory.click();
    assert.equal(await firstCategory.getAttribute("aria-pressed"), "true");
    assert.ok((await page.locator("#history .entry").count()) < originalCount);
    await page.locator("#historyClearCategory").click();
    assert.equal(await page.locator("#history .entry").count(), originalCount);

    const periodBeforeSwipe = await page.locator("#historyPeriod").textContent();
    const ring = await page.locator("#historyRing").boundingBox();
    assert.ok(ring);
    await page.mouse.move(ring.x + ring.width / 2, ring.y + ring.height / 2);
    await page.mouse.down();
    await page.mouse.move(ring.x + ring.width / 2 + 120, ring.y + ring.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(
      (before) => document.querySelector("#historyPeriod").textContent !== before,
      periodBeforeSwipe,
    );
    await page.locator("#historyNext").click();
    await page.waitForFunction(
      (before) => document.querySelector("#historyPeriod").textContent === before,
      periodBeforeSwipe,
    );
    assert.ok(await page.locator("#historyChart").count());
    assert.ok((await page.locator("#historyChart .history-ring-segment").count()) > 0);

    async function checkBottom(width, height, variant, captureName, clickRow) {
      await page.setViewportSize({ width, height });
      await page.locator("#tab-history").click();
      await page.locator("#history .entry").last().waitFor();
      await page.evaluate(() => {
        const scroller = document.scrollingElement;
        scroller.scrollTop = scroller.scrollHeight;
      });
      const metrics = await page.evaluate(() => {
        const scroller = document.scrollingElement;
        const entries = [...document.querySelectorAll("#history .entry")];
        const last = entries.at(-1);
        const amount = last.querySelector("strong");
        const row = last.getBoundingClientRect();
        const amountRect = amount.getBoundingClientRect();
        const tabs = document.querySelector("#mobileTabs").getBoundingClientRect();
        const amountPoint = {
          x: amountRect.left + amountRect.width / 2,
          y: amountRect.top + amountRect.height / 2,
        };
        const hit = document.elementFromPoint(amountPoint.x, amountPoint.y);
        const hitEntry = hit?.closest("[data-expense-id]");
        const panel = document.querySelector("#panel-history");
        const list = document.querySelector("#history");
        return {
          variant: "",
          viewport: [innerWidth, innerHeight],
          scrollContainer: scroller === document.documentElement ? "html" :
            scroller === document.body ? "body" : scroller.id || scroller.tagName,
          scrollTop: scroller.scrollTop,
          maxScroll: scroller.scrollHeight - scroller.clientHeight,
          rootOverflowY: getComputedStyle(scroller).overflowY,
          panelOverflowY: getComputedStyle(panel).overflowY,
          listOverflowY: getComputedStyle(list).overflowY,
          dashboardPaddingBottom: getComputedStyle(document.querySelector("#dashboard")).paddingBottom,
          entries: entries.length,
          lastId: last.dataset.expenseId,
          row: { top: row.top, bottom: row.bottom, height: row.height },
          amount: { top: amountRect.top, bottom: amountRect.bottom, text: amount.textContent.trim() },
          tabs: { top: tabs.top, bottom: tabs.bottom, height: tabs.height },
          gap: tabs.top - row.bottom,
          amountGap: tabs.top - amountRect.bottom,
          hitTarget: hit?.id || hit?.closest("button")?.id || hit?.tagName || null,
          hitEntryId: hitEntry?.dataset.expenseId || null,
          amountPoint,
        };
      });
      metrics.variant = variant;
      console.log("History bottom geometry " + JSON.stringify(metrics));
      assert.equal(metrics.scrollContainer, "html", "History uses document scrolling");
      assert.equal(metrics.panelOverflowY, "visible", "History panel is not a nested scroller");
      assert.equal(metrics.listOverflowY, "visible", "operation list is not a nested scroller");
      assert.ok(metrics.maxScroll > 0, "document can scroll at " + width + "x" + height);
      assert.ok(metrics.tabs.bottom <= height + 0.5, "bottom bar is inside viewport");
      if (expected === "after") {
        assert.ok(metrics.gap >= 16, "last operation is above hotbar with breathing room: " + JSON.stringify(metrics));
        assert.ok(metrics.amountGap >= 16, "last amount is above hotbar with breathing room");
        assert.ok(metrics.row.top >= 0 && metrics.row.bottom <= metrics.tabs.top - 16);
        assert.equal(metrics.hitEntryId, metrics.lastId, "last amount hit-test reaches its operation row");
      }
      if (captureDir) {
        await fs.mkdir(captureDir, { recursive: true });
        await page.screenshot({
          path: path.join(captureDir, captureName),
        });
      }
      if (clickRow && expected === "after") {
        await page.touchscreen.tap(metrics.amountPoint.x, metrics.amountPoint.y);
        await page.locator("#expenseDetails").waitFor({ state: "visible" });
        assert.match(
          await page.locator("#expenseDetailsTitle").textContent(),
          /Синтетическая операция/,
        );
        assert.equal(await page.locator("#expenseDetailsEdit").isVisible(), true);
        await page.locator("#expenseDetailsClose").click();
        await page.locator("#expenseDetails").waitFor({ state: "hidden" });
        assert.equal(
          await page.locator('#history [data-expense-id="' + metrics.lastId + '"]').count(),
          1,
          "return from operation details keeps the original row",
        );
      }
    }

    for (const [width, height] of [[320, 640], [390, 700], [320, 844], [390, 844]]) {
      const name = "history-filled-" + width + "x" + height + ".png";
      await checkBottom(width, height, "filled", name, width === 320 && height === 640);
      const row = await page.evaluate(() => {
        const r = document.querySelector("#history .entry:last-child");
        return Boolean(r);
      });
      assert.equal(row, true);
    }

    const fullList = [...decemberExpenses];
    state.months["2026-12"].expenses = fullList.slice(0, 2);
    await page.reload();
    await page.locator("#dashboard").waitFor({ state: "visible" });
    for (const [width, height] of [[320, 640], [390, 700]]) {
      await checkBottom(
        width,
        height,
        "short",
        "history-short-" + width + "x" + height + ".png",
        width === 390,
      );
    }

    state.months["2026-12"].expenses = fullList;
    await page.reload();
    await page.locator("#dashboard").waitFor({ state: "visible" });
    for (const [width, height] of [[320, 640], [390, 700]]) {
      await page.setViewportSize({ width, height });
      await page.locator("#tab-overview").click();
      await page.evaluate(() => {
        const scroller = document.scrollingElement;
        scroller.scrollTop = scroller.scrollHeight;
      });
      const overview = await page.evaluate(() => {
        const row = document.querySelector("#weekCalendarDays li:last-child");
        const tabs = document.querySelector("#mobileTabs").getBoundingClientRect();
        const r = row.getBoundingClientRect();
        return { rowBottom: r.bottom, tabsTop: tabs.top, gap: tabs.top - r.bottom };
      });
      assert.ok(overview.gap >= 16, "Overview final calendar day stays above hotbar: " + JSON.stringify(overview));

      await page.locator("#tab-analytics").click();
      await page.locator("#habits").waitFor();
      await page.evaluate(() => {
        const scroller = document.scrollingElement;
        scroller.scrollTop = scroller.scrollHeight;
      });
      const analytics = await page.evaluate(() => {
        const items = [...document.querySelector("#habits").children];
        const last = items.at(-1) || document.querySelector("#habits");
        const r = last.getBoundingClientRect();
        const tabs = document.querySelector("#mobileTabs").getBoundingClientRect();
        return { lastBottom: r.bottom, tabsTop: tabs.top, gap: tabs.top - r.bottom };
      });
      assert.ok(analytics.gap >= 16, "Analytics final row stays above hotbar: " + JSON.stringify(analytics));
    }

    await page.setViewportSize({ width: 1440, height: 1000 });
    if (expected === "after") {
      await page.waitForFunction(() => {
        const month = document.querySelector(".monthnav"),
          desktopSlot = document.querySelector("#monthDesktopSlot"),
          settings = document.querySelector("#settingsOpen");
        return !matchMedia("(max-width: 680px)").matches &&
          desktopSlot.previousElementSibling === month &&
          !document.querySelector("#accountMenu").contains(settings);
      });
    }
    await page.evaluate(() => { document.scrollingElement.scrollTop = 0; });
    await page.locator("#tab-overview").click();
    const desktop = await page.evaluate(() => {
      const month = document.querySelector(".monthnav"),
        desktopSlot = document.querySelector("#monthDesktopSlot"),
        headerSlot = document.querySelector("#monthHeaderSlot"),
        toggle = document.querySelector("#accountMenuToggle");
      return {
        navPosition: getComputedStyle(document.querySelector("#mobileTabs")).position,
        monthInDesktopSlot: desktopSlot ? desktopSlot.previousElementSibling === month : null,
        monthInHeader: headerSlot ? headerSlot.contains(month) : null,
        menuToggleDisplay: toggle ? getComputedStyle(toggle).display : null,
        overflow: document.documentElement.scrollWidth <= innerWidth,
      };
    });
    assert.notEqual(desktop.navPosition, "fixed");
    if (expected === "after") {
      assert.equal(desktop.monthInDesktopSlot, true);
      assert.equal(desktop.monthInHeader, false);
      assert.equal(desktop.menuToggleDisplay, "none");
    }
    assert.equal(desktop.overflow, true);
    assert.deepEqual(errors, []);
    console.log(
      "Mobile layout regression checks passed (" + expected + ")" +
        (captureDir ? "; screenshots: " + captureDir : ""),
    );
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
