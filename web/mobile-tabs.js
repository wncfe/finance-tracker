"use strict";
(() => {
  const media = matchMedia("(max-width: 680px)");
  const nav = $("mobileTabs"),
    tabs = [...nav.querySelectorAll("[data-tab]")],
    panels = [...document.querySelectorAll("[data-nav-panel]")],
    dashboard = $("dashboard");
  let current = "overview";
  const quickActions = document.querySelector(".dashboard-actions"),
    storyShelf = $("storyShelf"),
    desktopQuickSlot = $("quickAddDesktopSlot"),
    mobileQuickSlot = $("overviewQuickAddMobileSlot"),
    desktopStorySlot = $("overviewStoriesDesktopSlot"),
    mobileStorySlot = $("overviewStoriesMobileSlot"),
    monthNav = document.querySelector(".monthnav"),
    monthDesktopSlot = $("monthDesktopSlot"),
    monthHeaderSlot = $("monthHeaderSlot"),
    accountMenu = $("accountMenu"),
    accountMenuToggle = $("accountMenuToggle"),
    headerActions = document.querySelector(".header-actions"),
    accountControls = [$("settingsOpen"), $("companionOpen"), $("logout")],
    accountSlots = [
      $("desktopSettingsSlot"),
      $("desktopCompanionSlot"),
      $("desktopLogoutSlot"),
    ];

  function moveBeforeSlot(node, slot) {
    if (!node || !slot || slot.previousElementSibling === node) return;
    const active = node.contains(document.activeElement)
      ? document.activeElement
      : null;
    slot.before(node);
    active?.focus({ preventScroll: true });
  }
  function moveIntoSlot(node, slot) {
    if (!node || !slot || node.parentElement === slot) return;
    const active = node.contains(document.activeElement)
      ? document.activeElement
      : null;
    slot.append(node);
    active?.focus({ preventScroll: true });
  }
  function closeAccountMenu(returnFocus = false) {
    if (!headerActions || !accountMenuToggle) return;
    delete headerActions.dataset.menuOpen;
    accountMenuToggle.setAttribute("aria-expanded", "false");
    if (returnFocus) accountMenuToggle.focus({ preventScroll: true });
  }
  function menuItems() {
    return [...accountMenu.querySelectorAll("button:not(:disabled):not([hidden])")];
  }
  function openAccountMenu() {
    headerActions.dataset.menuOpen = "true";
    accountMenuToggle.setAttribute("aria-expanded", "true");
    (menuItems()[0] || accountMenuToggle).focus({ preventScroll: true });
  }
  function placeResponsiveElements() {
    const mobile = media.matches;
    const compactOverview = mobile && current === "overview";
    if (mobile && !dashboard.hidden) moveIntoSlot(monthNav, monthHeaderSlot);
    else moveBeforeSlot(monthNav, monthDesktopSlot);
    if (mobile) {
      accountControls.forEach((node, index) => {
        const next = accountMenu.children[index] || null;
        if (node === next) return;
        const active = node.contains(document.activeElement)
          ? document.activeElement
          : null;
        accountMenu.insertBefore(node, next);
        active?.focus({ preventScroll: true });
      });
    } else {
      accountControls.forEach((node, index) =>
        moveBeforeSlot(node, accountSlots[index]),
      );
      closeAccountMenu(false);
    }
    moveBeforeSlot(
      quickActions,
      compactOverview ? mobileQuickSlot : desktopQuickSlot,
    );
    moveBeforeSlot(
      storyShelf,
      compactOverview ? mobileStorySlot : desktopStorySlot,
    );
  }
  function sync() {
    nav.hidden = false;
    nav.setAttribute("role", "tablist");
    for (const tab of tabs) {
      tab.hidden = false;
      tab.setAttribute("aria-controls", "panel-" + tab.dataset.tab);
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(tab.dataset.tab === current));
      tab.tabIndex =
        tab.dataset.tab === current ||
        (current === "budget" && tab.dataset.tab === "overview")
          ? 0
          : -1;
    }
    for (const panel of panels) {
      panel.hidden = panel.dataset.navPanel !== current;
      if (panel.id) {
        panel.setAttribute("role", "tabpanel");
        const tab = $("tab-" + panel.dataset.navPanel);
        if (tab) panel.setAttribute("aria-labelledby", tab.id);
        else panel.removeAttribute("aria-labelledby");
      }
    }
    dashboard.dataset.view = current;
    placeResponsiveElements();
    document.dispatchEvent(new Event("finance-navigation"));
  }
  function choose(tab) {
    current = tab.dataset.tab;
    sync();
    tab.focus();
  }

  // Existing settings and Stories entry points navigate through this API.
  window.financeNavigate = (panel) => {
    current = panel;
    sync();
  };

  accountMenuToggle.addEventListener("click", () => {
    if (headerActions.dataset.menuOpen === "true") closeAccountMenu();
    else openAccountMenu();
  });
  accountMenuToggle.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" && headerActions.dataset.menuOpen !== "true") {
      event.preventDefault();
      openAccountMenu();
    }
  });
  accountMenu.addEventListener("keydown", (event) => {
    const items = menuItems();
    const index = items.indexOf(document.activeElement);
    let next = -1;
    if (event.key === "Escape") {
      event.preventDefault();
      closeAccountMenu(true);
      return;
    }
    if (event.key === "ArrowDown") next = (index + 1) % items.length;
    else if (event.key === "ArrowUp")
      next = (index + items.length - 1) % items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = items.length - 1;
    if (next >= 0 && items.length) {
      event.preventDefault();
      items[next].focus();
    }
  });
  accountMenu.addEventListener("click", (event) => {
    if (event.target.closest("button"))
      queueMicrotask(() => closeAccountMenu(false));
  });
  document.addEventListener("pointerdown", (event) => {
    if (
      headerActions.dataset.menuOpen === "true" &&
      !accountMenu.contains(event.target) &&
      !accountMenuToggle.contains(event.target)
    )
      closeAccountMenu(false);
  });
  document.addEventListener("focusin", (event) => {
    if (
      headerActions.dataset.menuOpen === "true" &&
      !accountMenu.contains(event.target) &&
      !accountMenuToggle.contains(event.target)
    )
      closeAccountMenu(false);
  });
  document.addEventListener("finance-navigation", () => {
    const restoreFocus =
      media.matches && accountMenu.contains(document.activeElement);
    closeAccountMenu(restoreFocus);
  });
  nav.onclick = (event) => {
    const tab = event.target.closest("[data-tab]");
    if (tab) choose(tab);
  };
  nav.onkeydown = (event) => {
    const visibleTabs = tabs.filter((tab) => !tab.hidden);
    const index = visibleTabs.indexOf(document.activeElement);
    if (index < 0) return;
    let next;
    if (event.key === "ArrowRight") next = (index + 1) % visibleTabs.length;
    else if (event.key === "ArrowLeft")
      next = (index + visibleTabs.length - 1) % visibleTabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = visibleTabs.length - 1;
    else return;
    event.preventDefault();
    choose(visibleTabs[next]);
  };
  media.addEventListener("change", () => {
    closeAccountMenu(false);
    sync();
    document.dispatchEvent(new Event("finance-viewport-change"));
  });
  new MutationObserver(placeResponsiveElements).observe(dashboard, {
    attributes: true,
    attributeFilter: ["hidden"],
  });
  $("openReport")?.addEventListener("click", () => {
    current = "analytics";
    sync();
  });
  sync();
})();
