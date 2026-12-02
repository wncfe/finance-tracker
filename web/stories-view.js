"use strict";
const StoriesView = (() => {
  const S = FinancialStories,
    A = ExpenseAnalytics;
  const byId = (id) => document.getElementById(id);
  const viewer = byId("storyViewer"),
    archive = byId("storyArchive");
  const names = {
    daily: "Daily Stories",
    week: "Week Wrapped",
    month: "Month Wrapped",
  };
  const themes = {
    cover: "pine",
    bars: "lime",
    ring: "lilac",
    purchase: "peach",
    comparison: "sky",
    ranking: "sky",
    forecast: "lime",
    calendar: "night",
    final: "pine",
  };
  const covers = { month: "pine", week: "lime", daily: "lilac" };
  let packs = [],
    views = {},
    owner = "",
    cachedState,
    day = "",
    suppressed = 0,
    deferred = 0,
    currentId = "",
    position = 0,
    origin,
    touch = null;
  const pack = () => packs.find((p) => p.id === currentId);
  const storageKey = (id) =>
    "financial-stories:v1:" + encodeURIComponent(owner) + ":" + id;
  function read(id) {
    try {
      return JSON.parse(localStorage.getItem(storageKey(id))) || {};
    } catch {
      return {};
    }
  }
  function save(changes) {
    if (!currentId || !owner) return;
    const existing = { ...views[currentId], ...read(currentId) };
    views[currentId] = { ...existing, ...changes(existing) };
    try {
      localStorage.setItem(
        storageKey(currentId),
        JSON.stringify(views[currentId]),
      );
    } catch {}
  }
  function signature(p) {
    let h = 2166136261;
    const content = JSON.stringify(p.slides);
    for (let i = 0; i < content.length; i++)
      h = Math.imul(h ^ content.charCodeAt(i), 16777619);
    return h >>> 0;
  }
  function motif(p) {
    const kind =
      p.type === "month" ? "tiles" : p.type === "week" ? "stripes" : "loops";
    return (
      '<span class="story-motif motif-' +
      kind +
      '" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>'
    );
  }
  function card(p, compact = false) {
    const v = views[p.id],
      seen = !!v?.complete;
    const title = p.preview || (p.type === "week" ? S.span(p.period) : p.title);
    const count = p.slides.length;
    return (
      '<button type="button" class="story-card theme-' +
      covers[p.type] +
      (p.primaryFingerprint ? " insight-card" : "") +
      (seen ? " seen" : "") +
      (compact ? " archive-card" : "") +
      '" data-pack="' +
      esc(p.id) +
      '"><span class="story-kicker">' +
      names[p.type] +
      " · " +
      S.label(p.published) +
      "</span>" +
      motif(p) +
      "<strong>" +
      esc(title) +
      "</strong><small>" +
      S.span(p.period) +
      " · " +
      (seen ? "просмотрено" : "слайдов · " + count) +
      "</small></button>"
    );
  }
  function shelf() {
    byId("storyShelf").hidden = !packs.length;
    byId("storyFeed").innerHTML = packs
      .slice(0, 5)
      .map((p) => card(p))
      .join("");
  }
  function drawArchive() {
    let month = "";
    byId("storyArchiveList").innerHTML = packs
      .map((p) => {
        const key = p.published.slice(0, 7);
        const heading =
          month === key
            ? ""
            : `<h3>${A.date(p.published).toLocaleDateString("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" })}</h3>`;
        month = key;
        return heading + card(p, true);
      })
      .join("");
    const stats = Object.values(views);
    byId("storyStats").textContent =
      `Открыто выпусков: ${stats.filter((v) => v.opens).length} из ${packs.length}. Досмотрено: ${stats.filter((v) => v.complete).length}. Повторных открытий: ${stats.reduce((n, v) => n + Math.max(0, (v.opens || 0) - 1), 0)}. Переходов к операциям: ${stats.reduce((n, v) => n + (v.clicks || 0), 0)}. Подавлено повторов: ${suppressed}. Отложено по ритму: ${deferred}. Слайдов с отмеченной неточностью: ${stats.reduce((n, v) => n + (v.flags || []).length, 0)}.`;
  }
  function visual(s) {
    if (s.days) {
      const max = Math.max(1, ...s.days.map((d) => d.amount));
      const calendar = s.kind === "calendar";
      return `<div class="story-plot ${calendar ? "story-grid" : "story-bars"}" role="img" aria-label="${esc(s.days.map((d) => S.label(d.date) + ": " + money(d.amount)).join(", "))}">${s.days.map((d, i) => `<i data-fraction="${d.amount / max}" title="${esc(S.label(d.date) + " · " + money(d.amount))}"${calendar && !i ? ' data-weekday="' + (A.weekday(d.date) + 1) + '"' : ""}>${calendar ? Number(d.date.slice(8)) : ""}</i>`).join("")}</div>`;
    }
    if (s.ranking) {
      const max = Math.max(1, ...s.ranking.map((g) => g.count));
      return (
        '<div class="story-ranks">' +
        s.ranking
          .map(
            (g) =>
              `<div><span>${esc(g.name)}</span><b>${esc(g.display || g.count)}</b><i data-fraction="${g.count / max}"></i></div>`,
          )
          .join("") +
        "</div>"
      );
    }
    if (s.kind === "ring")
      return '<div class="story-donut" aria-hidden="true"></div>';
    if (s.kind === "cover" || s.kind === "final") return motif(pack());
    return "";
  }
  function drawSlide() {
    const p = pack();
    if (!p) return;
    const s = p.slides[position];
    viewer.className = "theme-" + themes[s.kind];
    byId("storyProgress").innerHTML = p.slides
      .map((_, i) => `<i class="${i <= position ? "filled" : ""}"></i>`)
      .join("");
    byId("storyEdition").textContent =
      names[p.type] + " · " + (position + 1) + " / " + p.slides.length;
    const c = byId("storyCanvas");
    c.innerHTML = `<p class="story-dateline">${esc(S.span(p.period))} · ${p.period.to.slice(0, 4)}</p><h2 id="storyTitle">${esc(s.title)}</h2><strong class="story-value">${esc(s.value)}</strong><p class="story-caption">${esc(s.caption)}</p>${visual(s)}`;
    for (const el of c.querySelectorAll("[data-fraction]"))
      el.style.setProperty("--fraction", el.dataset.fraction);
    const first = c.querySelector("[data-weekday]");
    if (first) first.style.gridColumnStart = first.dataset.weekday;
    if (s.share)
      c.querySelector(".story-donut").style.setProperty(
        "--angle",
        s.share * 360 + "deg",
      );
    byId("storyExplanation").open = false;
    byId("storyMethod").textContent =
      s.method +
      (views[p.id]?.version > 1
        ? " Обновлено по исправленным данным · версия " +
          views[p.id].version +
          "."
        : "");
    byId("storyFlag").disabled = !!views[p.id]?.flags?.includes(s.kind);
    byId("storyPrev").disabled = !position;
    const last = position === p.slides.length - 1;
    byId("storyNext").setAttribute(
      "aria-label",
      last ? "Завершить просмотр" : "Следующий слайд",
    );
    byId("storyNext").textContent = last ? "✓" : "→";
    const sourceButton = byId("storySource"),
      sourceOptions = byId("storySourceOptions"),
      sources = s.sources || [];
    sourceOptions.hidden = sources.length < 2;
    sourceOptions.innerHTML =
      sources.length > 1
        ? sources
            .map(
              (source, i) =>
                '<button type="button" data-source-index="' +
                i +
                '" aria-label="Открыть операции: ' +
                esc(source.label) +
                '">' +
                esc(source.label) +
                "</button>",
            )
            .join("")
        : "";
    sourceButton.hidden = sources.length > 1;
    sourceButton.textContent =
      s.action === "plan"
        ? "К планированию"
        : s.action === "analytics"
          ? "В аналитику"
          : sources.length === 1
            ? "Операции · " + sources[0].label
            : "Посмотреть операции";
    save((old) => ({
      position,
      slideKey: s.key || null,
      complete: !!old.complete || last,
    }));
  }
  function positionFor(p, old, fallback = 0) {
    if (old?.slideKey) {
      const found = p.slides.findIndex((s) => s.key === old.slideKey);
      if (found >= 0) return found;
    }
    const saved = Number.isInteger(old?.position) ? old.position : fallback;
    return Math.max(0, Math.min(saved, p.slides.length - 1));
  }
  function open(p) {
    origin = { archive: archive.open, id: p.id };
    currentId = p.id;
    const old = views[p.id] || {};
    position = old.complete ? 0 : positionFor(p, old);
    const sig = signature(p);
    save((v) => ({
      opens: (v.opens || 0) + 1,
      signature: sig,
      version:
        (v.version || 1) + Number(v.signature != null && v.signature !== sig),
    }));
    drawSlide();
    viewer.showModal();
  }
  function step(n) {
    if (!pack()) return;
    if (position + n >= pack().slides.length) return viewer.close();
    position = Math.max(0, position + n);
    drawSlide();
  }
  function reset() {
    currentId = "";
    origin = null;
    owner = "";
    packs = [];
    views = {};
    cachedState = null;
    if (viewer.open) viewer.close();
    if (archive.open) archive.close();
    byId("storyCanvas").replaceChildren();
    byId("storyMethod").textContent = "";
    byId("storySourceOptions").replaceChildren();
    byId("storySourceOptions").hidden = true;
    byId("storyArchiveList").replaceChildren();
    shelf();
  }
  function render(index) {
    if (!accountLogin || byId("dashboard").hidden) return;
    const cutoff = S.publicationDay(new Date(), storyTimeZone);
    if (owner === accountLogin && state === cachedState && day === cutoff)
      return;
    if (owner !== accountLogin) reset();
    const previousPosition = position,
      previousSlideKey =
        viewer.open && pack()?.slides[position]?.key
          ? pack().slides[position].key
          : views[currentId]?.slideKey;
    owner = accountLogin;
    ({ packs, suppressed, deferred } = S.build(state, cutoff, index));
    cachedState = state;
    day = cutoff;
    views = Object.fromEntries(
      packs.map((p) => [p.id, { ...views[p.id], ...read(p.id) }]),
    );
    shelf();
    if (archive.open) drawArchive();
    if (viewer.open) {
      if (!pack()) viewer.close();
      else {
        position = positionFor(
          pack(),
          { slideKey: previousSlideKey, position: previousPosition },
          previousPosition,
        );
        drawSlide();
      }
    }
  }
  for (const id of ["storyFeed", "storyArchiveList"])
    byId(id).onclick = (e) => {
      const b = e.target.closest("[data-pack]");
      if (b) open(packs.find((p) => p.id === b.dataset.pack));
    };
  byId("storyAll").onclick = () => {
    drawArchive();
    archive.showModal();
  };
  byId("storyPrev").onclick = () => step(-1);
  byId("storyNext").onclick = () => step(1);
  byId("storyClose").onclick = () => viewer.close();
  viewer.onclose = () => {
    currentId = "";
    shelf();
    if (archive.open) drawArchive();
    if (origin) {
      const target = byId(
        origin.archive ? "storyArchiveList" : "storyFeed",
      ).querySelector('[data-pack="' + origin.id + '"]');
      target?.focus({ preventScroll: true });
    }
    origin = null;
  };
  viewer.onkeydown = (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      step(e.key === "ArrowRight" ? 1 : -1);
    }
  };
  const canvas = byId("storyCanvas");
  canvas.onpointerdown = (e) => {
    touch = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointercancel = () => {
    touch = null;
  };
  canvas.onpointerup = (e) => {
    if (!touch) return;
    const dx = e.clientX - touch.x,
      dy = Math.abs(e.clientY - touch.y);
    touch = null;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > dy) step(dx < 0 ? 1 : -1);
    else if (Math.abs(dx) < 10 && dy < 10) {
      const r = canvas.getBoundingClientRect(),
        fraction = (e.clientX - r.left) / r.width;
      if (fraction < 0.32 || fraction > 0.68) step(fraction < 0.32 ? -1 : 1);
    }
  };
  byId("storyFlag").onclick = () => {
    save((v) => ({
      flags: [...new Set([...(v.flags || []), pack().slides[position].kind])],
    }));
    byId("storyFlag").disabled = true;
    toast("Отметка сохранена на устройстве");
  };
  byId("storySource").onclick = () => {
    const s = pack().slides[position];
    if (s.action) {
      viewer.close();
      origin = null;
      if (archive.open) archive.close();
      if (s.action === "plan") {
        select(todayDate().slice(0, 7));
        window.financeNavigate("budget");
        byId("budget").focus();
      } else {
        window.financeNavigate("analytics");
        byId("tab-analytics").focus();
      }
    } else {
      save((v) => ({ clicks: (v.clicks || 0) + 1 }));
      openSource(s.sources?.[0] || s);
    }
  };
  function openSource(source) {
    const categories = source.categories ? new Set(source.categories) : null;
    const rows = A.operations(
      A.index(state),
      source.period,
      source.category || "",
    ).filter(
      (e) =>
        (!categories || categories.has(e.category || "Без категории")) &&
        (!source.expenseId || e.id === source.expenseId) &&
        (!source.expenseIds || source.expenseIds.includes(e.id)) &&
        (!source.merchantId || e.merchantId === source.merchantId),
    );
    window.showFinanceOperations(
      source.label ? "Операции · " + source.label : pack()?.title || "Операции",
      rows,
      (source.label ? source.label + " · " : "") + S.span(source.period),
    );
  }
  byId("storySourceOptions").onclick = (e) => {
    const button = e.target.closest("[data-source-index]");
    if (!button) return;
    const source =
      pack()?.slides[position]?.sources?.[Number(button.dataset.sourceIndex)];
    if (!source) return;
    save((v) => ({ clicks: (v.clicks || 0) + 1 }));
    openSource(source);
  };
  return { render, reset };
})();
