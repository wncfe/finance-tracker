const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { once } = require("node:events");
const { createServer } = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

(async () => {
  const expected = process.env.PORCELAIN_EXPECT_COMPOSITION || "after";
  assert.ok(["before", "after"].includes(expected));
  const captureDir = process.env.PORCELAIN_CAPTURE_DIR || "";
  const expenses = [];
  for (const month of ["2026-10", "2026-11"]) {
    const lastDay = month === "2026-10" ? 31 : 30;
    for (let day = 1; day <= lastDay; day++) {
      expenses.push({
        id: "ex-" + month + "-" + day,
        date: month + "-" + String(day).padStart(2, "0"),
        category: day % 2 ? "Кофейни" : "Покупки",
        note: "Кофе тест",
        amount: (day + 1) * 10000,
        week: 0,
      });
    }
  }
  const decemberExpenses = [
    { id: "dec-1", date: "2026-12-01", category: "Супермаркеты", note: "Пятёрочка", amount: 1370000, week: 0 },
    { id: "dec-2", date: "2026-12-02", category: "Кофейни", note: "Кофейня", amount: 1087000, week: 0 },
    { id: "dec-3", date: "2026-12-08", category: "Покупки", note: "Магазин", amount: 1820000, week: 1 },
    { id: "dec-4", date: "2026-12-12", category: "Кафе", note: "Обед", amount: 1899000, week: 1 },
  ];
  const state = {
    months: {
      "2026-10": {
        budget: 5000000,
        weeks: [{ start: 1, end: 31, days: 31, limit: 5000000, closed: false }],
        expenses: expenses.filter((item) => item.date.startsWith("2026-10")),
      },
      "2026-11": {
        budget: 5000000,
        weeks: [{ start: 1, end: 30, days: 30, limit: 5000000, closed: false }],
        expenses: expenses.filter((item) => item.date.startsWith("2026-11")),
      },
      "2026-12": {
        budget: 8000000,
        weeks: [
          { start: 1, end: 6, days: 6, limit: 3000000, closed: false },
          { start: 7, end: 13, days: 7, limit: 4000000, closed: false },
          { start: 14, end: 20, days: 7, limit: 500000, closed: false },
          { start: 21, end: 27, days: 7, limit: 300000, closed: false },
          { start: 28, end: 31, days: 4, limit: 200000, closed: false },
        ],
        expenses: decemberExpenses,
      },
    },
    merchants: [],
    userCategories: [],
  };
  let authenticated = true;
  let savedAction = null;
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
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-12-02T07:00:00Z"));
    await page.route("**/api/**", (route) => {
      const endpoint = new URL(route.request().url()).pathname;
      if (endpoint === "/api/logout") authenticated = false;
      if (endpoint === "/api/action") {
        savedAction = route.request().postDataJSON();
        return route.fulfill({
          status: 200,
          json: { login: "porcelain-synthetic-review", state, revision: 2, today: "2026-12-02", timeZone: "Asia/Yekaterinburg" },
        });
      }
      const guest = endpoint === "/api/state" && !authenticated;
      return route.fulfill({
        status: guest ? 401 : 200,
        json: guest
          ? { error: "Войдите в аккаунт" }
          : {
              login: "porcelain-synthetic-review",
              state,
              revision: 1,
              today: "2026-12-02",
              timeZone: "Asia/Yekaterinburg",
            },
      });
    });
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page.locator("#dashboard").waitFor({ state: "visible" });
    await page.locator("#panel-overview").waitFor({ state: "visible" });
    await page.locator("#storyShelf").waitFor({ state: "visible" });
    assert.equal(await page.locator("dialog[open]").count(), 0);
    assert.equal(await page.locator("#monthForecast").isVisible(), true);
    assert.equal(await page.locator("#weekForecast").isVisible(), true);
    assert.equal(await page.locator(".monthnav .picker-trigger").isVisible(), true);
    assert.ok((await page.locator("#weeks .week-row").count()) > 0);
    assert.equal(await page.locator("#weekCalendarDays li").count(), 6);
    assert.equal(
      await page.locator('#weekCalendarDays [aria-current="date"] time').getAttribute("datetime"),
      "2026-12-02",
    );
    assert.equal(await page.locator("#quickopen").getAttribute("aria-label"), "Добавить расход");

    const readComposition = () =>
      page.locator("#panel-overview").evaluate((panel) => ({
        order: [...panel.children]
          .map((element) => {
            if (element.id === "storyShelf") return "stories";
            if (element.classList.contains("budget-cards")) return "budget";
            if (element.classList.contains("dashboard-actions")) return "quick-add";
            if (element.classList.contains("overview-details")) return "details";
            return null;
          })
          .filter(Boolean),
        quickInOverview: panel.contains(document.querySelector("#quickopen")),
        quickInTop: document.querySelector(".top").contains(document.querySelector("#quickopen")),
      }));
    const verifyComposition = async (width) => {
      const actual = await readComposition();
      const mobileComposition = width <= 680;
      assert.deepEqual(
        actual.order,
        mobileComposition
          ? ["budget", "quick-add", "stories", "details"]
          : ["stories", "budget", "details"],
        expected + " DOM composition at " + width,
      );
      assert.equal(actual.quickInOverview, mobileComposition);
      assert.equal(actual.quickInTop, !mobileComposition);
      assert.equal(await page.locator("#quickopen").count(), 1);
      if (mobileComposition) {
        assert.match(await page.locator("#quickopen").innerText(), /Добавить расход/);
      }
    };

    const readBudgetGeometry = () =>
      page.evaluate(() => {
        const normalizedText = (value) =>
          value.replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
        const readAmount = (element, container) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const lines = [...range.getClientRects()];
          const text = range.getBoundingClientRect();
          const bounds = container.getBoundingClientRect();
          return {
            text: normalizedText(element.innerText),
            lineCount: lines.length,
            whiteSpace: getComputedStyle(element).whiteSpace,
            fontSize: parseFloat(getComputedStyle(element).fontSize),
            fits: text.left >= bounds.left - 1 && text.right <= bounds.right + 1,
            rect: { left: text.left, right: text.right, top: text.top, bottom: text.bottom },
          };
        };
        const monthElement = document.querySelector("#balance");
        const weekElement = document.querySelector("#weekBalance");
        const icon = document
          .querySelector(".week-budget .budget-card-heading img")
          .getBoundingClientRect();
        const weekRange = document.createRange();
        weekRange.selectNodeContents(weekElement);
        const weekText = weekRange.getBoundingClientRect();
        const overlaps = (a, b) =>
          a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        return {
          month: readAmount(monthElement, document.querySelector(".month-budget")),
          week: {
            ...readAmount(weekElement, document.querySelector(".week-budget")),
            iconOverlap: overlaps(icon, weekText),
          },
        };
      });
    const assertBudgetGeometry = async (monthText, weekText) => {
      const geometry = await readBudgetGeometry();
      assert.equal(geometry.month.text, monthText, "full grouped month amount");
      assert.equal(geometry.week.text, weekText, "full grouped week amount");
      for (const [name, amount] of Object.entries(geometry)) {
        assert.equal(amount.whiteSpace, "nowrap", name + " amount does not wrap");
        assert.equal(amount.lineCount, 1, name + " amount stays on one line");
        assert.equal(amount.fits, true, name + " amount fits inside its card");
      }
      assert.equal(geometry.week.iconOverlap, false, "week amount clears the calendar icon");
      return geometry;
    };
    const verifyMonthSelector = async (width) => {
      const trigger = page.locator("#monthHeaderSlot .monthnav .picker-trigger");
      assert.equal(await trigger.locator(".picker-month-label").innerText(), "Декабрь");
      assert.equal(await trigger.locator(".picker-month-name").innerText(), "Декабрь");
      assert.match(await trigger.getAttribute("aria-label"), /Декабрь 2026/);
      assert.equal(
        await trigger.locator(".picker-month-year").evaluate((element) => getComputedStyle(element).display),
        "none",
        "year stays in the accessible label and picker dialog",
      );
      const arrows = await page.evaluate(() =>
        ["prev", "next"].map((id) => {
          const element = document.getElementById(id);
          const rect = element.getBoundingClientRect();
          const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return {
            id,
            width: rect.width,
            height: rect.height,
            hit: target?.closest("#" + id) === element,
          };
        }),
      );
      for (const arrow of arrows) {
        assert.ok(arrow.width >= 28, arrow.id + " month arrow keeps a reachable width");
        assert.ok(arrow.height >= 36, arrow.id + " month arrow keeps a reachable height");
        assert.equal(arrow.hit, true, arrow.id + " month arrow receives a hit-test");
      }
      await page.locator("#prev").click();
      assert.equal(await trigger.locator(".picker-month-label").innerText(), "Ноябрь");
      assert.match(await trigger.getAttribute("aria-label"), /Ноябрь 2026/);
      await page.locator("#next").click();
      assert.equal(await trigger.locator(".picker-month-label").innerText(), "Декабрь");
      await trigger.click();
      assert.equal(await page.locator(".picker[open] .picker-head strong").innerText(), "2026");
      await page.locator(".picker[open] .picker-cancel").click();
      assert.equal(await page.locator("dialog[open]").count(), 0);
      console.log("Month selector geometry passed at " + width + "px");
    };

    await verifyComposition(1440);
    if (captureDir) {
      await fs.mkdir(captureDir, { recursive: true });
      await page.screenshot({ path: path.join(captureDir, "desktop.png") });
    }
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForFunction(() => {
        const panel = document.querySelector("#panel-overview"),
          action = document.querySelector("#quickopen").parentElement.parentElement,
          order = [...panel.children].map((node) => node.id || node.className);
        return matchMedia("(max-width: 680px)").matches
          ? action === panel && order.indexOf("budget-cards") < order.indexOf("dashboard-actions")
          : action === document.querySelector(".top");
      });
      await page.locator("#mobileTabs").waitFor({ state: "visible" });
      await page.locator("#storyShelf").waitFor({ state: "visible" });
      await verifyComposition(width);
      if (expected === "after") {
        const headerState = await page.evaluate(() => ({
          monthCount: document.querySelectorAll("#month").length,
          monthInHeader: document.querySelector("#monthHeaderSlot .monthnav") !== null,
          monthInDesktopSlot: document.querySelector("#monthDesktopSlot .monthnav") !== null,
          headerHeight: document.querySelector("header").getBoundingClientRect().height,
          menuLabel: document.querySelector("#accountMenuToggle").getAttribute("aria-label"),
          menuControlsUnique: ["settingsOpen", "companionOpen", "logout"].every(
            (id) => document.querySelectorAll("#" + id).length === 1 &&
              document.querySelector("#" + id).closest("#accountMenu"),
          ),
        }));
        assert.equal(headerState.monthCount, 1);
        assert.equal(headerState.monthInHeader, true);
        assert.equal(headerState.monthInDesktopSlot, false);
        assert.equal(headerState.headerHeight, width <= 370 ? 84 : 78);
        assert.equal(headerState.menuLabel, "Дополнительные действия");
        assert.equal(headerState.menuControlsUnique, true);
        await verifyMonthSelector(width);
        await assertBudgetGeometry("18 240 ₽", "5 430 ₽");
      }
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        "no horizontal overflow at " + width,
      );
      const navigation = await page.locator("#mobileTabs").evaluate((nav) => ({
        name: nav.getAttribute("aria-label"),
        role: nav.getAttribute("role"),
        tabs: [...nav.querySelectorAll("[data-tab]")].map((tab) => ({
          id: tab.id,
          label: tab.textContent.trim(),
          dataTab: tab.dataset.tab,
          role: tab.getAttribute("role"),
          controls: tab.getAttribute("aria-controls"),
          selected: tab.getAttribute("aria-selected"),
          tabIndex: tab.tabIndex,
          iconHidden: tab.querySelector(".mobile-tab-icon")?.getAttribute("aria-hidden"),
          iconCount: tab.querySelectorAll("svg").length,
        })),
      }));
      assert.equal(navigation.name, "Разделы бюджета");
      assert.equal(navigation.role, "tablist");
      assert.deepEqual(
        navigation.tabs.map((tab) => [tab.id, tab.label, tab.dataTab]),
        [
          ["tab-overview", "Обзор", "overview"],
          ["tab-history", "История", "history"],
          ["tab-analytics", "Аналитика", "analytics"],
        ],
      );
      assert.ok(navigation.tabs.every((tab) => tab.role === "tab"));
      assert.ok(navigation.tabs.every((tab) => tab.iconHidden === "true" && tab.iconCount === 1));
      assert.deepEqual(navigation.tabs.map((tab) => tab.controls), [
        "panel-overview",
        "panel-history",
        "panel-analytics",
      ]);
      assert.deepEqual(navigation.tabs.map((tab) => tab.tabIndex), [0, -1, -1]);
      assert.deepEqual(navigation.tabs.map((tab) => tab.selected), ["true", "false", "false"]);
      if (expected === "after") {
        assert.equal(
          await page.locator("#tab-overview").evaluate((tab) => getComputedStyle(tab).backgroundColor),
          "rgba(0, 0, 0, 0)",
          "the active tab button stays transparent",
        );
        const activeIcon = await page.locator("#tab-overview .mobile-tab-icon").evaluate((icon) => {
          const rect = icon.getBoundingClientRect();
          return {
            background: getComputedStyle(icon).backgroundColor,
            width: rect.width,
            height: rect.height,
          };
        });
        assert.notEqual(activeIcon.background, "rgba(0, 0, 0, 0)", "active icon pill is visible");
        assert.equal(activeIcon.width, 46);
        assert.equal(activeIcon.height, 29);
      }
      assert.equal(
        await page.locator("#tab-overview").evaluate((tab) => {
          const box = tab.getBoundingClientRect();
          return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest("#tab-overview") === tab;
        }),
        true,
        "active navigation target receives a tap at " + width,
      );

      await page.locator("#tab-overview").focus();
      await page.keyboard.press("End");
      assert.equal(await page.evaluate(() => document.activeElement.id), "tab-analytics");
      assert.equal(await page.locator("#tab-analytics").getAttribute("aria-selected"), "true");
      await page.keyboard.press("Home");
      assert.equal(await page.evaluate(() => document.activeElement.id), "tab-overview");
      assert.equal(await page.locator("#panel-overview").isVisible(), true);
      await page.locator("#next").focus();
      await page.keyboard.press("Tab");
      if (expected === "after") {
        assert.equal(await page.evaluate(() => document.activeElement.id), "accountMenuToggle");
        await page.keyboard.press("Enter");
        assert.equal(await page.evaluate(() => document.activeElement.id), "settingsOpen");
        assert.equal(await page.locator("#accountMenuToggle").getAttribute("aria-expanded"), "true");
        await page.keyboard.press("Escape");
        assert.equal(await page.evaluate(() => document.activeElement.id), "accountMenuToggle");
        assert.equal(await page.locator("#accountMenuToggle").getAttribute("aria-expanded"), "false");
        await page.keyboard.press("Tab");
        assert.equal(await page.evaluate(() => document.activeElement.id), "tab-overview");
        await page.keyboard.press("Tab");
      }
      assert.equal(await page.evaluate(() => document.activeElement.id), "quickopen");
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => document.activeElement.id), "storyAll");
      await page.evaluate(() => { document.scrollingElement.scrollTop = 0; });
      const boxes = await page.evaluate(() => {
        const rect = (selector) => {
          const { x, y, width, height, bottom } = document.querySelector(selector).getBoundingClientRect();
          return { x, y, width, height, bottom };
        };
        return {
          month: rect(".monthnav .picker-trigger"),
          budget: rect(".budget-cards"),
          quick: rect("#quickopen"),
          story: rect("#storyShelf"),
          tabs: rect("#mobileTabs"),
        };
      });
      if (expected === "after") {
        assert.ok(boxes.month.y < boxes.budget.y, "month header precedes budget visually");
        assert.ok(boxes.budget.bottom <= boxes.quick.y, "budget precedes quick-add visually");
        assert.ok(boxes.quick.bottom <= boxes.story.y, "quick-add precedes Stories visually");
        const budgetGap = boxes.quick.y - boxes.budget.bottom;
        const storiesGap = boxes.story.y - boxes.quick.bottom;
        assert.ok(budgetGap >= 13 && budgetGap <= 17, "budget to quick-add prototype spacing: " + budgetGap);
        assert.ok(storiesGap >= 21 && storiesGap <= 27, "quick-add to Stories prototype spacing: " + storiesGap);
        const amounts = await page.evaluate(() => {
          const month = document.querySelector("#balance");
          const week = document.querySelector("#weekBalance");
          const within = (amount, card) => {
            const a = amount.getBoundingClientRect(), c = card.getBoundingClientRect();
            return a.left >= c.left && a.right <= c.right;
          };
          return {
            month: month.textContent,
            week: week.textContent,
            monthExact: month.getAttribute("aria-label"),
            weekExact: week.getAttribute("aria-label"),
            monthInside: within(month, document.querySelector(".month-budget")),
            weekInside: within(week, document.querySelector(".week-budget")),
            forecastsVisible: ["#monthForecast", "#weekForecast"].every(
              (selector) => document.querySelector(selector).getClientRects().length > 0,
            ),
            forecastOpacity: getComputedStyle(document.querySelector("#monthForecast")).opacity,
          };
        });
        assert.equal(amounts.month.includes(","), false, "mobile month balance omits kopeks");
        assert.equal(amounts.week.includes(","), false, "mobile week balance omits kopeks");
        assert.match((amounts.monthExact || "").replace(/\s+/g, " "), /18 240 ₽$/);
        assert.match((amounts.weekExact || "").replace(/\s+/g, " "), /5 430 ₽$/);
        assert.equal(amounts.monthInside, true);
        assert.equal(amounts.weekInside, true);
        assert.equal(amounts.forecastsVisible, true);
        assert.ok(Number(amounts.forecastOpacity) > 0 && Number(amounts.forecastOpacity) < 1);
      } else {
        assert.ok(boxes.month.y < boxes.budget.y, "baseline month header precedes budget visually");
        assert.ok(boxes.budget.bottom <= boxes.quick.y, "baseline budget precedes quick-add visually");
        assert.ok(boxes.quick.bottom <= boxes.story.y, "baseline quick-add precedes Stories visually");
      }
      assert.ok(boxes.story.y < boxes.tabs.y, "Stories remain above fixed tabs");
      await page.evaluate(() => {
        document.scrollingElement.scrollTop = 0;
        document.activeElement.blur();
      });
      assert.equal(await page.locator("dialog[open]").count(), 0);
      if (expected === "after") {
        await page.locator("#accountMenuToggle").click();
        await page.locator("#settingsOpen").click();
        assert.equal(await page.locator("#panel-budget").isVisible(), true);
        assert.equal(await page.locator("#accountMenuToggle").getAttribute("aria-expanded"), "false");
        await page.locator("#tab-overview").click();
        assert.equal(await page.locator("#panel-overview").isVisible(), true);
      }
      if (captureDir) {
        await page.screenshot({
          path: path.join(captureDir, "overview-" + width + ".png"),
        });
      }
    }
    if (expected === "after") {
      state.months["2026-12"].budget = 987654321987;
      state.months["2026-12"].weeks[0].limit = 123456789012;
      await page.reload();
      await page.locator("#dashboard").waitFor({ state: "visible" });
      for (const width of [320, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await verifyComposition(width);
        const geometry = await readBudgetGeometry();
        assert.match(geometry.month.text, /^\d{1,3}(?: \d{3})+ ₽$/);
        assert.match(geometry.week.text, /^\d{1,3}(?: \d{3})+ ₽$/);
        assert.ok(geometry.month.fontSize < 40, "billion-scale month amount adapts to fit");
        assert.ok(geometry.week.fontSize <= 20, "billion-scale week amount adapts to fit");
        for (const [name, amount] of Object.entries(geometry)) {
          assert.equal(amount.whiteSpace, "nowrap", name + " stress amount does not wrap");
          assert.equal(amount.lineCount, 1, name + " stress amount stays on one line");
          assert.equal(amount.fits, true, name + " stress amount fits its card");
        }
        assert.equal(geometry.week.iconOverlap, false, "stress amount clears week calendar icon");
        if (captureDir) {
          await page.screenshot({
            path: path.join(captureDir, "overview-stress-" + width + ".png"),
          });
        }
      }
      state.months["2026-12"].budget = 8000000;
      state.months["2026-12"].weeks[0].limit = 3000000;
      await page.reload();
      await page.locator("#dashboard").waitFor({ state: "visible" });
    }
    for (const [width, height] of [[320, 640], [390, 700]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => { document.scrollingElement.scrollTop = 0; });
      await verifyComposition(width);
      assert.equal(await page.locator("dialog[open]").count(), 0);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        "short overview viewport has no horizontal overflow at " + width,
      );
      if (expected === "after") {
        await page.waitForFunction(() =>
          document.querySelector("#balance").getAttribute("aria-label")?.startsWith("Точный остаток"),
        );
        const gap = await page.evaluate(() => {
          const box = (selector) => document.querySelector(selector).getBoundingClientRect();
          return {
            budget: box(".budget-cards"),
            quick: box("#quickopen"),
            story: box("#storyShelf"),
          };
        });
        assert.ok(gap.quick.y - gap.budget.bottom >= 13);
        assert.ok(gap.story.y - gap.quick.bottom >= 21);
        assert.equal(await page.locator("#monthHeaderSlot .monthnav .picker-trigger").isVisible(), true);
        assert.equal(await page.locator("#mobileTabs").isVisible(), true);
      }
      if (captureDir) {
        await page.screenshot({
          path: path.join(captureDir, "overview-" + width + "x" + height + ".png"),
        });
      }
    }
    await page.locator(".monthnav .picker-trigger").click();
    await page.locator('.picker[open] [data-value="2026-11"]').click();
    assert.equal(await page.locator("#month").inputValue(), "2026-11");
    await page.locator("#quickopen").click();
    await page.locator("#quicktext").fill("кофе 250");
    await page.locator("#quickparse button").click();
    const quickDate = page.locator('#quickrows [data-field="date"]');
    await quickDate.waitFor({ state: "attached" });
    assert.equal(await quickDate.inputValue(), "2026-12-02");
    assert.equal(await page.locator("#quicksubmit").isEnabled(), true);
    await page.locator("#quicksubmit").click();
    await page.locator("#quickdialog").waitFor({ state: "hidden" });
    assert.equal(savedAction.action.month, "2026-11");
    assert.equal(savedAction.action.items[0].date, "2026-12-02");
    assert.equal(savedAction.action.items[0].amount, 25000);
    assert.equal(await page.locator("dialog[open]").count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      "Overview composition checks passed (" +
        expected +
        ")" +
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
