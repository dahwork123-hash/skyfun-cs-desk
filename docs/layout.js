(() => {
  const SIDEBAR_KEY = "csSidebarCollapsed";
  const SPLIT_DEFAULTS = { list: 228, detail: 252 };
  const SPLIT_LIMITS = {
    list: { min: 168, max: 460 },
    detail: { min: 188, max: 480 },
    chatMin: 320
  };
  const VSPLIT_DEFAULTS = {
    composer: 132,
    thread: 320
  };
  const VSPLIT_LIMITS = {
    composer: { min: 88, max: 420 },
    thread: { min: 140, max: 560 }
  };
  const PANEL_KEYS = {
    "媒合與合約資訊": "contract",
    "客戶與案件資訊": "customer",
    "客訴分級": "complaint",
    "修繕紀錄": "repair",
    "標籤與推播控制": "tags"
  };
  const resizeMq = window.matchMedia("(min-width: 901px)");
  const desktopMq = window.matchMedia("(min-width: 781px)");

  const $ = (id) => document.getElementById(id);

  function userName() {
    return document.body.dataset.deskUser || "guest";
  }

  function layoutUserKey() {
    return `csSplit:${userName()}`;
  }

  function vsplitUserKey() {
    return `csVSplit:${userName()}`;
  }

  function collapseUserKey() {
    return `csCollapse:${userName()}`;
  }

  function readSplit() {
    try {
      const raw = JSON.parse(localStorage.getItem(layoutUserKey()) || "null");
      if (!raw || typeof raw !== "object") return { ...SPLIT_DEFAULTS };
      return {
        list: clamp("list", Number(raw.list) || SPLIT_DEFAULTS.list),
        detail: clamp("detail", Number(raw.detail) || SPLIT_DEFAULTS.detail)
      };
    } catch {
      return { ...SPLIT_DEFAULTS };
    }
  }

  function saveSplit(sizes) {
    localStorage.setItem(layoutUserKey(), JSON.stringify(sizes));
  }

  function clamp(which, value) {
    const limit = SPLIT_LIMITS[which];
    return Math.min(limit.max, Math.max(limit.min, Math.round(value)));
  }

  function clampV(which, value) {
    const limit = VSPLIT_LIMITS[which];
    return Math.min(limit.max, Math.max(limit.min, Math.round(value)));
  }

  function canCollapseMessageList() {
    return desktopMq.matches;
  }

  function messageListCollapsed() {
    return Boolean($("split")?.classList.contains("list-collapsed"));
  }

  function canResize() {
    return resizeMq.matches && !$("messagesPage")?.hidden;
  }

  function detailOpen() {
    return Boolean($("split")?.classList.contains("detail-open"));
  }

  function canVResize() {
    return resizeMq.matches;
  }

  function readVSplit() {
    try {
      const raw = JSON.parse(localStorage.getItem(vsplitUserKey()) || "null");
      if (!raw || typeof raw !== "object") return structuredClone(VSPLIT_DEFAULTS);
      const sizes = {
        composer: clampV("composer", Number(raw.composer) || VSPLIT_DEFAULTS.composer),
        thread: clampV("thread", Number(raw.thread) || VSPLIT_DEFAULTS.thread)
      };
      if (raw.panels || raw.legend !== undefined) saveVSplit(sizes);
      return sizes;
    } catch {
      return structuredClone(VSPLIT_DEFAULTS);
    }
  }

  function saveVSplit(sizes) {
    localStorage.setItem(vsplitUserKey(), JSON.stringify({
      composer: sizes.composer,
      thread: sizes.thread
    }));
  }

  function readCollapse() {
    try {
      const raw = JSON.parse(localStorage.getItem(collapseUserKey()) || "null");
      if (!raw || typeof raw !== "object") return { legend: false, panels: {} };
      return {
        legend: Boolean(raw.legend),
        panels: raw.panels && typeof raw.panels === "object" ? raw.panels : {}
      };
    } catch {
      return { legend: false, panels: {} };
    }
  }

  function saveCollapse(state) {
    localStorage.setItem(collapseUserKey(), JSON.stringify(state));
  }

  function applySplit(sizes) {
    const split = $("split");
    if (!split) return;
    split.style.setProperty("--split-list", `${sizes.list}px`);
    split.style.setProperty("--split-detail", `${sizes.detail}px`);
    $("splitHandleList")?.setAttribute("aria-valuenow", String(sizes.list));
    $("splitHandleDetail")?.setAttribute("aria-valuenow", String(sizes.detail));
  }

  function currentSizes() {
    return readSplit();
  }

  function fitSizes(sizes) {
    const split = $("split");
    if (!split || !canResize()) return sizes;
    const width = split.getBoundingClientRect().width;
    const showDetail = window.innerWidth > 1100 && detailOpen();
    const hideList = messageListCollapsed();
    const handles = (hideList ? 0 : 8) + (showDetail ? 8 : 0);
    const next = { ...sizes };
    const used = (hideList ? 0 : next.list) + (showDetail ? next.detail : 0) + handles + SPLIT_LIMITS.chatMin;
    if (used <= width) return next;
    let overflow = used - width;
    if (showDetail) {
      const detailRoom = next.detail - SPLIT_LIMITS.detail.min;
      const takeDetail = Math.min(detailRoom, overflow);
      next.detail -= takeDetail;
      overflow -= takeDetail;
    }
    if (!hideList) next.list = Math.max(SPLIT_LIMITS.list.min, next.list - overflow);
    return next;
  }

  function restoreSplit() {
    applySplit(fitSizes(currentSizes()));
    document.body.classList.toggle("split-resizable", canResize());
    const handle = $("splitHandleList");
    if (handle) handle.hidden = messageListCollapsed();
  }

  function applyLegend() {
    const card = $("complaintLegend");
    const body = $("complaintLegendBody");
    const toggle = $("complaintLegendToggle");
    if (!card) return;
    const collapsed = readCollapse().legend;
    card.classList.toggle("is-collapsed", collapsed);
    card.style.height = "";
    card.style.maxHeight = "";
    card.style.overflow = "";
    card.style.removeProperty("--complaint-legend-h");
    if (body) {
      body.hidden = collapsed;
      body.style.height = "";
      body.style.maxHeight = "";
      body.style.overflow = "";
    }
    if (toggle) {
      toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
      toggle.textContent = collapsed ? "展開" : "收合";
    }
  }

  function applyComposer() {
    const composer = $("composer");
    const handle = $("splitHandleComposer");
    if (!composer) return;
    const sizes = readVSplit();
    if (canVResize() && !$("messagesPage")?.hidden) {
      composer.style.setProperty("--composer-h", `${sizes.composer}px`);
      composer.style.height = `${sizes.composer}px`;
      handle?.setAttribute("aria-valuenow", String(sizes.composer));
      if (handle) handle.hidden = false;
    } else {
      composer.style.height = "";
      if (handle) handle.hidden = true;
    }
  }

  function panelKey(card) {
    const title = card.querySelector("h3")?.textContent.trim() || "";
    return PANEL_KEYS[title] || title || "panel";
  }

  function applyDetailSizes() {
    const detail = $("detail");
    if (!detail) return;
    const collapse = readCollapse();
    [...detail.querySelectorAll(":scope > .card")].forEach((card) => {
      const key = card.dataset.panel || panelKey(card);
      const collapsed = Boolean(collapse.panels[key]);
      card.classList.toggle("is-collapsed", collapsed);
      card.style.height = "";
      card.style.removeProperty("--panel-h");
      const body = card.querySelector(":scope > .panel-body");
      if (body) body.hidden = collapsed;
      const toggle = card.querySelector(".panel-toggle");
      if (toggle) {
        toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
        toggle.textContent = collapsed ? "展開" : "收合";
      }
    });
  }

  function enhanceDetailPanels() {
    const detail = $("detail");
    if (!detail) return;
    detail.querySelectorAll(":scope > .split-handle-row").forEach((node) => node.remove());
    [...detail.querySelectorAll(":scope > .card")].forEach((card) => {
      const key = panelKey(card);
      card.dataset.panel = key;
      if (!card.querySelector(":scope > .panel-body")) {
        const body = document.createElement("div");
        body.className = "panel-body";
        [...card.childNodes].forEach((node) => {
          if (node.nodeType === 1 && node.classList?.contains("section-title")) return;
          body.appendChild(node);
        });
        card.appendChild(body);
      }
      const title = card.querySelector(".section-title");
      if (title && !title.querySelector(".panel-toggle")) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "panel-toggle";
        button.dataset.panelToggle = key;
        title.appendChild(button);
      }
    });
    applyDetailSizes();
  }

  function applyThreadPanels() {
    const sizes = readVSplit();
    document.querySelectorAll(".complaint-thread-scroll").forEach((panel) => {
      if (canVResize()) {
        panel.style.setProperty("--complaint-thread-h", `${sizes.thread}px`);
      } else {
        panel.style.removeProperty("--complaint-thread-h");
      }
    });
    document.querySelectorAll("[data-thread-split]").forEach((handle) => {
      handle.hidden = !canVResize();
      handle.setAttribute("aria-valuenow", String(sizes.thread));
      if (!handle.dataset.bound) {
        handle.dataset.bound = "1";
        bindVerticalHandle(handle, { axis: "thread", invert: false });
      }
    });
  }

  function restoreVertical() {
    document.body.classList.toggle("vsplit-resizable", canVResize());
    applyLegend();
    applyComposer();
    enhanceDetailPanels();
    applyThreadPanels();
  }

  function messageListCacheKey() {
    return `csMessageListCollapsed:${userName()}`;
  }

  function readMessageListCollapsed() {
    return localStorage.getItem(messageListCacheKey()) === "1";
  }

  function writeMessageListCollapsed(collapsed) {
    localStorage.setItem(messageListCacheKey(), collapsed ? "1" : "0");
  }

  function applyMessageListCollapsed(collapsed) {
    const on = Boolean(collapsed) && canCollapseMessageList();
    $("split")?.classList.toggle("list-collapsed", on);
    document.body.classList.toggle("message-list-collapsed", on);
    const collapseBtn = $("messageListCollapse");
    const expandBtn = $("messageListExpand");
    if (collapseBtn) {
      collapseBtn.setAttribute("aria-expanded", on ? "false" : "true");
      collapseBtn.title = "隱藏對話列表";
      collapseBtn.setAttribute("aria-label", "隱藏對話列表");
    }
    if (expandBtn) {
      expandBtn.hidden = !on;
      expandBtn.setAttribute("aria-expanded", on ? "false" : "true");
      expandBtn.title = "顯示對話列表";
      expandBtn.setAttribute("aria-label", "顯示對話列表");
    }
  }

  async function persistMessageListCollapsed(collapsed) {
    writeMessageListCollapsed(collapsed);
    if (typeof api !== "function" || typeof state === "undefined" || !state.token) return;
    try {
      await api("/api/me/prefs", {
        method: "PUT",
        body: JSON.stringify({ messageListCollapsed: Boolean(collapsed) })
      });
    } catch (error) {
      if (typeof toast === "function") toast(error.message || "對話列表設定儲存失敗");
    }
  }

  async function loadMessageListPrefs() {
    applyMessageListCollapsed(readMessageListCollapsed());
    restoreSplit();
    if (typeof api !== "function" || typeof state === "undefined" || !state.token) return;
    try {
      const data = await api("/api/me/prefs");
      if (typeof data.messageListCollapsed === "boolean") {
        writeMessageListCollapsed(data.messageListCollapsed);
        applyMessageListCollapsed(data.messageListCollapsed);
        restoreSplit();
      }
    } catch {
      applyMessageListCollapsed(readMessageListCollapsed());
      restoreSplit();
    }
  }

  function setMessageListCollapsed(collapsed, { persist = false, focus = false } = {}) {
    const next = Boolean(collapsed);
    applyMessageListCollapsed(next);
    restoreSplit();
    if (persist) persistMessageListCollapsed(next);
    if (!focus) return;
    const target = messageListCollapsed() ? $("messageListExpand") : $("messageListCollapse");
    target?.focus();
  }

  function bindMessageListCollapse() {
    $("messageListCollapse")?.addEventListener("click", () => {
      setMessageListCollapsed(true, { persist: true, focus: true });
    });
    $("messageListExpand")?.addEventListener("click", () => {
      setMessageListCollapsed(false, { persist: true, focus: true });
    });
  }

  function restoreLayout() {
    applyMessageListCollapsed(readMessageListCollapsed());
    restoreSplit();
    restoreVertical();
  }

  function setSidebarCollapsed(collapsed) {
    const on = Boolean(collapsed) && desktopMq.matches;
    document.body.classList.toggle("sidebar-collapsed", on);
    const button = $("sidebarCollapse");
    if (button) {
      button.setAttribute("aria-expanded", on ? "false" : "true");
      button.setAttribute("aria-label", on ? "展開選單" : "收合選單");
      button.title = on ? "展開選單" : "收合選單";
    }
    restoreSplit();
  }

  function restoreSidebar() {
    setSidebarCollapsed(localStorage.getItem(SIDEBAR_KEY) === "1");
  }

  function bindSidebar() {
    $("sidebarCollapse")?.addEventListener("click", () => {
      const next = !document.body.classList.contains("sidebar-collapsed");
      localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
      setSidebarCollapsed(next);
    });
  }

  function bindHandle(handle, which, direction) {
    if (!handle) return;
    let startX = 0;
    let startSize = 0;
    let dragging = false;

    const onMove = (event) => {
      if (!dragging) return;
      const delta = (event.clientX - startX) * direction;
      const sizes = currentSizes();
      sizes[which] = clamp(which, startSize + delta);
      applySplit(fitSizes(sizes));
    };

    const stop = (event) => {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove("is-resizing");
      try { handle.releasePointerCapture(event.pointerId); } catch { /* already released */ }
      const split = $("split");
      const sizes = {
        list: parseInt(split.style.getPropertyValue("--split-list"), 10) || currentSizes().list,
        detail: parseInt(split.style.getPropertyValue("--split-detail"), 10) || currentSizes().detail
      };
      saveSplit(sizes);
    };

    handle.addEventListener("pointerdown", (event) => {
      if (!canResize() || event.button) return;
      if (which === "list" && messageListCollapsed()) return;
      if (which === "detail" && !detailOpen()) return;
      event.preventDefault();
      dragging = true;
      startX = event.clientX;
      startSize = currentSizes()[which];
      document.body.classList.add("is-resizing");
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
    handle.addEventListener("dblclick", () => {
      if (!canResize()) return;
      if (which === "list" && messageListCollapsed()) return;
      if (which === "detail" && !detailOpen()) return;
      saveSplit({ ...SPLIT_DEFAULTS });
      applySplit({ ...SPLIT_DEFAULTS });
    });
    handle.addEventListener("keydown", (event) => {
      if (!canResize()) return;
      if (which === "list" && messageListCollapsed()) return;
      if (which === "detail" && !detailOpen()) return;
      const step = event.shiftKey ? 32 : 16;
      let delta = 0;
      if (event.key === "ArrowLeft") delta = -step * direction;
      if (event.key === "ArrowRight") delta = step * direction;
      if (event.key === "Home") {
        event.preventDefault();
        saveSplit({ ...SPLIT_DEFAULTS });
        applySplit({ ...SPLIT_DEFAULTS });
        return;
      }
      if (!delta) return;
      event.preventDefault();
      const sizes = currentSizes();
      sizes[which] = clamp(which, sizes[which] + delta);
      const fitted = fitSizes(sizes);
      applySplit(fitted);
      saveSplit(fitted);
    });
  }

  function currentVerticalSize(axis) {
    const sizes = readVSplit();
    if (axis === "composer") return sizes.composer;
    return sizes.thread;
  }

  function writeVerticalSize(axis, key, value) {
    const sizes = readVSplit();
    if (axis === "composer") sizes.composer = clampV("composer", value);
    else sizes.thread = clampV("thread", value);
    saveVSplit(sizes);
    applyLegend();
    applyComposer();
    applyDetailSizes();
    applyThreadPanels();
    return currentVerticalSize(axis);
  }

  function resetVertical(axis) {
    const sizes = readVSplit();
    if (axis === "composer") sizes.composer = VSPLIT_DEFAULTS.composer;
    else sizes.thread = VSPLIT_DEFAULTS.thread;
    saveVSplit(sizes);
    applyLegend();
    applyComposer();
    applyDetailSizes();
    applyThreadPanels();
  }

  function bindVerticalHandle(handle, { axis, key = "", invert = false }) {
    if (!handle || handle.dataset.vbound === "1") return;
    handle.dataset.vbound = "1";
    let startY = 0;
    let startSize = 0;
    let dragging = false;
    const direction = invert ? -1 : 1;

    const onMove = (event) => {
      if (!dragging) return;
      const delta = (event.clientY - startY) * direction;
      writeVerticalSize(axis, key, startSize + delta);
    };

    const stop = (event) => {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove("is-resizing-y");
      try { handle.releasePointerCapture(event.pointerId); } catch { /* already released */ }
    };

    handle.addEventListener("pointerdown", (event) => {
      if (!canVResize() || event.button) return;
      event.preventDefault();
      dragging = true;
      startY = event.clientY;
      startSize = currentVerticalSize(axis);
      document.body.classList.add("is-resizing-y");
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
    handle.addEventListener("dblclick", () => {
      if (!canVResize()) return;
      resetVertical(axis);
    });
    handle.addEventListener("keydown", (event) => {
      if (!canVResize()) return;
      const step = event.shiftKey ? 32 : 16;
      let delta = 0;
      if (event.key === "ArrowUp") delta = -step * direction;
      if (event.key === "ArrowDown") delta = step * direction;
      if (event.key === "Home") {
        event.preventDefault();
        resetVertical(axis);
        return;
      }
      if (!delta) return;
      event.preventDefault();
      writeVerticalSize(axis, key, currentVerticalSize(axis) + delta);
    });
  }

  function bindCollapse() {
    $("complaintLegendToggle")?.addEventListener("click", () => {
      const next = readCollapse();
      next.legend = !next.legend;
      saveCollapse(next);
      applyLegend();
    });
    $("detail")?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-panel-toggle]");
      if (!button) return;
      const next = readCollapse();
      const key = button.dataset.panelToggle;
      next.panels[key] = !next.panels[key];
      saveCollapse(next);
      applyDetailSizes();
    });
  }

  function closeUserMenu() {
    const menu = $("userMenu");
    const chip = $("userChip");
    if (!menu || !chip) return;
    menu.hidden = true;
    chip.setAttribute("aria-expanded", "false");
  }

  function openUserMenu() {
    const menu = $("userMenu");
    const chip = $("userChip");
    if (!menu || !chip) return;
    menu.hidden = false;
    chip.setAttribute("aria-expanded", "true");
    $("userMenuLogout")?.focus();
  }

  function bindUserMenu() {
    const chip = $("userChip");
    const menu = $("userMenu");
    if (!chip || !menu) return;
    chip.addEventListener("click", (event) => {
      event.stopPropagation();
      if (menu.hidden) openUserMenu();
      else closeUserMenu();
    });
    chip.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openUserMenu();
      }
    });
    menu.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeUserMenu();
        chip.focus();
      }
    });
    document.addEventListener("click", (event) => {
      if (!menu.hidden && !event.target.closest(".user-chip-wrap")) closeUserMenu();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !menu.hidden) {
        closeUserMenu();
        chip.focus();
      }
    });
    window.closeUserMenu = closeUserMenu;
  }

  bindSidebar();
  bindMessageListCollapse();
  bindHandle($("splitHandleList"), "list", 1);
  bindHandle($("splitHandleDetail"), "detail", -1);
  bindVerticalHandle($("splitHandleComposer"), { axis: "composer", invert: true });
  bindCollapse();
  bindUserMenu();
  restoreSidebar();
  restoreLayout();

  window.csRestoreLayout = restoreLayout;
  window.csRestoreDetailLayout = enhanceDetailPanels;
  window.csRestoreThreadLayout = applyThreadPanels;

  window.addEventListener("resize", () => {
    restoreSidebar();
    restoreLayout();
  });
  let loadedPrefsUser = "";
  window.addEventListener("cs-user-changed", () => {
    restoreLayout();
    const user = userName();
    if (!user) {
      loadedPrefsUser = "";
      return;
    }
    if (user === loadedPrefsUser) return;
    loadedPrefsUser = user;
    loadMessageListPrefs();
  });
  document.getElementById("nav")?.addEventListener("click", () => {
    requestAnimationFrame(restoreLayout);
  });
  if (userName() && userName() !== "guest") {
    loadedPrefsUser = userName();
    loadMessageListPrefs();
  }
})();
