(() => {
  const DEFAULT_NAV_ORDER = [
    "dashboard",
    "tickets",
    "messages",
    "complaints",
    "repairs",
    "notifications",
    "contracts",
    "collection",
    "renewals",
    "knowledge",
    "automations",
    "accounts"
  ];
  const DRAG_THRESHOLD = 8;

  const $ = (id) => document.getElementById(id);
  const nav = $("nav");
  if (!nav) return;

  let suppressClick = false;
  let htmlDragId = "";
  let pointerDrag = null;
  let indicator = null;

  function currentUser() {
    return document.body.dataset.deskUser || (typeof state !== "undefined" && state.user?.username) || "";
  }

  function cacheKey(user) {
    return `csNavOrder:${user}`;
  }

  function navItems() {
    return [...nav.querySelectorAll(".nav-item")];
  }

  function visibleItems() {
    return navItems().filter((item) => !item.hidden);
  }

  function itemId(item) {
    return item?.dataset?.nav || "";
  }

  function defaultOrder() {
    const present = new Set(navItems().map(itemId).filter(Boolean));
    const ordered = DEFAULT_NAV_ORDER.filter((id) => present.has(id));
    for (const id of present) {
      if (!ordered.includes(id)) ordered.push(id);
    }
    return ordered;
  }

  function mergeOrder(saved) {
    const known = defaultOrder();
    const knownSet = new Set(known);
    const seen = new Set();
    const ordered = [];
    for (const id of Array.isArray(saved) ? saved : []) {
      if (!knownSet.has(id) || seen.has(id)) continue;
      seen.add(id);
      ordered.push(id);
    }
    for (const id of known) {
      if (!seen.has(id)) ordered.push(id);
    }
    return ordered;
  }

  function applyOrder(saved) {
    const byId = new Map(navItems().map((item) => [itemId(item), item]));
    for (const id of mergeOrder(saved)) {
      const item = byId.get(id);
      if (item) nav.appendChild(item);
    }
    if (indicator) nav.appendChild(indicator);
  }

  function currentOrder() {
    return navItems().map(itemId).filter(Boolean);
  }

  function readCache(user) {
    if (!user) return [];
    try {
      const raw = JSON.parse(localStorage.getItem(cacheKey(user)) || "null");
      if (Array.isArray(raw)) return raw;
      if (raw && Array.isArray(raw.navOrder)) return raw.navOrder;
    } catch {
      /* ignore broken cache */
    }
    return [];
  }

  function writeCache(user, navOrder) {
    if (!user) return;
    localStorage.setItem(cacheKey(user), JSON.stringify({ navOrder }));
  }

  function ensureChrome() {
    navItems().forEach((item) => {
      item.setAttribute("draggable", "true");
      if (!item.querySelector(".nav-drag")) {
        const handle = document.createElement("span");
        handle.className = "nav-drag";
        handle.setAttribute("aria-hidden", "true");
        handle.textContent = "⋮⋮";
        item.appendChild(handle);
      }
    });
    if (!indicator) {
      indicator = document.createElement("div");
      indicator.className = "nav-drop-indicator";
      indicator.hidden = true;
      indicator.setAttribute("aria-hidden", "true");
      nav.appendChild(indicator);
    }
  }

  function hideIndicator() {
    if (indicator) indicator.hidden = true;
  }

  function placeIndicator(clientY) {
    if (!indicator) return null;
    const items = visibleItems().filter((item) => itemId(item) !== (htmlDragId || pointerDrag?.id));
    let before = null;
    for (const item of items) {
      const rect = item.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        before = item;
        break;
      }
    }
    indicator.hidden = false;
    if (before) nav.insertBefore(indicator, before);
    else {
      const last = items[items.length - 1];
      if (last) last.after(indicator);
      else nav.appendChild(indicator);
    }
    return before;
  }

  function moveItem(id, beforeItem) {
    const item = nav.querySelector(`.nav-item[data-nav="${CSS.escape(id)}"]`);
    if (!item) return false;
    const previous = currentOrder().join(",");
    if (beforeItem && beforeItem !== item) nav.insertBefore(item, beforeItem);
    else if (!beforeItem) {
      const lastVisible = visibleItems().filter((node) => node !== item).at(-1);
      if (lastVisible) lastVisible.after(item);
      else nav.appendChild(item);
    }
    hideIndicator();
    if (indicator) nav.appendChild(indicator);
    return currentOrder().join(",") !== previous;
  }

  async function persist(navOrder) {
    const user = currentUser();
    writeCache(user, navOrder);
    if (typeof api !== "function" || typeof state === "undefined" || !state.token) return;
    try {
      await api("/api/me/prefs", { method: "PUT", body: JSON.stringify({ navOrder }) });
    } catch (error) {
      if (typeof toast === "function") toast(error.message || "選單順序儲存失敗");
    }
  }

  async function commitOrder() {
    await persist(currentOrder());
  }

  async function loadPrefs() {
    const user = currentUser();
    if (!user) return;
    applyOrder(readCache(user));
    if (typeof api !== "function" || typeof state === "undefined" || !state.token) return;
    try {
      const data = await api("/api/me/prefs");
      const navOrder = Array.isArray(data.navOrder) ? data.navOrder : [];
      writeCache(user, navOrder);
      applyOrder(navOrder);
    } catch {
      applyOrder(readCache(user));
    }
  }

  async function resetOrder() {
    applyOrder([]);
    writeCache(currentUser(), []);
    if (typeof window.closeUserMenu === "function") window.closeUserMenu();
    if (typeof api !== "function" || typeof state === "undefined" || !state.token) {
      if (typeof toast === "function") toast("已恢復預設順序");
      return;
    }
    try {
      await api("/api/me/prefs", { method: "PUT", body: JSON.stringify({ navOrder: [] }) });
      if (typeof toast === "function") toast("已恢復預設順序");
    } catch (error) {
      if (typeof toast === "function") toast(error.message || "恢復預設順序失敗");
    }
  }

  function markDragStart(item) {
    suppressClick = true;
    htmlDragId = itemId(item);
    item.classList.add("is-dragging");
    item.setAttribute("aria-grabbed", "true");
    document.body.classList.add("nav-reordering");
  }

  function markDragEnd(item) {
    item?.classList.remove("is-dragging");
    item?.removeAttribute("aria-grabbed");
    htmlDragId = "";
    pointerDrag = null;
    hideIndicator();
    document.body.classList.remove("nav-reordering");
    setTimeout(() => { suppressClick = false; }, 0);
  }

  function bindHtmlDrag() {
    nav.addEventListener("dragstart", (event) => {
      const item = event.target.closest(".nav-item");
      if (!item || item.hidden) return;
      pointerDrag = null;
      markDragStart(item);
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", itemId(item));
    });
    nav.addEventListener("dragover", (event) => {
      if (!htmlDragId) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      placeIndicator(event.clientY);
    });
    nav.addEventListener("drop", (event) => {
      if (!htmlDragId) return;
      event.preventDefault();
      const before = placeIndicator(event.clientY);
      const changed = moveItem(htmlDragId, before);
      const item = nav.querySelector(`.nav-item[data-nav="${CSS.escape(htmlDragId)}"]`);
      markDragEnd(item);
      if (changed) commitOrder();
    });
    nav.addEventListener("dragend", () => {
      const item = htmlDragId ? nav.querySelector(`.nav-item[data-nav="${CSS.escape(htmlDragId)}"]`) : null;
      markDragEnd(item);
    });
  }

  function bindPointerDrag() {
    nav.addEventListener("pointerdown", (event) => {
      if (event.button) return;
      const item = event.target.closest(".nav-item");
      if (!item || item.hidden) return;
      pointerDrag = {
        id: itemId(item),
        item,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        active: false
      };
    });

    nav.addEventListener("pointermove", (event) => {
      if (htmlDragId) return;
      if (!pointerDrag || event.pointerId !== pointerDrag.pointerId) return;
      const dx = event.clientX - pointerDrag.startX;
      const dy = event.clientY - pointerDrag.startY;
      if (!pointerDrag.active) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
        pointerDrag.active = true;
        markDragStart(pointerDrag.item);
        try { pointerDrag.item.setPointerCapture(event.pointerId); } catch { /* already captured */ }
      }
      event.preventDefault();
      placeIndicator(event.clientY);
    });

    const finishPointer = (event) => {
      if (!pointerDrag || event.pointerId !== pointerDrag.pointerId) return;
      const drag = pointerDrag;
      if (drag.active) {
        event.preventDefault();
        const before = placeIndicator(event.clientY);
        const changed = moveItem(drag.id, before);
        markDragEnd(drag.item);
        if (changed) commitOrder();
      } else {
        pointerDrag = null;
      }
    };

    nav.addEventListener("pointerup", finishPointer);
    nav.addEventListener("pointercancel", (event) => {
      if (!pointerDrag || event.pointerId !== pointerDrag.pointerId) return;
      if (pointerDrag.active) markDragEnd(pointerDrag.item);
      else pointerDrag = null;
    });
  }

  function bindKeyboard() {
    nav.addEventListener("keydown", (event) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
      const item = event.target.closest(".nav-item");
      if (!item || item.hidden) return;
      event.preventDefault();
      const items = visibleItems();
      const index = items.indexOf(item);
      const next = items[index + (event.key === "ArrowUp" ? -1 : 1)];
      if (!next) return;
      if (event.key === "ArrowUp") nav.insertBefore(item, next);
      else next.after(item);
      item.focus();
      commitOrder();
    });
  }

  bindHtmlDrag();
  bindPointerDrag();
  bindKeyboard();

  nav.addEventListener("click", (event) => {
    if (!suppressClick) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  $("userMenuResetNav")?.addEventListener("click", () => {
    resetOrder();
  });

  window.addEventListener("cs-user-changed", () => {
    ensureChrome();
    loadPrefs();
  });

  ensureChrome();
  if (currentUser()) loadPrefs();
})();
