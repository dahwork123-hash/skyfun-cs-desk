(() => {
  const SIDEBAR_KEY = "csSidebarCollapsed";
  const SPLIT_DEFAULTS = { list: 228, detail: 252 };
  const SPLIT_LIMITS = {
    list: { min: 168, max: 460 },
    detail: { min: 188, max: 480 },
    chatMin: 320
  };
  const resizeMq = window.matchMedia("(min-width: 901px)");
  const desktopMq = window.matchMedia("(min-width: 781px)");

  const $ = (id) => document.getElementById(id);

  function layoutUserKey() {
    const user = document.body.dataset.deskUser || "guest";
    return `csSplit:${user}`;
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

  function canResize() {
    return resizeMq.matches && !$("messagesPage")?.hidden;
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
    const handles = window.innerWidth > 1100 ? 16 : 8;
    const next = { ...sizes };
    const used = next.list + (window.innerWidth > 1100 ? next.detail : 0) + handles + SPLIT_LIMITS.chatMin;
    if (used <= width) return next;
    let overflow = used - width;
    if (window.innerWidth > 1100) {
      const detailRoom = next.detail - SPLIT_LIMITS.detail.min;
      const takeDetail = Math.min(detailRoom, overflow);
      next.detail -= takeDetail;
      overflow -= takeDetail;
    }
    next.list = Math.max(SPLIT_LIMITS.list.min, next.list - overflow);
    return next;
  }

  function restoreSplit() {
    applySplit(fitSizes(currentSizes()));
    document.body.classList.toggle("split-resizable", canResize());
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
      saveSplit({ ...SPLIT_DEFAULTS });
      applySplit({ ...SPLIT_DEFAULTS });
    });
    handle.addEventListener("keydown", (event) => {
      if (!canResize()) return;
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
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const items = [...menu.querySelectorAll("[role='menuitem'], input")];
        const index = items.indexOf(document.activeElement);
        const next = event.key === "ArrowDown"
          ? items[(index + 1) % items.length]
          : items[(index - 1 + items.length) % items.length];
        next?.focus();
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
  bindHandle($("splitHandleList"), "list", 1);
  bindHandle($("splitHandleDetail"), "detail", -1);
  bindUserMenu();
  restoreSidebar();
  restoreSplit();

  window.addEventListener("resize", () => {
    restoreSidebar();
    restoreSplit();
  });
  window.addEventListener("cs-user-changed", () => {
    restoreSplit();
  });
  document.getElementById("nav")?.addEventListener("click", () => {
    requestAnimationFrame(restoreSplit);
  });
})();
