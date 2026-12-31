const FRONTEND_VERSION = "2026-12-31.9";
const PRODUCTION_API = "https://skyfun-cs-desk.jeff54317.workers.dev";
const PRODUCTION_WORKER_HOST = "skyfun-cs-desk.jeff54317.workers.dev";

function resolveApiBase() {
  const host = location.hostname;
  if (host === "localhost" || host === "127.0.0.1") return "http://127.0.0.1:8787";
  if (host.endsWith(".workers.dev") && host !== PRODUCTION_WORKER_HOST) return location.origin;
  return PRODUCTION_API;
}

const state = {
  token: localStorage.getItem("csToken") || "",
  api: resolveApiBase(),
  scope: "公司件",
  status: "human",
  region: "all",
  viewReady: false,
  roster: { specialists: [], counties: [], rosterCounties: [] },
  routing: { specialist: "", counties: [], onRoster: false, defaultView: "all", unmapped: false },
  assignees: [],
  sort: "latest",
  query: "",
  threads: [],
  counts: { human: 0, ai: 0 },
  unread: {},
  flags: {},
  webhookUrl: "",
  selectedId: "",
  detail: null,
  sending: false,
  attachment: null,
  user: null,
  dashboardMonth: "",
  collectionFilter: "all",
  collectionQuery: "",
  collectionPageNo: 1,
  collectionMonth: "all",
  collectionFacets: { region: new Set(), status: new Set(), office: new Set(), city: new Set(), staff: new Set() },
  arrears: null,
  arrearsError: "",
  kb: null,
  kbInbox: null,
  kbQuery: "",
  kbCategory: "",
  kbStatus: "",
  kbView: "entries",
  kbPageNo: 1,
  kbMapQuery: "",
  kbMapCategory: "",
  notificationUnread: 0,
  repairs: [],
  repairCounts: {},
  repairStatus: "",
  repairKind: "",
  notifications: [],
  blockedWords: [],
  blockedAllowlist: [],
  pendingToneConfirm: false,
  renewals: [],
  renewalStatus: "",
  renewalMonth: "",
  renewalCounty: "",
  renewalSelected: new Set(),
  complaintSelected: new Set()
};

const $ = (id) => document.getElementById(id);

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]));
}

function displayText(value) {
  let text = String(value ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (text.includes("\\n") || text.includes("\\r")) {
    text = text.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\\r/g, "\n");
  }
  return text;
}

function staffVisibleText(value) {
  return displayText(value).replaceAll("Grok Bot", "AI");
}

function threadStatus(thread) {
  return thread?.status === "normal" ? "ai" : thread?.status;
}

function previewText(value) {
  return displayText(value).replace(/\s+/g, " ").trim() || "尚無訊息";
}

const imageUrls = new Map();

function toast(text) {
  const node = $("toast");
  node.hidden = false;
  node.textContent = text;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { node.hidden = true; }, 2800);
}

function agentName() {
  return $("agentName")?.value.trim() || "客服";
}

function apiUrl(path) {
  return `${state.api.replace(/\/$/, "")}${path}`;
}

async function api(path, options = {}) {
  const headers = { ...(options.body ? { "Content-Type": "application/json" } : {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const response = await fetch(apiUrl(path), { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== "/api/login") {
    state.token = "";
    localStorage.removeItem("csToken");
    showLogin("登入已逾期，請重新進入");
    throw new Error("請重新登入");
  }
  if (!response.ok) {
    const error = new Error(data.error || "連線失敗");
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function syncMessagesLayout() {
  const onMessages = !$("app").hidden && !$("messagesPage").hidden;
  const onComplaints = !$("app").hidden && !$("complaintsPage").hidden;
  document.body.classList.toggle("desk-messages", onMessages);
  document.body.classList.toggle("desk-complaints", onComplaints);
  if (typeof window.csRestoreLayout === "function") window.csRestoreLayout();
}

function showLogin(message = "") {
  if (typeof clearDeskData === "function") clearDeskData();
  $("login").hidden = false;
  $("app").hidden = true;
  $("loginError").hidden = !message;
  $("loginError").textContent = message;
  syncMessagesLayout();
}

function userRoleLabel(user) {
  return user?.role === "admin" ? "管理員" : "客服";
}

function isAdmin() {
  return state.user?.role === "admin";
}

function syncUserChip() {
  const name = state.user ? (state.user.displayName || state.user.username || agentName()) : (agentName() || "客服");
  const role = userRoleLabel(state.user);
  if ($("userChipName")) $("userChipName").textContent = name;
  if ($("userMenuName")) $("userMenuName").textContent = name;
  if ($("userMenuRole")) $("userMenuRole").textContent = role;
  if ($("userChip")) $("userChip").setAttribute("aria-label", `${name}，${role}，開啟帳號選單`);
}

function revokeCachedImages() {
  for (const url of imageUrls.values()) URL.revokeObjectURL(url);
  imageUrls.clear();
}

function clearDeskData() {
  revokeCachedImages();
  if (typeof clearAttachment === "function") clearAttachment();
  state.threads = [];
  state.counts = { human: 0, ai: 0 };
  state.unread = {};
  state.flags = {};
  state.webhookUrl = "";
  state.selectedId = "";
  state.detail = null;
  state.query = "";
  state.notifications = [];
  state.notificationUnread = 0;
  state.repairs = [];
  state.repairCounts = {};
  state.renewals = [];
  state.renewalSelected = new Set();
  state.arrears = null;
  state.arrearsError = "";
  state.kb = null;
  state.kbInbox = null;
  state.collectionQuery = "";
  if (typeof listSignature !== "undefined") listSignature = "";
  ["list", "messages", "detail", "dashboardPage", "usersTable", "complaintsTable", "repairsTable", "notificationsList", "collectionBody", "collectionMetrics", "collectionFilters", "modalBody", "caseBody", "repairModalBody", "renewalsBoard", "renewalModalBody"].forEach((id) => {
    if ($(id)) $(id).innerHTML = "";
  });
  if ($("collectionFilters")) delete $("collectionFilters").dataset.ready;
  if ($("collectionStale")) $("collectionStale").hidden = true;
  if ($("draft")) $("draft").value = "";
  if ($("search")) $("search").value = "";
  if ($("topSearch")) $("topSearch").value = "";
  if ($("chatTitle")) $("chatTitle").textContent = "尚未選擇對話";
  if ($("chatMeta")) $("chatMeta").textContent = "請先從左側選擇聊天";
  if ($("split")) $("split").classList.remove("chat-open");
  if (typeof renderNotificationBadge === "function") renderNotificationBadge();
  if (typeof renderCounts === "function") renderCounts();
}

function logoutDesk() {
  api("/api/logout", { method: "POST", body: "{}" }).catch(() => {});
  state.token = "";
  localStorage.removeItem("csToken");
  state.user = null;
  state.viewReady = false;
  document.body.dataset.deskUser = "";
  if (typeof window.closeUserMenu === "function") window.closeUserMenu();
  closeDialog("settings");
  clearDeskData();
  showAuthTab("login");
  showLogin();
}

function showApp() {
  $("login").hidden = true;
  $("app").hidden = false;
  syncMessagesLayout();
}

function showAuthTab(which) {
  $("loginForm").hidden = which !== "login";
  $("registerForm").hidden = which !== "register";
  document.querySelectorAll(".auth-tabs button").forEach((button) => {
    const login = button.id.startsWith("showLogin");
    button.classList.toggle("active", which === "login" ? login : !login);
  });
}

function navLabel(item) {
  return item.querySelector(".label")?.textContent.trim() || item.textContent.trim();
}

function setScopeLabel(scope) {
  document.querySelectorAll(".scope-name").forEach((node) => { node.textContent = scope; });
}

function applyUser(user) {
  state.user = user || null;
  const admin = state.user?.role === "admin";
  document.querySelectorAll('[data-page="accounts"]').forEach((item) => { item.hidden = !admin; });
  if ($("complaintBulkDelete")) $("complaintBulkDelete").hidden = !admin;
  if ($("clearReadNotifications")) $("clearReadNotifications").hidden = !admin;
  if ($("renewalBulkDelete")) $("renewalBulkDelete").hidden = !admin;
  if ($("collectionAdminActions")) $("collectionAdminActions").hidden = !admin;
  document.body.dataset.deskUser = state.user?.username || "";
  if (state.user) {
    const name = state.user.displayName || state.user.username;
    $("agentName").value = name;
    const avatar = $("avatar");
    if (avatar) avatar.textContent = name.slice(0, 1) || "客";
  }
  syncUserChip();
  if (typeof restoreComplaintTab === "function") restoreComplaintTab();
  window.dispatchEvent(new Event("cs-user-changed"));
  if (!admin && !$("accountsPage").hidden) $("nav").querySelector('[data-page="messages"]').click();
}

const USER_STATUS = { pending: "待核准", approved: "已核准", disabled: "已停用" };
const ROLE_LABELS = { staff: "區域客服", supervisor: "區域主管", admin: "管理員" };
const COUNTY_GROUPS = [
  { key: "north", label: "北部", counties: ["基隆市", "臺北市", "新北市", "桃園市", "新竹縣", "新竹市", "宜蘭縣"] },
  { key: "central", label: "中部", counties: ["苗栗縣", "臺中市", "彰化縣", "南投縣", "雲林縣"] },
  { key: "south", label: "南部", counties: ["嘉義縣", "嘉義市", "臺南市", "高雄市", "屏東縣"] },
  { key: "east", label: "東部", counties: ["花蓮縣", "臺東縣"] },
  { key: "islands", label: "離島", counties: ["澎湖縣", "金門縣", "連江縣"] }
];
const countyPickerState = { username: "", selected: new Set(), anchor: null };

function roleLabel(role) {
  return ROLE_LABELS[role] || ROLE_LABELS.staff;
}

function scopeHintText() {
  if (!state.user || state.user.role === "admin") return "";
  const counties = state.routing?.counties || [];
  if (counties.length) return "";
  if (state.user.role === "supervisor") {
    return "您尚未被指定負責縣市，目前只能看到公共區與自己負責的對話。請聯絡管理員設定主管縣市。";
  }
  return "您尚未對應負責專員，目前只能看到公共區與自己負責的對話。請聯絡管理員完成專員對應。";
}

function renderScopeHint() {
  const box = $("scopeHint");
  if (!box) return;
  const text = scopeHintText();
  box.hidden = !text;
  box.textContent = text;
}

function groupedCounties() {
  const allowed = new Set(state.roster.counties || []);
  return COUNTY_GROUPS.map((group) => ({
    ...group,
    counties: group.counties.filter((county) => !allowed.size || allowed.has(county))
  })).filter((group) => group.counties.length);
}

function allPickerCounties() {
  return groupedCounties().flatMap((group) => group.counties);
}

function parseCountyDataset(node) {
  try {
    const value = JSON.parse(node?.dataset.counties || "[]");
    return Array.isArray(value) ? value.filter(Boolean) : [];
  } catch {
    return [];
  }
}

function selectedCountiesForUser(username) {
  const cell = $("usersTable").querySelector(`[data-counties-user="${CSS.escape(username)}"]`);
  return parseCountyDataset(cell);
}

function collectionAccessCell(user) {
  if (user.role === "admin" || user.role === "supervisor") {
    return `<span class="muted">依角色開放</span>`;
  }
  const on = Boolean(user.collectionAccess);
  return `<label class="collection-access-toggle"><input type="checkbox" data-collection-user="${esc(user.username)}" ${on ? "checked" : ""}> 允許查看</label>`;
}

function countyCellHtml(user) {
  const enabled = user.role === "supervisor";
  const selected = user.supervisorCounties || [];
  const chips = selected.length
    ? selected.map((county) => `<span class="county-chip">${esc(county)}</span>`).join("")
    : `<span class="county-unset">未設定</span>`;
  const hint = enabled ? "" : `<span class="county-role-hint">僅區域主管可設定</span>`;
  return `<div class="county-cell${enabled ? "" : " is-disabled"}" data-counties-user="${esc(user.username)}" data-counties="${esc(JSON.stringify(selected))}" title="${enabled ? "設定主管縣市" : "僅區域主管可設定主管縣市"}">
    <div class="county-chip-list">${chips}</div>
    <button class="btn ghost btn-sm" type="button" data-open-counties="${esc(user.username)}" ${enabled ? "" : "disabled"} aria-haspopup="dialog" aria-expanded="false">選擇</button>
    ${hint}
  </div>`;
}

function countyPickerIsOpen() {
  return Boolean($("countyPicker") && !$("countyPicker").hidden);
}

function renderCountyPicker() {
  const body = $("countyPickerBody");
  if (!body) return;
  const selected = countyPickerState.selected;
  body.innerHTML = groupedCounties().map((group) => {
    const allOn = group.counties.every((county) => selected.has(county));
    const someOn = group.counties.some((county) => selected.has(county));
    return `<section class="county-group">
      <div class="county-group-head">
        <strong>${esc(group.label)}</strong>
        <button type="button" class="county-group-toggle${allOn ? " is-on" : someOn ? " is-partial" : ""}" data-county-group="${esc(group.key)}" aria-pressed="${allOn ? "true" : "false"}">${allOn ? "取消全選" : "全選此區"}</button>
      </div>
      <div class="county-pick-chips">
        ${group.counties.map((county) => `<button type="button" class="county-pick-chip${selected.has(county) ? " is-on" : ""}" data-county-pick="${esc(county)}" role="checkbox" aria-checked="${selected.has(county) ? "true" : "false"}">${esc(county)}</button>`).join("")}
      </div>
    </section>`;
  }).join("");
}

function placeCountyPicker() {
  const panel = $("countyPickerPanel");
  const picker = $("countyPicker");
  if (!panel || !picker || picker.hidden) return;
  const mobile = window.innerWidth <= 780;
  picker.classList.toggle("is-sheet", mobile);
  if (mobile) {
    panel.style.left = "";
    panel.style.top = "";
    panel.style.width = "";
    return;
  }
  const rect = countyPickerState.anchor?.getBoundingClientRect?.() || { left: 24, bottom: 80, top: 80 };
  const width = Math.min(440, window.innerWidth - 24);
  panel.style.width = `${width}px`;
  let left = rect.left;
  if (left + width > window.innerWidth - 12) left = window.innerWidth - width - 12;
  panel.style.left = `${Math.max(12, left)}px`;
  panel.style.top = "12px";
  const height = panel.offsetHeight;
  let top = rect.bottom + 8;
  if (top + height > window.innerHeight - 12) top = Math.max(12, rect.top - height - 8);
  if (top + height > window.innerHeight - 12) top = Math.max(12, window.innerHeight - height - 12);
  panel.style.top = `${top}px`;
}

function openCountyPicker(username, anchor) {
  const cell = $("usersTable").querySelector(`[data-counties-user="${CSS.escape(username)}"]`);
  if (!cell || cell.classList.contains("is-disabled")) return;
  countyPickerState.username = username;
  countyPickerState.selected = new Set(parseCountyDataset(cell));
  countyPickerState.anchor = anchor;
  const picker = $("countyPicker");
  if (!picker) return;
  picker.hidden = false;
  $("countyPickerTitle").textContent = `選擇主管縣市｜${username}`;
  renderCountyPicker();
  document.querySelectorAll("[data-open-counties]").forEach((button) => {
    button.setAttribute("aria-expanded", button.dataset.openCounties === username ? "true" : "false");
  });
  requestAnimationFrame(() => {
    placeCountyPicker();
    $("countyPickerSave")?.focus();
  });
}

function closeCountyPicker() {
  const picker = $("countyPicker");
  if (!picker || picker.hidden) return;
  picker.hidden = true;
  countyPickerState.username = "";
  countyPickerState.selected = new Set();
  countyPickerState.anchor = null;
  document.querySelectorAll("[data-open-counties]").forEach((button) => button.setAttribute("aria-expanded", "false"));
}

async function saveCountyPicker() {
  const username = countyPickerState.username;
  if (!username) return;
  const roleNode = $("usersTable").querySelector(`select[data-role-user="${CSS.escape(username)}"]`);
  const role = roleNode?.value || "supervisor";
  const supervisorCounties = allPickerCounties().filter((county) => countyPickerState.selected.has(county));
  const saveBtn = $("countyPickerSave");
  if (saveBtn) saveBtn.disabled = true;
  try {
    await api(`/api/users/${encodeURIComponent(username)}/role`, {
      method: "POST",
      body: JSON.stringify({ role, supervisorCounties })
    });
    toast("已更新主管縣市");
    closeCountyPicker();
    await loadUsers();
  } catch (error) {
    toast(error.message);
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

async function loadUsers() {
  const box = $("usersTable");
  closeCountyPicker();
  try {
    const data = await api("/api/users");
    const users = data.users || [];
    if (!users.length) {
      box.innerHTML = `<div class="accounts-empty">目前沒有註冊的帳號</div>`;
      return;
    }
    const specialists = state.roster.specialists || [];
    box.innerHTML = `<table class="account-table"><thead><tr><th>帳號</th><th>姓名</th><th>角色</th><th>負責專員</th><th>主管縣市</th><th>催收權限</th><th>狀態</th><th>註冊時間</th><th>操作</th></tr></thead><tbody>${users.map((u) => `<tr>
      <td>${esc(u.username)}</td>
      <td><div class="name-edit">
        <input class="input name-input" data-name-user="${esc(u.username)}" maxlength="30" value="${esc(u.displayName || "")}" aria-label="編輯姓名">
        <button class="btn ghost btn-sm" type="button" data-save-name="${esc(u.username)}">儲存</button>
      </div></td>
      <td><select data-role-user="${esc(u.username)}" aria-label="設定角色">
        ${["staff", "supervisor", "admin"].map((role) => `<option value="${role}" ${role === (u.role || "staff") ? "selected" : ""}>${ROLE_LABELS[role]}</option>`).join("")}
      </select></td>
      <td><select data-roster-user="${esc(u.username)}" aria-label="設定負責專員">
        <option value="">未指定</option>
        ${specialists.map((item) => `<option value="${esc(item.name)}" ${item.name === (u.specialist || u.resolvedSpecialist) ? "selected" : ""}>${esc(item.name)}</option>`).join("")}
      </select></td>
      <td class="county-cell-td">${countyCellHtml(u)}</td>
      <td>${collectionAccessCell(u)}</td>
      <td>${esc(USER_STATUS[u.status] || u.status)}</td>
      <td>${esc(formatDeskDateTime(u.createdAt))}</td>
      <td><div class="row-actions">
        ${u.status !== "approved" ? `<button class="btn primary btn-sm" type="button" data-user="${esc(u.username)}" data-action="approve">核准</button>` : ""}
        ${u.status !== "disabled" ? `<button class="btn ghost btn-sm" type="button" data-user="${esc(u.username)}" data-action="disable">停用</button>` : ""}
        <button class="btn ghost btn-sm" type="button" data-user="${esc(u.username)}" data-action="delete">刪除</button>
      </div></td></tr>`).join("")}</tbody></table>`;
  } catch (error) {
    box.innerHTML = `<div class="accounts-empty">${esc(error.message)}</div>`;
  }
}

function renderBlockedWordChips(items) {
  const chips = $("blockedWordChips");
  const count = $("blockedWordsCount");
  if (!chips || !count) return;
  const list = items || [];
  count.textContent = `${list.length} 個`;
  state.blockedWords = list.map((item) => item.word || item);
  if (!list.length) {
    chips.innerHTML = `<div class="blocked-words-empty">目前沒有敏感詞</div>`;
    return;
  }
  chips.innerHTML = list.map((item) => `<span class="blocked-word-chip">${esc(item.word)}<button type="button" data-blocked-id="${esc(item.id)}" aria-label="刪除 ${esc(item.word)}">×</button></span>`).join("");
}

async function loadBlockedWordsAdmin() {
  const errorBox = $("blockedWordsError");
  if (errorBox) {
    errorBox.hidden = true;
    errorBox.textContent = "";
  }
  try {
    const data = await api("/api/admin/blocked-words");
    renderBlockedWordChips(data.items || []);
  } catch (error) {
    if (errorBox) {
      errorBox.hidden = false;
      errorBox.textContent = error.message;
    }
  }
}

async function addBlockedWordsFromInput() {
  const input = $("blockedWordInput");
  const errorBox = $("blockedWordsError");
  const text = input?.value || "";
  if (errorBox) {
    errorBox.hidden = true;
    errorBox.textContent = "";
  }
  try {
    const data = await api("/api/admin/blocked-words", {
      method: "POST",
      body: JSON.stringify({ text })
    });
    if (input) input.value = "";
    renderBlockedWordChips(data.items || []);
    toast(data.added?.length ? `已新增 ${data.added.length} 個敏感詞` : "這些敏感詞已經在清單裡");
  } catch (error) {
    if (errorBox) {
      errorBox.hidden = false;
      errorBox.textContent = error.message;
    } else {
      toast(error.message);
    }
  }
}

function renderAllowlistChips(items) {
  const chips = $("allowlistChips");
  const count = $("allowlistCount");
  if (!chips || !count) return;
  const list = items || [];
  count.textContent = `${list.length} 個自訂`;
  if (!list.length) {
    chips.innerHTML = `<div class="blocked-words-empty">目前沒有自訂放行詞</div>`;
    return;
  }
  chips.innerHTML = list.map((item) => `<span class="blocked-word-chip">${esc(item.phrase)}<button type="button" data-allow-id="${esc(item.id)}" aria-label="刪除 ${esc(item.phrase)}">×</button></span>`).join("");
}

async function loadAllowlistAdmin() {
  const errorBox = $("allowlistError");
  if (errorBox) {
    errorBox.hidden = true;
    errorBox.textContent = "";
  }
  try {
    const data = await api("/api/admin/blocked-allowlist");
    renderAllowlistChips(data.items || []);
    const defaults = $("allowlistDefaults");
    if (defaults) defaults.textContent = `內建放行詞：${(data.defaults || []).join("、")}`;
    state.blockedAllowlist = [...(data.defaults || []), ...(data.phrases || [])];
  } catch (error) {
    if (errorBox) {
      errorBox.hidden = false;
      errorBox.textContent = error.message;
    }
  }
}

async function addAllowlistFromInput() {
  const input = $("allowlistInput");
  const errorBox = $("allowlistError");
  const text = input?.value || "";
  if (errorBox) {
    errorBox.hidden = true;
    errorBox.textContent = "";
  }
  try {
    const data = await api("/api/admin/blocked-allowlist", {
      method: "POST",
      body: JSON.stringify({ text })
    });
    if (input) input.value = "";
    renderAllowlistChips(data.items || []);
    state.blockedAllowlist = [...(data.defaults || []), ...(data.phrases || [])];
    toast(data.added?.length ? `已新增 ${data.added.length} 個放行詞` : "這些放行詞已經在清單裡");
  } catch (error) {
    if (errorBox) {
      errorBox.hidden = false;
      errorBox.textContent = error.message;
    } else {
      toast(error.message);
    }
  }
}

async function loadToneSettings() {
  const errorBox = $("toneSettingsError");
  if (errorBox) {
    errorBox.hidden = true;
    errorBox.textContent = "";
  }
  try {
    const data = await api("/api/admin/tone-settings");
    if ($("toneCheckEnabled")) $("toneCheckEnabled").checked = data.enabled !== false;
    const levels = Array.isArray(data.blockLevels) ? data.blockLevels : ["block"];
    if ($("toneBlockLevel")) $("toneBlockLevel").checked = levels.includes("block");
    if ($("toneWarnLevel")) $("toneWarnLevel").checked = levels.includes("warn");
  } catch (error) {
    if (errorBox) {
      errorBox.hidden = false;
      errorBox.textContent = error.message;
    }
  }
}

async function saveToneSettings() {
  const errorBox = $("toneSettingsError");
  if (errorBox) {
    errorBox.hidden = true;
    errorBox.textContent = "";
  }
  const blockLevels = [];
  if ($("toneBlockLevel")?.checked) blockLevels.push("block");
  if ($("toneWarnLevel")?.checked) blockLevels.push("warn");
  try {
    await api("/api/admin/tone-settings", {
      method: "POST",
      body: JSON.stringify({
        enabled: Boolean($("toneCheckEnabled")?.checked),
        blockLevels
      })
    });
    toast("已儲存語氣設定");
  } catch (error) {
    if (errorBox) {
      errorBox.hidden = false;
      errorBox.textContent = error.message;
    }
  }
}

const DESK_TIME_ZONE = "Asia/Taipei";
const deskDateTimeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: DESK_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

function deskDateParts(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const bag = {};
  for (const part of deskDateTimeFormat.formatToParts(date)) {
    if (part.type !== "literal") bag[part.type] = part.value;
  }
  if (bag.hour === "24") bag.hour = "00";
  return bag;
}

function formatDeskDateTime(at, now = Date.now()) {
  if (at == null || at === "") return "—";
  const parts = deskDateParts(at);
  if (!parts) return "—";
  const clockText = `${parts.hour}:${parts.minute}`;
  const current = deskDateParts(now);
  if (current && parts.year === current.year) return `${parts.month}/${parts.day} ${clockText}`;
  return `${parts.year}/${parts.month}/${parts.day} ${clockText}`;
}

function clock(at) {
  return formatDeskDateTime(at);
}

function visual(thread) {
  if (threadStatus(thread) === "ai") return { badge: "b-orange", item: "status-ai", label: "AI 問答中" };
  if (thread.accepted) return { badge: "b-green", item: "status-green", label: "已由專人接手" };
  const seconds = thread.queuedAt ? (Date.now() - thread.queuedAt) / 1000 : 0;
  if (seconds >= 300) return { badge: "b-red", item: "status-red", label: "尚未接手" };
  if (seconds >= 180) return { badge: "b-orange", item: "status-yellow", label: "再次提醒" };
  return { badge: "b-gray", item: "status-normal", label: "等待接案" };
}

function statusBadge(thread) {
  const look = visual(thread);
  return `<span class="badge ${look.badge}">${esc(look.label)}</span>`;
}

function sensitiveBadge(thread) {
  return thread?.sensitive ? `<span class="badge b-red">敏感</span>` : "";
}

function threadOwner(thread) {
  return thread.claimedBy || thread.assignee || "";
}

function countyLabel(thread) {
  if (thread.county) return thread.county;
  return "公共區";
}

function ownerMatchesMe(thread) {
  const owner = threadOwner(thread).replace(/（admin）|\(admin\)/g, "").replace(/\s/g, "");
  if (!owner) return false;
  const names = [state.routing?.specialist, state.user?.displayName, state.user?.username]
    .map((value) => String(value || "").replace(/\s/g, ""))
    .filter(Boolean);
  return names.some((name) => owner === name || owner.includes(name) || name.includes(owner));
}

function threadInCurrentView(thread) {
  const view = state.region || "all";
  const county = thread.county || "";
  const rosterCounties = new Set(state.roster.rosterCounties || []);
  const publicArea = !county || !rosterCounties.has(county);
  const owner = threadOwner(thread);
  if (view === "all") return true;
  if (view === "public") return publicArea;
  if (view === "mine") {
    if (ownerMatchesMe(thread)) return true;
    if (!state.routing?.onRoster) return true;
    if (publicArea) return false;
    if (!(state.routing.counties || []).includes(county)) return false;
    if (owner && !ownerMatchesMe(thread)) return false;
    return true;
  }
  if (view.startsWith("specialist:")) {
    const name = view.slice("specialist:".length);
    const specialist = (state.roster.specialists || []).find((item) => item.name === name);
    if (owner.replace(/\s/g, "").includes(name)) return true;
    if (!specialist) return false;
    if (publicArea) return false;
    if (!specialist.counties.includes(county)) return false;
    if (owner && !owner.replace(/\s/g, "").includes(name)) return false;
    return true;
  }
  if (view.startsWith("county:")) return county === view.slice("county:".length);
  return true;
}

function fillRegionSwitch() {
  const select = $("region");
  if (!select) return;
  const current = state.region;
  const rosterCounties = state.roster.rosterCounties || [];
  const allowed = state.user?.role === "admin" ? rosterCounties : (state.routing?.counties || []).filter((county) => rosterCounties.includes(county) || (state.routing?.counties || []).includes(county));
  const counties = state.user?.role === "admin" ? rosterCounties : [...new Set(allowed)];
  select.innerHTML = [
    `<option value="mine">我的區域</option>`,
    `<option value="public">公共區</option>`,
    ...counties.map((county) => `<option value="county:${esc(county)}">${esc(county)}</option>`),
    `<option value="all">全部</option>`
  ].join("");
  select.value = [...select.options].some((option) => option.value === current) ? current : (state.routing.defaultView || "all");
  state.region = select.value;
}

function visibleThreads() {
  const query = state.query.trim().toLowerCase();
  const list = state.threads.filter((thread) => {
    if (threadStatus(thread) !== state.status) return false;
    if (!threadInCurrentView(thread)) return false;
    if (!query) return true;
    return `${thread.displayName} ${thread.lastText} ${thread.audience} ${thread.county || ""} ${threadOwner(thread)}`.toLowerCase().includes(query);
  });
  list.sort((a, b) => {
    if (state.sort === "unread") return b.unread - a.unread || b.lastAt - a.lastAt;
    if (state.sort === "wait") return (a.queuedAt || a.lastAt) - (b.queuedAt || b.lastAt);
    return b.lastAt - a.lastAt;
  });
  return list;
}

function renderCounts() {
  $("countHuman").textContent = state.counts.human || 0;
  $("countAi").textContent = state.counts.ai || 0;
  const company = state.unread["公司件"] || 0;
  const business = state.unread["業務件"] || 0;
  $("unreadCompany").hidden = !company;
  $("unreadBusiness").hidden = !business;
  $("unreadCompany").textContent = company;
  $("unreadBusiness").textContent = business;
  const ready = state.flags.line && state.flags.grok;
  const live = $("liveBadge");
  if (live) {
    live.textContent = ready ? "官方帳號已接上" : "接線尚未完成";
    live.className = ready ? "badge b-green" : "badge b-orange";
    live.title = ready ? "官方帳號與 AI 已接上" : "接線尚未完成";
  }
  $("seedBtn").hidden = !state.flags.demo;
  if ($("settings").classList.contains("show")) $("modalBody").innerHTML = settingsHtml();
}

let listSignature = "";
function renderList() {
  const list = visibleThreads();
  const nextSignature = [
    state.status,
    state.region,
    state.query,
    state.selectedId,
    list.map((thread) => {
      const bucket = thread.queuedAt ? Math.floor((Date.now() - thread.queuedAt) / 60000) : 0;
      return `${thread.id}:${thread.updatedAt}:${thread.complaintLevel || ""}:${thread.sensitive ? 1 : 0}:${thread.unread}:${threadStatus(thread)}:${thread.accepted}:${thread.lastText}:${bucket}`;
    }).join("|")
  ].join("~");
  if (nextSignature === listSignature) return;
  listSignature = nextSignature;
  const emptyCopy = {
    human: "目前沒有轉人工中的對話",
    ai: "目前沒有 AI 問答中的對話"
  }[state.status];
  $("list").innerHTML = list.length ? list.map((thread) => {
    const look = visual(thread);
    const showClock = !(threadStatus(thread) === "human" && thread.queuedAt);
    return `<div class="message-item ${look.item}${thread.id === state.selectedId ? " is-selected" : ""}" data-id="${esc(thread.id)}" role="button" tabindex="0">
      <div class="message-item-top">
        <div>
          <div class="message-item-title">${esc(thread.displayName)}${thread.unread ? " · 未讀" : ""} ${levelBadge(thread.complaintLevel)} ${sensitiveBadge(thread)}</div>
          <span class="route-badges"><span class="badge b-gray">${esc(countyLabel(thread))}</span><span class="badge b-gray">${esc(threadOwner(thread) || "尚未接手")}</span>${sensitiveBadge(thread)}</span>
        </div>
        <span class="badge ${look.badge}">${esc(look.label)}</span>
      </div>
      <div class="message-snippet">${esc(previewText(thread.lastText))}</div>
      <div class="message-routing">
        <span class="${showClock ? "message-owner" : ""}">負責人員：<b>${esc(thread.assignee || "尚未指定")}</b></span>
        ${showClock ? `<span class="message-time">時間：<b>${clock(thread.lastAt)}</b></span>` : "<span></span>"}
        <span>身分：<b>${esc(thread.audience || "未綁定")}</b></span>
        <span>${thread.unread ? "有未讀訊息" : "已讀"}</span>
      </div>
    </div>`;
  }).join("") : `<div class="message-list-empty"><div><div class="empty-icon">□</div><strong>${emptyCopy}</strong><div>官方帳號一有新訊息，就會出現在這裡。</div></div></div>`;
}

function renderChat() {
  const thread = state.detail?.thread;
  const box = $("messages");
  const draft = $("draft");
  const send = $("send");
  if (!thread) {
    $("split")?.classList.remove("detail-open");
    $("chatTitle").textContent = "尚未選擇對話";
    $("chatMeta").textContent = "";
    $("chatStatus").className = "badge b-gray";
    $("chatStatus").textContent = "訊息中心";
    $("deleteThread").hidden = true;
    box.innerHTML = `<div class="message-chat-empty"><div><strong>請從左側選擇對話</strong></div></div>`;
    draft.placeholder = "尚未選擇對話";
    draft.disabled = true;
    send.disabled = true;
    $("attachBtn").disabled = true;
    renderAttachPreview();
    syncBlockedComposer();
    $("detail").innerHTML = "";
    if (typeof window.csRestoreLayout === "function") window.csRestoreLayout();
    return;
  }
  $("split")?.classList.add("detail-open");
  const look = visual(thread);
  $("chatTitle").innerHTML = `${esc(thread.displayName)}｜${esc(countyLabel(thread))} ${levelBadge(thread.complaintLevel)} ${sensitiveBadge(thread)}`;
  $("chatMeta").textContent = threadOwner(thread) ? `負責人員：${threadOwner(thread)}` : "公司回覆會從這裡送到官方帳號";
  $("chatStatus").className = `badge ${look.badge}`;
  $("chatStatus").textContent = look.label;
  $("deleteThread").hidden = state.user?.role !== "admin";
  const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
  const messages = (state.detail.messages || []).map((message) => {
    if (message.role === "system") return `<div class="system-line">${esc(staffVisibleText(message.text))}</div>`;
    const mine = message.role === "agent" || message.role === "ai";
    const who = message.role === "ai" ? "AI" : message.sender || (mine ? "客服" : thread.displayName);
    return `<div class="bubble-row${mine ? " me" : ""}"><div class="bubble">${bubbleBody(message)}</div><span class="bubble-meta">${esc(who)} · ${clock(message.at)}</span></div>`;
  }).join("");
  const suggestion = thread.suggestedReply
    ? `<article class="suggestion"><b>AI 草稿</b><p>${esc(displayText(thread.suggestedReply))}</p><button class="btn primary" id="useSuggestion" type="button">改由人工送出這則</button></article>`
    : "";
  box.innerHTML = `<div class="thread">${messages || `<div class="system-line">這段對話還沒有訊息</div>`}</div>${suggestion}`;
  hydrateChatImages(box).then(() => {
    if (stick) box.scrollTop = box.scrollHeight;
  });
  bindChatMediaScroll(box, stick);
  if (stick) box.scrollTop = box.scrollHeight;
  draft.disabled = false;
  draft.placeholder = `回覆${thread.displayName}，這則訊息會送到官方帳號`;
  send.disabled = state.sending;
  $("attachBtn").disabled = state.sending;
  renderAttachPreview();
  syncBlockedComposer();
  renderDetail(thread);
  if (typeof window.csRestoreLayout === "function") window.csRestoreLayout();
  else if (typeof window.csRestoreDetailLayout === "function") window.csRestoreDetailLayout();
}

function publicMediaUrl(path) {
  if (!path) return "";
  return `${state.api.replace(/\/$/, "")}${path}`;
}

function formatBytes(size) {
  const n = Number(size) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function bubbleBody(message) {
  if (message.kind === "video" && message.publicPath) {
    const poster = message.previewPath ? ` poster="${esc(publicMediaUrl(message.previewPath))}"` : "";
    return `<video class="bubble-video" src="${esc(publicMediaUrl(message.publicPath))}"${poster} controls playsinline preload="metadata"></video>`;
  }
  if (message.kind === "file" && message.publicPath) {
    return `<div class="bubble-file"><b>${esc(message.filename || "檔案")}</b><span class="muted">${esc(formatBytes(message.byteLength))}</span><a href="${esc(publicMediaUrl(message.publicPath))}" target="_blank" rel="noopener">下載檔案</a></div>`;
  }
  const imageLike = message.kind === "image" || message.mediaId || message.text === "[圖片]";
  if (imageLike && message.publicPath) {
    return `<img class="bubble-image" src="${esc(publicMediaUrl(message.publicPath))}" alt="${esc(message.filename || "聊天圖片")}">`;
  }
  if (imageLike && message.mediaId) {
    return `<img class="bubble-image" data-media="${esc(message.mediaId)}" alt="聊天圖片">`;
  }
  if (imageLike) {
    return `<span>[圖片]</span><div class="bubble-image-note">這張圖當時沒有保存，無法再顯示原圖。</div>`;
  }
  return esc(displayText(message.text));
}

function bindChatMediaScroll(box, stick) {
  if (!stick) return;
  box.querySelectorAll("img.bubble-image, video.bubble-video").forEach((node) => {
    const bump = () => { box.scrollTop = box.scrollHeight; };
    node.addEventListener("load", bump, { once: true });
    node.addEventListener("loadeddata", bump, { once: true });
  });
}

async function hydrateChatImages(box) {
  const images = [...box.querySelectorAll("img[data-media]")];
  await Promise.all(images.map(async (img) => {
    const id = img.dataset.media;
    try {
      if (!imageUrls.has(id)) {
        const response = await fetch(apiUrl(`/api/media/${encodeURIComponent(id)}`), {
          headers: state.token ? { Authorization: `Bearer ${state.token}` } : {}
        });
        if (response.status === 401) {
          state.token = "";
          localStorage.removeItem("csToken");
          showLogin("登入已逾期，請重新進入");
          return;
        }
        if (!response.ok) throw new Error("圖片載入失敗");
        imageUrls.set(id, URL.createObjectURL(await response.blob()));
      }
      img.src = imageUrls.get(id);
    } catch {
      img.replaceWith(Object.assign(document.createElement("span"), { textContent: "[圖片]" }));
    }
  }));
}

function renderDetail(thread) {
  if (!thread) {
    $("detail").innerHTML = `
      <div class="card contract-info-card"><div class="section-title"><h3>媒合與合約資訊</h3></div><div class="message-detail-block">選擇對話後，這裡會帶出名稱與進線來源。</div></div>
      <div class="card"><div class="section-title"><h3>客戶與案件資訊</h3></div><div class="message-list-empty" style="min-height:140px"><div><div class="empty-icon">□</div><strong>尚未選擇對話</strong></div></div></div>
      <div class="card tag-push-card"><div class="section-title"><h3>標籤與推播控制</h3></div><div class="message-detail-block">公司端回覆官方帳號一律透過這個客服平台。接手後 AI 會停止自動回覆。</div></div>`;
    return;
  }
  const options = (items, current) => items.map((item) => `<option ${item === current ? "selected" : ""}>${esc(item)}</option>`).join("");
  $("detail").innerHTML = `
    <div class="card contract-info-card">
      <div class="section-title"><h3>媒合與合約資訊</h3></div>
      <dl class="contract-kv">
        <dt>顯示名稱</dt><dd>${esc(thread.displayName)}</dd>
        <dt>官方帳號</dt><dd>${thread.id.startsWith("U") ? `LINE 好友 ${esc(thread.id.slice(-4))}` : "測試進線"}</dd>
        <dt>媒合編號</dt><dd>尚未綁定</dd>
        <dt>合約狀態</dt><dd>尚未帶入 CRM</dd>
      </dl>
    </div>
    <div class="card">
      <div class="section-title"><h3>客戶與案件資訊</h3><span class="route-badges">${statusBadge(thread)}${sensitiveBadge(thread)}</span></div>
      <div class="detail-fields">
        <label class="field">縣市<select data-meta="county" aria-label="縣市">${["公共區", ...(state.roster.counties || [])].map((item) => `<option value="${item === "公共區" ? "" : esc(item)}" ${(item === "公共區" ? !thread.county : item === thread.county) ? "selected" : ""}>${esc(item)}</option>`).join("")}</select></label>
        <label class="field">服務區域<select data-meta="region">${options(["未分區", "北區", "中區", "南區"], thread.region)}</select></label>
        <label class="field">身分<select data-meta="audience">${options(["未綁定", "房東", "房客", "新客戶"], thread.audience)}</select></label>
        <label class="field">資料範圍<select data-meta="scope">${options(["公司件", "業務件"], thread.scope)}</select></label>
        ${state.user?.canReassign || state.user?.role === "admin" || state.user?.role === "supervisor" ? `<label class="field">轉派負責人<select id="reassignSelect" aria-label="轉派負責人"><option value="">選擇帳號…</option>${(state.assignees || []).map((item) => `<option value="${esc(item.username)}">${esc(item.displayName)}（${esc(roleLabel(item.role))}）</option>`).join("")}</select></label>` : ""}
      </div>
    </div>
    <div class="card complaint-detail">
      <div class="section-title"><h3>客訴分級</h3>${levelBadge(thread.complaintLevel)}</div>
      ${complaintDetailHtml(thread)}
      <label class="field">手動設定客訴等級
        <select data-complaint-level aria-label="手動設定客訴等級">
          <option value="">${thread.complaintLevel ? "調整等級…" : "標記為客訴…"}</option>
          ${["S", "A", "B", "C"].map((lv) => `<option value="${lv}" ${lv === thread.complaintLevel ? "disabled" : ""}>${lv}級</option>`).join("")}
        </select>
      </label>
    </div>
    <div class="card">
      <div class="section-title"><h3>修繕紀錄</h3></div>
      ${repairDetailHtml()}
      <div class="detail-actions">
        <button class="btn primary" id="createRepair" type="button">建立修繕紀錄</button>
      </div>
    </div>
    <div class="card tag-push-card">
      <div class="section-title"><h3>標籤與推播控制</h3></div>
      <div class="message-detail-block">回覆只會從這個平台送到官方帳號。接手後 AI 會停止自動回覆。</div>
      <label class="sensitive-toggle">
        <input type="checkbox" id="sensitiveToggle" ${thread.sensitive ? "checked" : ""}>
        敏感案件
      </label>
      ${thread.sensitive ? `<div class="sensitive-hint">敏感案件：不會自動交回 AI</div>` : ""}
      <div class="detail-actions">
        <button class="btn ghost" id="release" type="button">交回 AI</button>
        <button class="btn primary" id="takeover" type="button" ${thread.accepted ? "disabled" : ""}>立即接手</button>
      </div>
    </div>`;
}

function monthKey(time) {
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(key) {
  const [year, month] = String(key).split("-");
  return `${year} 年 ${month} 月`;
}

function dashboardMonths() {
  const now = new Date();
  const keys = [];
  for (let i = 0; i < 8; i += 1) keys.push(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
  if (!keys.includes(state.dashboardMonth)) state.dashboardMonth = keys[0];
  return keys;
}

function renderDashboard() {
  const months = dashboardMonths();
  const rows = state.threads.filter((thread) => monthKey(thread.lastAt) === state.dashboardMonth);
  const humanRows = rows.filter((thread) => threadStatus(thread) === "human");
  const pending = humanRows.filter((thread) => !thread.accepted).length;
  const working = humanRows.filter((thread) => thread.accepted).length;
  const humanDone = 0;
  const human = pending + working;
  const aiAsking = rows.filter((thread) => threadStatus(thread) === "ai").length;
  const aiDone = 0;
  const ai = aiAsking;
  const total = rows.length;
  const humanPercent = total ? Math.round((human / total) * 100) : 0;
  const aiPercent = total ? 100 - humanPercent : 0;
  const intakeRows = rows.filter((thread) => thread.audience === "房東" || thread.audience === "房客");
  const name = agentName();
  const mine = rows.filter((thread) => (thread.assignee || "").replace(/\s/g, "") === name.replace(/\s/g, ""));
  const landlord = mine.filter((thread) => thread.audience === "房東").length;
  const tenant = mine.filter((thread) => thread.audience === "房客").length;
  const region = mine.find((thread) => thread.region)?.region || "未分區";
  const role = roleLabel(state.user?.role);
  const title = state.user?.role === "admin" ? "客服營運總覽" : "我的客服工作";
  const label = monthLabel(state.dashboardMonth);
  $("dashboardPage").innerHTML = `
    <div class="page-header">
      <div>
        <h2>${title}</h2>
        <div class="sub">${esc(state.scope)}・${label}人工與 AI 協助處理比例</div>
      </div>
      <select class="dashboard-month-select" id="dashboardMonth" aria-label="統計月份">
        ${months.map((month) => `<option value="${month}" ${month === state.dashboardMonth ? "selected" : ""}>${monthLabel(month)}</option>`).join("")}
      </select>
    </div>
    <div class="dashboard-role-note">目前角色：<b>${role}</b>・統計範圍：${esc(state.scope)}</div>
    <div class="simple-dashboard-summary">
      <div class="card simple-summary-card"><span>本期對話總數</span><b>${total}</b><small>${label}全部對話</small><i class="simple-summary-icon">Σ</i></div>
      <button type="button" class="card simple-summary-card human is-link" data-go="human"><span>轉人工處理占比</span><b>${humanPercent}%</b><small>${human} 件由客服／業務接手</small><i class="simple-summary-icon">人</i></button>
      <button type="button" class="card simple-summary-card ai is-link" data-go="ai"><span>AI 協助處理占比</span><b>${aiPercent}%</b><small>${ai} 件由 AI 持續處理</small><i class="simple-summary-icon">AI</i></button>
      <div class="card simple-summary-card intake"><span>當月總收件數</span><b>${intakeRows.length}</b><small>房東與房客進線</small><i class="simple-summary-icon">收</i></div>
      <div class="card simple-summary-card matched"><span>成功媒合合約</span><b>—</b><small>合約媒合尚未接上</small><i class="simple-summary-icon">約</i></div>
    </div>
    <div class="simple-dashboard-sections">
      <section class="card simple-work-panel human">
        <div class="simple-work-head"><div class="simple-work-title"><i>人</i><div><h3>人工處理</h3><div class="muted">已轉由客服或業務人員處理</div></div></div><div class="simple-percent">${humanPercent}%</div></div>
        <div class="simple-progress"><i style="width:${humanPercent}%"></i></div>
        <div class="simple-work-stats"><div class="simple-work-stat"><span>等待接手</span><b>${pending}</b></div><div class="simple-work-stat"><span>處理中</span><b>${working}</b></div><div class="simple-work-stat"><span>已完成</span><b>${humanDone}</b></div></div>
        <div class="simple-work-note"><span>人工處理共 <b>${human}</b> 件</span><button class="btn ghost" type="button" data-go="human">查看訊息中心</button></div>
      </section>
      <section class="card simple-work-panel ai">
        <div class="simple-work-head"><div class="simple-work-title"><i>AI</i><div><h3>AI 協助處理</h3><div class="muted">由 AI 問答、判斷與流程協助完成</div></div></div><div class="simple-percent">${aiPercent}%</div></div>
        <div class="simple-progress"><i style="width:${aiPercent}%"></i></div>
        <div class="simple-work-stats"><div class="simple-work-stat"><span>AI 問答中</span><b>${aiAsking}</b></div><div class="simple-work-stat"><span>AI 已完成</span><b>${aiDone}</b></div><div class="simple-work-stat"><span>轉人工件數</span><b>${human}</b></div></div>
        <div class="simple-work-note"><span>AI 協助處理共 <b>${ai}</b> 件</span><button class="btn ghost" type="button" data-go="ai">查看 AI 問答</button></div>
      </section>
    </div>
    <section class="card personal-intake-performance">
      <div class="personal-performance-head"><div><h3>我的收件與成功媒合成效</h3><div class="muted">${label}・${esc(name)}・${esc(region)}</div></div><div><span class="muted">收件轉媒合率</span><div class="personal-performance-rate">—</div></div></div>
      <div class="personal-performance-grid">
        <div class="personal-performance-item"><span>房東收件</span><b>${landlord}</b><small>本月負責的房東進線</small></div>
        <div class="personal-performance-item"><span>房客收件</span><b>${tenant}</b><small>本月負責的房客進線</small></div>
        <div class="personal-performance-item"><span>收件合計</span><b>${landlord + tenant}</b><small>房東與房客進線總數</small></div>
        <div class="personal-performance-item success"><span>成功媒合合約</span><b>—</b><small>合約媒合尚未接上</small></div>
      </div>
      <div class="personal-performance-progress"><i style="width:0%"></i></div>
    </section>`;
}

function openMessages(status) {
  if (status) {
    state.status = status;
    document.querySelectorAll("#statusSwitch button").forEach((item) => item.classList.toggle("active", item.dataset.status === status));
    if (state.detail?.thread && threadStatus(state.detail.thread) !== state.status) {
      state.selectedId = "";
      state.detail = null;
      renderChat();
    }
    listSignature = "";
  }
  $("nav").querySelector('[data-page="messages"]').click();
  renderList();
}

let refreshing = false;
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const data = await api(`/api/bootstrap?scope=${encodeURIComponent(state.scope)}`);
    state.threads = data.threads || [];
    state.counts = data.counts || {};
    state.unread = data.unread || {};
    state.flags = data.flags || {};
    state.webhookUrl = data.webhookUrl || "";
    state.notificationUnread = Number(data.notificationUnread) || 0;
    state.roster = data.roster || state.roster;
    state.routing = data.routing || data.user?.routing || state.routing;
    if (Array.isArray(data.blockedWords)) state.blockedWords = data.blockedWords;
    if (Array.isArray(data.blockedAllowlist)) state.blockedAllowlist = data.blockedAllowlist;
    if (!state.viewReady) {
      state.region = state.routing.defaultView || "all";
      state.viewReady = true;
    }
    fillRegionSwitch();
    if (data.user) applyUser(data.user);
    renderScopeHint();
    renderCounts();
    renderNotificationBadge();
    renderList();
    if (!$("dashboardPage").hidden) renderDashboard();
    const selected = state.threads.find((thread) => thread.id === state.selectedId);
    if (state.selectedId && selected && state.detail?.thread?.updatedAt !== selected.updatedAt) await openThread(state.selectedId, false);
    if (state.selectedId && !selected && state.detail?.thread?.scope === state.scope) {
      state.selectedId = "";
      state.detail = null;
      renderChat();
    }
  } finally {
    refreshing = false;
  }
}

async function openThread(id, resetDraft) {
  state.selectedId = id;
  if ((state.user?.role === "admin" || state.user?.role === "supervisor") && !state.assignees.length) {
    try {
      const listed = await api("/api/assignees");
      state.assignees = listed.users || [];
    } catch {
      state.assignees = [];
    }
  }
  state.detail = await api(`/api/threads/${encodeURIComponent(id)}`);
  await api(`/api/threads/${encodeURIComponent(id)}/read`, { method: "POST", body: "{}" });
  const listed = state.threads.find((thread) => thread.id === id);
  if (listed) listed.unread = 0;
  if (resetDraft) {
    $("draft").value = "";
    clearAttachment();
  }
  renderList();
  if (window.innerWidth <= 780) $("split").classList.add("chat-open");
  renderChat();
  const box = $("messages");
  if (resetDraft) {
    box.scrollTop = box.scrollHeight;
    requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
  }
}

async function act(path, body) {
  const data = await api(path, { method: "POST", body: JSON.stringify(body || {}) });
  await refresh();
  if (state.selectedId) await openThread(state.selectedId, false);
  return data;
}

async function checkVersionMatch() {
  try {
    const health = await api("/api/health");
    const backend = String(health.version || "");
    if (backend && backend !== FRONTEND_VERSION && state.user?.role === "admin") {
      toast(`前後端版本不一致：前端 ${FRONTEND_VERSION}，後端 ${backend}`);
    }
  } catch {
    // Health is advisory; a failed check should not block the desk.
  }
}

function settingsHtml() {
  const flag = (ok, text) => `<p class="flag-line"><span class="badge ${ok ? "b-green" : "b-orange"}">${ok ? "已完成" : "尚未設定"}</span> ${esc(text)}</p>`;
  return `
    ${flag(state.flags.line, "LINE Channel secret 與 access token")}
    ${flag(state.flags.grok, "AI webhook、授權與 callback secret")}
    <label class="field">官方帳號 Webhook URL
      <input class="input" readonly value="${esc(state.webhookUrl)}">
    </label>
    <p>請在 LINE Developers 貼上這個網址並打開 Use webhook。到官方帳號後台關閉自動回應，公司同仁改由這個平台回覆。</p>
    <p>AI 例行任務請保存同一組 GROK_CALLBACK_SECRET，收到 webhook 後把回覆 POST 到平台的 /api/grok/reply。不要自己呼叫 LINE。</p>
    <button class="btn ghost" id="logout" type="button">登出</button>`;
}

function closeMobileNav() {
  $("sidebar").classList.remove("open");
  document.body.classList.remove("nav-open");
}

function openDialog(id) {
  $(id).classList.add("show");
}
function closeDialog(id) {
  $(id).classList.remove("show");
}

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("loginError").hidden = false;
  $("loginError").textContent = "登入中…";
  try {
    const data = await api("/api/login", { method: "POST", body: JSON.stringify({ username: $("username").value, password: $("password").value }) });
    state.token = data.token;
    localStorage.setItem("csToken", state.token);
    $("password").value = "";
    applyUser(data.user);
    showApp();
    state.viewReady = false;
    await refresh();
    renderChat();
    checkVersionMatch();
  } catch (error) {
    $("loginError").textContent = error.message;
  }
});

$("showLoginTab").addEventListener("click", () => showAuthTab("login"));
$("showLoginTab2").addEventListener("click", () => showAuthTab("login"));
$("showRegisterTab").addEventListener("click", () => showAuthTab("register"));
$("showRegisterTab2").addEventListener("click", () => showAuthTab("register"));

$("registerForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const msg = $("registerMsg");
  msg.classList.remove("ok");
  if ($("regPassword").value !== $("regConfirm").value) {
    msg.textContent = "兩次輸入的密碼不一致";
    return;
  }
  msg.textContent = "送出中…";
  try {
    const data = await api("/api/register", {
      method: "POST",
      body: JSON.stringify({
        username: $("regUsername").value.trim(),
        displayName: $("regName").value.trim(),
        password: $("regPassword").value,
        confirm: $("regConfirm").value
      })
    });
    $("regPassword").value = "";
    $("regConfirm").value = "";
    msg.classList.add("ok");
    msg.textContent = data.message || "註冊完成，請等待管理員核准後再登入。";
  } catch (error) {
    msg.textContent = error.message;
  }
});

$("reloadUsers").addEventListener("click", () => {
  loadUsers();
  loadBlockedWordsAdmin();
  loadAllowlistAdmin();
  loadToneSettings();
});
$("addBlockedWord")?.addEventListener("click", () => addBlockedWordsFromInput());
$("blockedWordInput")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    addBlockedWordsFromInput();
  }
});
$("blockedWordChips")?.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-blocked-id]");
  if (!button) return;
  try {
    const data = await api(`/api/admin/blocked-words/${encodeURIComponent(button.dataset.blockedId)}`, { method: "DELETE" });
    renderBlockedWordChips(data.items || []);
    toast("已刪除敏感詞");
  } catch (error) {
    toast(error.message);
  }
});
$("addAllowlist")?.addEventListener("click", () => addAllowlistFromInput());
$("allowlistInput")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    addAllowlistFromInput();
  }
});
$("allowlistChips")?.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-allow-id]");
  if (!button) return;
  try {
    const data = await api(`/api/admin/blocked-allowlist/${encodeURIComponent(button.dataset.allowId)}`, { method: "DELETE" });
    renderAllowlistChips(data.items || []);
    state.blockedAllowlist = [...(data.defaults || []), ...(data.phrases || [])];
    toast("已刪除放行詞");
  } catch (error) {
    toast(error.message);
  }
});
$("saveToneSettings")?.addEventListener("click", () => saveToneSettings());
$("usersTable").addEventListener("change", async (event) => {
  const collectionToggle = event.target.closest("input[data-collection-user]");
  if (collectionToggle) {
    try {
      await api(`/api/users/${encodeURIComponent(collectionToggle.dataset.collectionUser)}/collection`, {
        method: "POST",
        body: JSON.stringify({ enabled: collectionToggle.checked })
      });
      toast(collectionToggle.checked ? "已開放催收資料" : "已關閉催收資料");
    } catch (error) {
      collectionToggle.checked = !collectionToggle.checked;
      toast(error.message);
    }
    return;
  }
  const roster = event.target.closest("select[data-roster-user]");
  if (roster) {
    try {
      await api(`/api/users/${encodeURIComponent(roster.dataset.rosterUser)}/roster`, {
        method: "POST",
        body: JSON.stringify({ specialist: roster.value })
      });
      toast(roster.value ? `已指定 ${roster.value}` : "已取消專員對應");
      await loadUsers();
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  const roleSelect = event.target.closest("select[data-role-user]");
  if (!roleSelect) return;
  const username = roleSelect.dataset.roleUser;
  const role = roleSelect.value || "staff";
  const supervisorCounties = role === "supervisor" ? selectedCountiesForUser(username) : [];
  try {
    await api(`/api/users/${encodeURIComponent(username)}/role`, {
      method: "POST",
      body: JSON.stringify({ role, supervisorCounties })
    });
    toast(`已更新為${roleLabel(role)}`);
    await loadUsers();
  } catch (error) {
    toast(error.message);
  }
});

async function saveUserName(username) {
  const input = $("usersTable").querySelector(`input[data-name-user="${CSS.escape(username)}"]`);
  const name = input?.value.trim() || "";
  if (!name) {
    toast("姓名不能空白");
    return;
  }
  await api(`/api/users/${encodeURIComponent(username)}/name`, {
    method: "POST",
    body: JSON.stringify({ name })
  });
  toast("已更新姓名");
  await loadUsers();
}

$("usersTable").addEventListener("keydown", async (event) => {
  const input = event.target.closest("input[data-name-user]");
  if (!input || event.key !== "Enter") return;
  event.preventDefault();
  try {
    await saveUserName(input.dataset.nameUser);
  } catch (error) {
    toast(error.message);
  }
});

$("usersTable").addEventListener("click", async (event) => {
  const openCounties = event.target.closest("button[data-open-counties]");
  if (openCounties) {
    event.preventDefault();
    if (countyPickerIsOpen() && countyPickerState.username === openCounties.dataset.openCounties) {
      closeCountyPicker();
      return;
    }
    openCountyPicker(openCounties.dataset.openCounties, openCounties);
    return;
  }
  const saveName = event.target.closest("button[data-save-name]");
  if (saveName) {
    try {
      await saveUserName(saveName.dataset.saveName);
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const { user, action } = button.dataset;
  if (action === "delete" && !confirm(`確定要刪除帳號「${user}」嗎？`)) return;
  try {
    await api(`/api/users/${encodeURIComponent(user)}/${action}`, { method: "POST", body: "{}" });
    toast({ approve: "已核准", disable: "已停用", delete: "已刪除" }[action]);
    await loadUsers();
  } catch (error) {
    toast(error.message);
  }
});

$("countyPicker")?.addEventListener("click", async (event) => {
  if (event.target.closest("[data-county-picker-dismiss]")) {
    closeCountyPicker();
    return;
  }
  if (event.target.id === "countyPickerSelectAll") {
    countyPickerState.selected = new Set(allPickerCounties());
    renderCountyPicker();
    placeCountyPicker();
    return;
  }
  if (event.target.id === "countyPickerClear") {
    countyPickerState.selected = new Set();
    renderCountyPicker();
    placeCountyPicker();
    return;
  }
  if (event.target.id === "countyPickerSave") {
    await saveCountyPicker();
    return;
  }
  const groupToggle = event.target.closest("[data-county-group]");
  if (groupToggle) {
    const group = groupedCounties().find((item) => item.key === groupToggle.dataset.countyGroup);
    if (!group) return;
    const allOn = group.counties.every((county) => countyPickerState.selected.has(county));
    for (const county of group.counties) {
      if (allOn) countyPickerState.selected.delete(county);
      else countyPickerState.selected.add(county);
    }
    renderCountyPicker();
    placeCountyPicker();
    return;
  }
  const chip = event.target.closest("[data-county-pick]");
  if (!chip) return;
  const county = chip.dataset.countyPick;
  if (countyPickerState.selected.has(county)) countyPickerState.selected.delete(county);
  else countyPickerState.selected.add(county);
  renderCountyPicker();
  placeCountyPicker();
});

document.addEventListener("pointerdown", (event) => {
  if (!countyPickerIsOpen()) return;
  if (event.target.closest("#countyPickerPanel") || event.target.closest("[data-open-counties]")) return;
  closeCountyPicker();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && countyPickerIsOpen()) {
    event.preventDefault();
    closeCountyPicker();
  }
});

window.addEventListener("resize", () => {
  if (countyPickerIsOpen()) placeCountyPicker();
});

function money(value) {
  return `${Number(value || 0).toLocaleString("zh-TW")} 元`;
}

function collectionPay(row) {
  if (row.status === "已繳款" || Number(row.arrears) <= 0) return { label: "已繳款", badge: "b-green", key: "paid" };
  if (Number(row.paid) > 0) return { label: "部分繳款", badge: "b-orange", key: "partial" };
  return { label: "未繳款", badge: "b-red", key: "unpaid" };
}

function collectionStage(row) {
  const text = `${row.status || ""}${row.note || ""}`;
  if (/法務|主管/.test(text)) return { label: "主管／法務", badge: "b-red", key: "manager" };
  if (Number(row.days) >= 15) return { label: "存證信函", badge: "b-red", key: "notice" };
  if (Number(row.days) >= 8) return { label: "家訪貼單", badge: "b-orange", key: "visit" };
  if (Number(row.days) >= 4) return { label: "AI 電話", badge: "b-orange", key: "ai" };
  return { label: "LINE 催繳", badge: "b-gray", key: "line" };
}

function dueMonth(row) {
  return String(row.dueDate || "").replace(/\//g, "-").slice(0, 7);
}

function uniqueSorted(lines, key) {
  return [...new Set(lines.map((row) => row[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-Hant"));
}

function renderCollectionFilters() {
  const host = $("collectionFilters");
  if (host.dataset.ready || !state.arrears) return;
  const lines = state.arrears.lines;
  const regionOrder = ["北區", "桃園區", "中區", "台南區", "高雄區", "未歸類", "業務支援管理部"];
  const regions = uniqueSorted(lines, "region").sort((a, b) => regionOrder.indexOf(a) - regionOrder.indexOf(b));
  const statuses = ["已繳款", "未處理完成", "未繳款", "預計送法務部"].filter((item) => lines.some((row) => row.status === item));
  const groups = [
    ["region", "管理區域", regions],
    ["status", "催收狀態", statuses],
    ["office", "營業處", uniqueSorted(lines, "office")],
    ["city", "物件縣市", uniqueSorted(lines, "city")],
    ["staff", "代管人員", uniqueSorted(lines, "staff")]
  ];
  host.innerHTML = groups.map(([key, label, values]) => `<section class="card collection-filter">
      <header><h3>${label}</h3><button type="button" class="is-all" data-clear="${key}">全部</button></header>
      <div class="collection-filter-chips">${values.map((value) => `<button type="button" data-facet="${key}" data-value="${esc(value)}">${esc(value)}</button>`).join("")}</div>
    </section>`).join("");
  host.dataset.ready = "1";
}

function syncCollectionFacets() {
  document.querySelectorAll("#collectionFilters [data-clear]").forEach((button) => {
    button.classList.toggle("is-all", state.collectionFacets[button.dataset.clear].size === 0);
  });
  document.querySelectorAll("#collectionFilters [data-facet]").forEach((button) => {
    button.classList.toggle("is-on", state.collectionFacets[button.dataset.facet].has(button.dataset.value));
  });
}

function matchesCollectionFacets(row) {
  const facets = state.collectionFacets;
  return ["region", "status", "office", "city", "staff"].every((key) => !facets[key].size || facets[key].has(row[key] || ""));
}

function arrearsIsStale(asOf) {
  const text = String(asOf || "").replace(/\//g, "-").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const asOfMs = Date.parse(`${text}T00:00:00Z`);
  if (!Number.isFinite(asOfMs)) return false;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return todayUtc - asOfMs > 24 * 60 * 60 * 1000;
}

function syncCollectionAdminActions() {
  if ($("collectionAdminActions")) $("collectionAdminActions").hidden = !isAdmin();
}

function renderCollectionEmpty(message, extraHtml = "") {
  const box = $("collectionBody");
  $("collectionMetrics").innerHTML = "";
  $("collectionFilters").innerHTML = "";
  delete $("collectionFilters").dataset.ready;
  $("collectionSummary").textContent = "";
  $("collectionPager").innerHTML = "";
  $("collectionCount").textContent = "0 件未完成";
  box.innerHTML = `<tr><td colspan="12"><div class="accounts-empty">${esc(message)}${extraHtml}</div></td></tr>`;
}

async function loadArrears() {
  state.arrearsError = "";
  try {
    const data = await api("/api/arrears");
    state.arrears = {
      asOf: data.asOf || "",
      importedAt: data.importedAt || null,
      importedBy: data.importedBy || "",
      source: data.source || "",
      snapshotRowCount: Number(data.snapshotRowCount ?? data.rowCount ?? (data.lines || []).length) || 0,
      lines: Array.isArray(data.lines) ? data.lines : []
    };
    if ($("collectionFilters")) delete $("collectionFilters").dataset.ready;
    return state.arrears;
  } catch (error) {
    state.arrears = null;
    state.arrearsError = error.status === 403 ? "你沒有查看催收資料的權限" : (error.message || "無法載入催收資料");
    throw error;
  }
}

function renderCollection() {
  const box = $("collectionBody");
  syncCollectionAdminActions();
  if ($("collectionStale")) $("collectionStale").hidden = true;
  if (state.arrearsError) {
    renderCollectionEmpty(state.arrearsError);
    $("collectionSub").textContent = state.arrearsError;
    return;
  }
  if (!state.arrears) {
    renderCollectionEmpty("載入催收資料中…");
    return;
  }
  const importedLabel = state.arrears.importedAt ? `・匯入時間 ${formatDeskDateTime(state.arrears.importedAt)}` : "";
  $("collectionSub").textContent = `星鴻呆帳截至 ${state.arrears.asOf || "—"}。案件、欠款與備註來自催收看板。${importedLabel}`;
  if ($("collectionStale") && arrearsIsStale(state.arrears.asOf)) $("collectionStale").hidden = false;
  if (!state.arrears.lines.length && !state.arrears.asOf && !state.arrears.snapshotRowCount) {
    const importBtn = isAdmin() ? `<div class="collection-empty-actions"><button class="btn primary" type="button" data-open-arrears-import>匯入催收資料</button></div>` : "";
    renderCollectionEmpty("尚未匯入催收資料", importBtn);
    return;
  }
  renderCollectionFilters();
  const monthRows = state.collectionMonth === "all"
    ? state.arrears.lines
    : state.arrears.lines.filter((row) => dueMonth(row) === state.collectionMonth);
  const scoped = monthRows.filter((row) => ["region", "office", "city", "staff"].every((key) => !state.collectionFacets[key].size || state.collectionFacets[key].has(row[key] || "")));
  const open = scoped.filter((row) => collectionPay(row).key !== "paid");
  const unpaid = open.filter((row) => collectionPay(row).key === "unpaid");
  const manager = open.filter((row) => collectionStage(row).key === "manager");
  const debt = open.reduce((sum, row) => sum + Number(row.arrears || 0), 0);
  const cards = [
    ["all", "未完成催收", String(open.length), "尚有欠款案件", "◷"],
    ["unpaid", "完全未繳", String(unpaid.length), "尚無實收金額", "!"],
    ["manager", "主管處理", String(manager.length), "已轉法務或主管", "↑"],
    ["total", "欠款總額", debt.toLocaleString("zh-TW"), "元", "$"]
  ];
  $("collectionMetrics").innerHTML = cards.map(([key, label, value, small, icon]) => {
    const current = key !== "total" && state.collectionFilter === key ? " is-current" : "";
    if (key === "total") return `<div class="card simple-summary-card"><span>${label}</span><b>${value}</b><small>${small}</small><i class="simple-summary-icon">${icon}</i></div>`;
    return `<button type="button" class="card simple-summary-card is-link${current}" data-filter="${key}"><span>${label}</span><b>${value}</b><small>${small}</small><i class="simple-summary-icon">${icon}</i></button>`;
  }).join("");
  const query = state.collectionQuery.trim();
  const statusChosen = state.collectionFacets.status.size > 0;
  let visible = monthRows.filter(matchesCollectionFacets);
  if (!statusChosen) visible = visible.filter((row) => collectionPay(row).key !== "paid");
  if (state.collectionFilter === "unpaid") visible = visible.filter((row) => collectionPay(row).key === "unpaid");
  if (state.collectionFilter === "manager") visible = visible.filter((row) => collectionStage(row).key === "manager");
  if (query) visible = visible.filter((row) => `${row.caseId}${row.address}${row.city}${row.tenant}${row.staff}${row.office}${row.note}`.includes(query));
  visible = [...visible].sort((a, b) => Number(b.days) - Number(a.days) || Number(b.arrears) - Number(a.arrears));
  const pages = Math.max(1, Math.ceil(visible.length / 12));
  state.collectionPageNo = Math.min(Math.max(1, state.collectionPageNo), pages);
  const slice = visible.slice((state.collectionPageNo - 1) * 12, state.collectionPageNo * 12);
  $("collectionSummary").textContent = `共 ${visible.length} 筆・星鴻呆帳截至 ${state.arrears.asOf || "—"}${state.arrears.importedAt ? `・匯入 ${formatDeskDateTime(state.arrears.importedAt)}` : ""}`;
  $("collectionCount").textContent = `${open.length} 件未完成`;
  box.innerHTML = slice.length ? slice.map((row) => {
    const pay = collectionPay(row);
    const stage = collectionStage(row);
    const note = String(row.note || "").replace(/\s+/g, " ").trim();
    return `<tr data-case="${esc(row.caseId)}">
      <td><span class="badge ${pay.badge}">${pay.label}</span></td>
      <td><div class="collection-main">${esc(row.caseId)}</div></td>
      <td><div class="collection-note" title="${esc(row.address)}">${esc(row.address || "—")}</div></td>
      <td>${esc(row.tenant || "—")}</td>
      <td><b>${Number(row.days) || 0} 天</b></td>
      <td><span class="badge ${stage.badge}">${stage.label}</span></td>
      <td>${money(row.receivable || row.rent)}</td>
      <td>${esc(row.paidDate || "—")}</td>
      <td>${money(row.paid)}</td>
      <td><b>${money(row.arrears)}</b></td>
      <td>${esc(row.staff || "—")}<div class="collection-sub">${esc(row.office || "")}</div></td>
      <td><div class="collection-note" title="${esc(note)}">${esc(note || "—")}</div></td>
    </tr>`;
  }).join("") : `<tr><td colspan="12"><div class="accounts-empty">這個條件目前沒有催收案件</div></td></tr>`;
  $("collectionPager").innerHTML = `<span class="muted">第 ${state.collectionPageNo} / ${pages} 頁</span>
    <button class="btn ghost" type="button" data-step="-1" ${state.collectionPageNo <= 1 ? "disabled" : ""}>上一頁</button>
    <button class="btn ghost" type="button" data-step="1" ${state.collectionPageNo >= pages ? "disabled" : ""}>下一頁</button>`;
  const select = $("collectionMonth");
  if (select.options.length <= 1) {
    const months = [...new Set(state.arrears.lines.map(dueMonth).filter(Boolean))].sort().reverse();
    select.innerHTML = `<option value="all">全部期間</option>${months.map((month) => `<option value="${month}">${month.replace("-", " 年 ")} 月</option>`).join("")}`;
    select.value = state.collectionMonth;
  }
}

function collectionPhoneHtml(row) {
  if (!row?.phone) return "—";
  if (row.phoneMasked) {
    return `<span>${esc(row.phone)}</span> <button class="btn ghost btn-sm" type="button" data-reveal-phone="${esc(row.caseId)}">顯示電話</button>`;
  }
  return `<a href="tel:${esc(row.phone)}">${esc(row.phone)}</a>`;
}

function openCollectionCase(id) {
  const row = state.arrears?.lines.find((item) => item.caseId === id);
  if (!row) return;
  const pay = collectionPay(row);
  const stage = collectionStage(row);
  $("caseTitle").textContent = `催收案件｜${row.caseId}`;
  $("caseBody").innerHTML = `<dl class="collection-kv">
      <dt>繳款狀態</dt><dd><span class="badge ${pay.badge}">${pay.label}</span></dd>
      <dt>催收階段</dt><dd><span class="badge ${stage.badge}">${stage.label}</span></dd>
      <dt>承租人</dt><dd>${esc(row.tenant || "—")}</dd>
      <dt>電話</dt><dd>${collectionPhoneHtml(row)}</dd>
      <dt>地址</dt><dd>${esc(row.address || "—")}</dd>
      <dt>合約期間</dt><dd>${esc(row.leaseStart || "—")} – ${esc(row.leaseEnd || "—")}</dd>
      <dt>應收／實收</dt><dd>${money(row.receivable || row.rent)}／${money(row.paid)}</dd>
      <dt>欠款金額</dt><dd>${money(row.arrears)}</dd>
      <dt>欠租天數</dt><dd>${Number(row.days) || 0} 天・應收日 ${esc(row.dueDate || "—")}</dd>
      <dt>代管人員</dt><dd>${esc(row.staff || "—")}・${esc(row.office || row.region || "")}</dd>
    </dl><div class="collection-note-block">${esc(String(row.note || "沒有備註"))}</div>`;
  openDialog("caseModal");
}

const KB_SITE = "https://dahwork123-hash.github.io/xinghong-kb/";

// 知識庫與流程管理直接嵌入知識庫網站本身，所以永遠和知識庫網站一致，不再另外維護一份副本。
function openKnowledgePage() {
  const frame = $("knowledgeFrame");
  if (!frame.getAttribute("src")) frame.src = KB_SITE;
}

$("nav").addEventListener("click", (event) => {
  const item = event.target.closest(".nav-item");
  if (!item) return;
  const page = item.dataset.page;
  document.querySelectorAll(".nav-item").forEach((link) => {
    if (link === item) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  const messages = page === "messages";
  const dashboard = page === "dashboard";
  const collection = page === "collection";
  const knowledge = page === "knowledge";
  const accounts = page === "accounts" && state.user?.role === "admin";
  const complaints = page === "complaints";
  const repairs = page === "repairs";
  const notifications = page === "notifications";
  const renewals = page === "renewals";
  $("messagesPage").hidden = !messages;
  $("dashboardPage").hidden = !dashboard;
  $("collectionPage").hidden = !collection;
  $("knowledgePage").hidden = !knowledge;
  $("accountsPage").hidden = !accounts;
  $("complaintsPage").hidden = !complaints;
  $("repairsPage").hidden = !repairs;
  $("notificationsPage").hidden = !notifications;
  $("renewalsPage").hidden = !renewals;
  $("otherPage").hidden = messages || accounts || complaints || repairs || notifications || dashboard || collection || knowledge || renewals;
  if (dashboard) renderDashboard();
  if (collection) loadArrears().then(renderCollection).catch(() => { renderCollection(); });
  if (knowledge) openKnowledgePage();
  if (accounts) {
    loadUsers();
    loadBlockedWordsAdmin();
    loadAllowlistAdmin();
    loadToneSettings();
  }
  if (complaints) loadComplaints();
  if (repairs) loadRepairs();
  if (notifications) loadNotifications();
  if (renewals) loadRenewals();
  if (!messages && !accounts && !complaints && !repairs && !notifications && !dashboard && !collection && !knowledge && !renewals) {
    $("otherTitle").textContent = navLabel(item);
    $("otherSub").textContent = item.dataset.desc || "正式收發都在訊息中心。";
  }
  syncMessagesLayout();
  closeMobileNav();
});

$("scopeSwitch").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-scope]");
  if (!button || button.dataset.scope === state.scope) return;
  state.scope = button.dataset.scope;
  document.querySelectorAll("#scopeSwitch button").forEach((item) => item.classList.toggle("active", item === button));
  setScopeLabel(state.scope);
  if (complaintsVisible()) loadComplaints();
  if (repairsVisible()) loadRepairs();
  state.selectedId = "";
  state.detail = null;
  clearAttachment();
  listSignature = "";
  renderChat();
  try {
    await refresh();
  } catch (error) {
    toast(error.message);
  }
});

$("statusSwitch").addEventListener("click", (event) => {
  const button = event.target.closest("[data-status]");
  if (!button) return;
  state.status = button.dataset.status;
  document.querySelectorAll("#statusSwitch button").forEach((item) => item.classList.toggle("active", item === button));
  if (state.detail?.thread && threadStatus(state.detail.thread) !== state.status) {
    state.selectedId = "";
    state.detail = null;
    renderChat();
  }
  listSignature = "";
  renderList();
});

document.querySelectorAll(".js-search").forEach((input) => {
  input.addEventListener("input", () => {
    state.query = input.value;
    document.querySelectorAll(".js-search").forEach((node) => { if (node !== input) node.value = input.value; });
    listSignature = "";
    renderList();
  });
});
$("region").addEventListener("change", (event) => { state.region = event.target.value; listSignature = ""; renderList(); });
$("sort").addEventListener("change", (event) => { state.sort = event.target.value; listSignature = ""; renderList(); });

function chooseThread(id) {
  openThread(id, true).catch((error) => toast(error.message));
}
$("list").addEventListener("click", (event) => {
  const item = event.target.closest(".message-item");
  if (item) chooseThread(item.dataset.id);
});
$("list").addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const item = event.target.closest(".message-item");
  if (!item) return;
  event.preventDefault();
  chooseThread(item.dataset.id);
});
$("back").addEventListener("click", () => $("split").classList.remove("chat-open"));
$("backToMessages").addEventListener("click", () => {
  $("nav").querySelector('[data-page="messages"]').click();
});

const IMAGE_MAX_BYTES = 10_000_000;
const PREVIEW_MAX_BYTES = 1_000_000;
const VIDEO_MAX_BYTES = 50_000_000;
const FILE_MAX_BYTES = 20_000_000;
const CHUNK_BYTES = 1_000_000;

function attachmentKind(file) {
  const type = String(file.type || "").toLowerCase();
  const name = String(file.name || "").toLowerCase();
  if (type.startsWith("image/") || /\.(jpe?g|png|gif|webp|bmp|heic|heif)$/.test(name)) return "image";
  if (type.startsWith("video/") || /\.(mp4|mov|webm|m4v)$/.test(name)) return "video";
  return "file";
}

function renderAttachPreview() {
  const box = $("attachPreview");
  const item = state.attachment;
  if (!item) {
    box.hidden = true;
    box.innerHTML = "";
    return;
  }
  box.hidden = false;
  const media = item.kind === "image"
    ? `<img src="${esc(item.previewUrl)}" alt="">`
    : item.kind === "video"
      ? `<video src="${esc(item.previewUrl)}" muted playsinline></video>`
      : `<div class="logo">檔</div>`;
  box.innerHTML = `${media}<div class="composer-attach-meta"><b>${esc(item.filename)}</b><span>${esc(item.kind === "image" ? "圖片" : item.kind === "video" ? "影片" : "檔案")} · ${esc(formatBytes(item.size))}</span></div><button class="btn ghost btn-sm" id="clearAttach" type="button">移除</button>`;
  const messages = $("messages");
  if (messages) {
    const stick = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 140;
    requestAnimationFrame(() => {
      if (stick) messages.scrollTop = messages.scrollHeight;
    });
  }
}

function clearAttachment() {
  if (state.attachment?.previewUrl) URL.revokeObjectURL(state.attachment.previewUrl);
  state.attachment = null;
  if ($("attachFile")) $("attachFile").value = "";
  renderAttachPreview();
}

function canvasBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("圖片轉換失敗")), type, quality);
  });
}

async function blobToJpeg(source, maxBytes) {
  const bitmap = await createImageBitmap(source);
  let width = bitmap.width;
  let height = bitmap.height;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  let quality = 0.86;
  for (let i = 0; i < 8; i += 1) {
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await canvasBlob(canvas, "image/jpeg", quality);
    if (blob.size <= maxBytes) {
      bitmap.close();
      return blob;
    }
    if (quality > 0.55) quality -= 0.12;
    else {
      width *= 0.82;
      height *= 0.82;
    }
  }
  bitmap.close();
  throw new Error("圖片轉換後仍超過大小限制，請改傳較小的圖。");
}

async function makePreviewJpeg(source) {
  return blobToJpeg(source, PREVIEW_MAX_BYTES);
}

async function videoPreviewJpeg(file) {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = () => reject(new Error("無法讀取這部影片，請改傳 MP4。"));
    });
    if (video.duration && Number.isFinite(video.duration)) {
      video.currentTime = Math.min(0.2, Math.max(video.duration / 4, 0));
      await new Promise((resolve) => { video.onseeked = resolve; setTimeout(resolve, 400); });
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 360;
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await canvasBlob(canvas, "image/jpeg", 0.82);
    if (blob.size <= PREVIEW_MAX_BYTES) return blob;
    return blobToJpeg(blob, PREVIEW_MAX_BYTES);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function prepareAttachment(file) {
  if (!file) return;
  const kind = attachmentKind(file);
  if (kind === "image") {
    if (file.size > IMAGE_MAX_BYTES && !file.type.startsWith("image/")) {
      throw new Error("圖片超過 10 MB，請改傳較小的 JPEG 或 PNG。");
    }
    let payload = file;
    const rawType = String(file.type || "").toLowerCase();
    let contentType = rawType === "image/png" ? "image/png" : (rawType === "image/jpeg" || rawType === "image/jpg") ? "image/jpeg" : "";
    if (!contentType || file.size > IMAGE_MAX_BYTES) {
      payload = await blobToJpeg(file, IMAGE_MAX_BYTES);
      contentType = "image/jpeg";
    }
    if (payload.size > IMAGE_MAX_BYTES) throw new Error("圖片超過 10 MB，請改傳較小的 JPEG 或 PNG。");
    const preview = payload.size <= PREVIEW_MAX_BYTES && (contentType === "image/jpeg" || contentType === "image/png")
      ? payload
      : await makePreviewJpeg(payload);
    const filename = contentType === "image/png" ? (file.name.replace(/\.[^.]+$/, "") + ".png") : (file.name.replace(/\.[^.]+$/, "") + ".jpg");
    clearAttachment();
    state.attachment = {
      kind,
      file: payload,
      preview,
      filename: filename || "image.jpg",
      contentType,
      size: payload.size,
      previewUrl: URL.createObjectURL(payload)
    };
    renderAttachPreview();
    return;
  }
  if (kind === "video") {
    const mp4 = file.type === "video/mp4" || file.name.toLowerCase().endsWith(".mp4");
    if (!mp4) throw new Error("影片請使用 MP4 格式。");
    if (file.size > VIDEO_MAX_BYTES) throw new Error("影片超過 50 MB，請改傳較短或較小的 MP4。");
    const preview = await videoPreviewJpeg(file);
    clearAttachment();
    state.attachment = {
      kind,
      file,
      preview,
      filename: file.name || "video.mp4",
      contentType: "video/mp4",
      size: file.size,
      previewUrl: URL.createObjectURL(file)
    };
    renderAttachPreview();
    return;
  }
  if (file.size > FILE_MAX_BYTES) throw new Error("檔案超過 20 MB，請改傳較小的檔案。");
  clearAttachment();
  state.attachment = {
    kind: "file",
    file,
    preview: null,
    filename: file.name || "file",
    contentType: file.type || "application/octet-stream",
    size: file.size,
    previewUrl: ""
  };
  renderAttachPreview();
}

async function apiUpload(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  const response = await fetch(apiUrl(path), { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    state.token = "";
    localStorage.removeItem("csToken");
    showLogin("登入已逾期，請重新進入");
    throw new Error("請重新登入");
  }
  if (!response.ok) throw new Error(data.error || "連線失敗");
  return data;
}

async function uploadBlob(threadId, blob, { filename, contentType, kind }) {
  const started = await api(`/api/threads/${encodeURIComponent(threadId)}/uploads`, {
    method: "POST",
    body: JSON.stringify({ filename, contentType, kind, byteLength: blob.size })
  });
  for (let seq = 0; seq < started.chunkCount; seq += 1) {
    const chunk = blob.slice(seq * CHUNK_BYTES, Math.min(blob.size, (seq + 1) * CHUNK_BYTES));
    await apiUpload(`/api/uploads/${encodeURIComponent(started.id)}/chunks/${seq}`, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: chunk
    });
  }
  return started;
}

async function uploadAttachment(threadId, item) {
  let previewId = "";
  if (item.preview) {
    const preview = await uploadBlob(threadId, item.preview, {
      filename: "preview.jpg",
      contentType: item.preview.type === "image/png" ? "image/png" : "image/jpeg",
      kind: "preview"
    });
    await api(`/api/uploads/${encodeURIComponent(preview.id)}/complete`, { method: "POST", body: "{}" });
    previewId = preview.id;
  }
  const original = await uploadBlob(threadId, item.file, {
    filename: item.filename,
    contentType: item.contentType,
    kind: item.kind
  });
  return api(`/api/uploads/${encodeURIComponent(original.id)}/complete`, {
    method: "POST",
    body: JSON.stringify({ previewId })
  });
}

function currentBlockedMatches(text) {
  return window.BlockedWords?.findBlockedWords(text, state.blockedWords, state.blockedAllowlist) || [];
}

function syncComposerExpand() {
  const composer = $("composer");
  if (!composer) return;
  const expanded = !$("blockedHint")?.hidden || !$("blockedPreview")?.hidden || !$("toneChecking")?.hidden || !$("toneWarn")?.hidden;
  composer.classList.toggle("is-expanded", expanded);
}

function hideToneUi() {
  const checking = $("toneChecking");
  const warn = $("toneWarn");
  if (checking) checking.hidden = true;
  if (warn) warn.hidden = true;
  syncComposerExpand();
}

function showToneChecking(on) {
  const checking = $("toneChecking");
  if (checking) checking.hidden = !on;
  syncComposerExpand();
}

function showToneBlocked(reason) {
  const hint = $("blockedHint");
  const draft = $("draft");
  hideToneUi();
  if (!hint || !draft) return;
  hint.hidden = false;
  hint.classList.add("is-tone");
  hint.textContent = window.BlockedWords?.toneBlockedHint(reason) || `回覆語氣不適合送出：${reason || ""}`;
  draft.classList.add("is-blocked");
  syncComposerExpand();
}

function showToneWarn(reason) {
  const warn = $("toneWarn");
  const text = $("toneWarnText");
  hideToneUi();
  if (!warn || !text) return;
  warn.hidden = false;
  text.textContent = window.BlockedWords?.toneWarnHint(reason) || `回覆語氣可能過於簡短或生硬：${reason || ""}`;
  syncComposerExpand();
}

function showBlockedHint(words) {
  const hint = $("blockedHint");
  const preview = $("blockedPreview");
  const draft = $("draft");
  if (!hint || !preview || !draft) return;
  hint.classList.remove("is-tone");
  if (!words.length) {
    hint.hidden = true;
    hint.textContent = "";
    preview.hidden = true;
    preview.innerHTML = "";
    draft.classList.remove("is-blocked");
    syncComposerExpand();
    return;
  }
  hideToneUi();
  hint.hidden = false;
  hint.textContent = window.BlockedWords.blockedHintText(words);
  preview.hidden = false;
  preview.innerHTML = window.BlockedWords.highlightBlockedHtml(draft.value, words);
  draft.classList.add("is-blocked");
  syncComposerExpand();
}

function syncBlockedComposer() {
  const draft = $("draft");
  const send = $("send");
  if (!draft || !send) return [];
  const words = currentBlockedMatches(draft.value);
  showBlockedHint(words);
  if (!draft.disabled) send.disabled = state.sending || words.length > 0;
  return words;
}

function handleBlockedSendError(error) {
  if (error?.status === 422 && error.data?.error === "blocked_words") {
    const words = Array.isArray(error.data.words) ? error.data.words : [];
    showBlockedHint(words);
    if ($("send") && !$("draft")?.disabled) $("send").disabled = true;
    return true;
  }
  if (error?.status === 422 && error.data?.error === "tone_blocked") {
    showToneBlocked(error.data.reason);
    return true;
  }
  if (error?.status === 409 && error.data?.error === "tone_warn") {
    showToneWarn(error.data.reason);
    return true;
  }
  return false;
}

async function sendDraft({ confirmTone = false } = {}) {
  const text = $("draft").value.trim();
  if ((!text && !state.attachment) || !state.selectedId || state.sending) return;
  const blocked = syncBlockedComposer();
  if (blocked.length) return;
  state.sending = true;
  $("send").disabled = true;
  $("attachBtn").disabled = true;
  showToneChecking(true);
  try {
    let attachmentId = "";
    if (state.attachment) {
      const uploaded = await uploadAttachment(state.selectedId, state.attachment);
      attachmentId = uploaded.id;
    }
    const result = await api(`/api/threads/${encodeURIComponent(state.selectedId)}/reply`, {
      method: "POST",
      body: JSON.stringify({ text, assignee: agentName(), attachmentId, confirmTone })
    });
    $("draft").value = "";
    clearAttachment();
    showBlockedHint([]);
    hideToneUi();
    await refresh();
    await openThread(state.selectedId, false);
    toast(result.mode === "demo" ? "已記入對話。目前是本地示範，尚未送到 LINE。" : "已送到官方帳號");
  } catch (error) {
    if (!handleBlockedSendError(error)) toast(error.message);
  } finally {
    state.sending = false;
    $("attachBtn").disabled = !state.selectedId;
    showToneChecking(false);
    syncBlockedComposer();
  }
}

$("composer").addEventListener("submit", async (event) => {
  event.preventDefault();
  await sendDraft({ confirmTone: false });
});
$("toneWarnSend")?.addEventListener("click", () => sendDraft({ confirmTone: true }));
$("toneWarnEdit")?.addEventListener("click", () => {
  hideToneUi();
  $("draft")?.focus();
});

$("attachBtn").addEventListener("click", () => $("attachFile").click());
$("attachFile").addEventListener("change", () => {
  const file = $("attachFile").files?.[0];
  prepareAttachment(file).catch((error) => toast(error.message));
});
$("attachPreview").addEventListener("click", (event) => {
  if (event.target.id === "clearAttach") clearAttachment();
});
$("composer").addEventListener("dragover", (event) => {
  if (!state.selectedId) return;
  event.preventDefault();
  $("composer").classList.add("is-drop");
});
$("composer").addEventListener("dragleave", () => $("composer").classList.remove("is-drop"));
$("composer").addEventListener("drop", (event) => {
  $("composer").classList.remove("is-drop");
  if (!state.selectedId) return;
  event.preventDefault();
  const file = event.dataTransfer?.files?.[0];
  prepareAttachment(file).catch((error) => toast(error.message));
});
$("draft").addEventListener("paste", (event) => {
  const file = [...(event.clipboardData?.files || [])][0];
  if (!file || !state.selectedId) return;
  event.preventDefault();
  prepareAttachment(file).catch((error) => toast(error.message));
});

$("draft").addEventListener("input", () => {
  hideToneUi();
  syncBlockedComposer();
});
$("draft").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $("composer").requestSubmit();
  }
});

$("messages").addEventListener("click", async (event) => {
  const image = event.target.closest("img.bubble-image");
  if (image?.src) {
    window.open(image.src, "_blank", "noopener");
    return;
  }
  if (event.target.id !== "useSuggestion" || !state.selectedId) return;
  const suggestion = state.detail?.thread?.suggestedReply || "";
  const blocked = currentBlockedMatches(suggestion);
  if (blocked.length) {
    showBlockedHint(blocked);
    toast(window.BlockedWords.blockedHintText(blocked));
    return;
  }
  try {
    showToneChecking(true);
    await act(`/api/threads/${encodeURIComponent(state.selectedId)}/suggestion`, { assignee: agentName() });
    hideToneUi();
    toast("草稿已送到官方帳號");
  } catch (error) {
    showToneChecking(false);
    if (!handleBlockedSendError(error)) toast(error.message);
  }
});

$("detail").addEventListener("change", async (event) => {
  if (event.target.id === "reassignSelect" && state.selectedId && event.target.value) {
    try {
      await act(`/api/threads/${encodeURIComponent(state.selectedId)}/reassign`, { username: event.target.value });
      toast("已轉派案件");
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (event.target.id === "sensitiveToggle" && state.selectedId) {
    try {
      await act(`/api/threads/${encodeURIComponent(state.selectedId)}/sensitive`, { sensitive: event.target.checked });
      toast(event.target.checked ? "已標記為敏感案件" : "已取消敏感標記");
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  const select = event.target.closest("[data-meta]");
  if (!select || !state.selectedId) return;
  try {
    await act(`/api/threads/${encodeURIComponent(state.selectedId)}/meta`, { [select.dataset.meta]: select.value });
  } catch (error) {
    toast(error.message);
  }
});

$("detail").addEventListener("click", async (event) => {
  if (!state.selectedId) return;
  const path = { takeover: "takeover", release: "release" }[event.target.id];
  if (event.target.id === "createRepair") {
    openCreateRepairModal();
    return;
  }
  if (!path) return;
  try {
    const result = await act(`/api/threads/${encodeURIComponent(state.selectedId)}/${path}`, { assignee: agentName() });
    if (path === "takeover") {
      toast(result?.message || (result?.alreadyClaimed ? `已由${result.claimedBy}接手` : "已接手，AI 停止自動回覆"));
    } else {
      toast(result?.message || "已交回 AI");
    }
  } catch (error) {
    toast(error.message);
  }
});

$("seedBtn").addEventListener("click", async () => {
  try {
    await api("/api/demo/seed", { method: "POST", body: "{}" });
    await refresh();
    toast("已載入三則測試對話");
  } catch (error) {
    toast(error.message);
  }
});

$("settingsBtn").addEventListener("click", () => {
  $("modalBody").innerHTML = settingsHtml();
  openDialog("settings");
});
$("settingsClose").addEventListener("click", () => closeDialog("settings"));
$("settings").addEventListener("click", (event) => {
  if (event.target.id === "settings") {
    closeDialog("settings");
    return;
  }
  if (event.target.id !== "logout") return;
  logoutDesk();
});

$("userMenuLogout")?.addEventListener("click", () => logoutDesk());

$("collectionFilters").addEventListener("click", (event) => {
  const clear = event.target.closest("[data-clear]");
  const chip = event.target.closest("[data-facet]");
  if (!clear && !chip) return;
  if (clear) state.collectionFacets[clear.dataset.clear].clear();
  else {
    const picked = state.collectionFacets[chip.dataset.facet];
    if (picked.has(chip.dataset.value)) picked.delete(chip.dataset.value);
    else picked.add(chip.dataset.value);
    if (chip.dataset.facet === "status") state.collectionFilter = "all";
  }
  syncCollectionFacets();
  state.collectionPageNo = 1;
  renderCollection();
});
$("collectionMetrics").addEventListener("click", (event) => {
  const card = event.target.closest("[data-filter]");
  if (!card) return;
  state.collectionFilter = card.dataset.filter;
  state.collectionPageNo = 1;
  renderCollection();
});
$("collectionSearch").addEventListener("input", (event) => {
  state.collectionQuery = event.target.value;
  state.collectionPageNo = 1;
  renderCollection();
});
$("collectionMonth").addEventListener("change", (event) => {
  state.collectionMonth = event.target.value;
  state.collectionPageNo = 1;
  renderCollection();
});
$("collectionPager").addEventListener("click", (event) => {
  const button = event.target.closest("[data-step]");
  if (!button || button.disabled) return;
  state.collectionPageNo += Number(button.dataset.step);
  renderCollection();
});
$("collectionBody").addEventListener("click", (event) => {
  const importBtn = event.target.closest("[data-open-arrears-import]");
  if (importBtn) {
    $("arrearsImportFile")?.click();
    return;
  }
  const row = event.target.closest("[data-case]");
  if (row) openCollectionCase(row.dataset.case);
});
$("caseClose").addEventListener("click", () => closeDialog("caseModal"));
$("caseModal").addEventListener("click", async (event) => {
  if (event.target.id === "caseModal") {
    closeDialog("caseModal");
    return;
  }
  const reveal = event.target.closest("[data-reveal-phone]");
  if (!reveal) return;
  reveal.disabled = true;
  try {
    const data = await api(`/api/arrears/${encodeURIComponent(reveal.dataset.revealPhone)}/reveal`, { method: "POST", body: "{}" });
    const row = state.arrears?.lines.find((item) => item.caseId === reveal.dataset.revealPhone);
    if (row) {
      row.phone = data.phone || "";
      row.phoneMasked = false;
    }
    openCollectionCase(reveal.dataset.revealPhone);
  } catch (error) {
    reveal.disabled = false;
    toast(error.message);
  }
});

function previewArrearsFile(name, text) {
  const trimmed = String(text || "").replace(/^\uFEFF/, "").trim();
  if (!trimmed) throw new Error("檔案是空的");
  if (/\.json$/i.test(name) || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const data = JSON.parse(trimmed);
    const lines = Array.isArray(data) ? data : (data.lines || data.rows || []);
    if (!Array.isArray(lines) || !lines.length) throw new Error("JSON 沒有案件資料");
    return { kind: "json", payload: Array.isArray(data) ? { lines: data } : data, rowCount: lines.length, asOf: data.asOf || "" };
  }
  const rows = trimmed.split(/\r\n|\n|\r/).filter((line) => line.trim());
  const rowCount = Math.max(0, rows.length - 1);
  if (!rowCount) throw new Error("CSV 沒有案件資料");
  return { kind: "csv", payload: { csv: text }, rowCount, asOf: "" };
}

function openArrearsImportPreview(preview) {
  const today = new Date();
  const asOf = preview.asOf || `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  $("arrearsImportBody").innerHTML = `<form id="arrearsImportForm">
    <p>即將匯入 <b>${preview.rowCount}</b> 筆催收案件，並取代目前後端快照。</p>
    <label class="field">資料截至日期
      <input class="input" name="asOf" type="date" value="${esc(asOf)}" required>
    </label>
    <p class="muted">電話匯入後預設遮罩顯示。請只上傳示範或已授權的內部檔案。</p>
    <div class="detail-actions">
      <button class="btn ghost" type="button" id="arrearsImportCancel">取消</button>
      <button class="btn primary" type="submit">確認匯入</button>
    </div>
  </form>`;
  $("arrearsImportForm").dataset.kind = preview.kind;
  $("arrearsImportForm")._payload = preview.payload;
  openDialog("arrearsImportModal");
}

$("openArrearsImport")?.addEventListener("click", () => $("arrearsImportFile")?.click());
$("arrearsImportFile")?.addEventListener("change", async (event) => {
  const file = event.target.files && event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const text = await file.text();
    openArrearsImportPreview(previewArrearsFile(file.name, text));
  } catch (error) {
    toast(error.message || "無法讀取檔案");
  }
});
$("arrearsImportClose")?.addEventListener("click", () => closeDialog("arrearsImportModal"));
$("arrearsImportModal")?.addEventListener("click", (event) => {
  if (event.target.id === "arrearsImportModal" || event.target.id === "arrearsImportCancel") closeDialog("arrearsImportModal");
});
$("arrearsImportBody")?.addEventListener("submit", async (event) => {
  const form = event.target.closest("#arrearsImportForm");
  if (!form) return;
  event.preventDefault();
  const payload = { ...(form._payload || {}), asOf: form.asOf.value };
  try {
    const result = await api("/api/arrears/import", { method: "POST", body: JSON.stringify(payload) });
    closeDialog("arrearsImportModal");
    toast(`已匯入 ${result.rowCount || 0} 筆催收資料`);
    await loadArrears();
    renderCollection();
  } catch (error) {
    toast(error.message);
  }
});
$("deleteArrears")?.addEventListener("click", async () => {
  if (!isAdmin()) return;
  if (!confirm("確定要刪除全部催收資料嗎？此動作無法復原。")) return;
  try {
    await api("/api/arrears/delete", { method: "POST", body: "{}" });
    toast("催收資料已刪除");
    await loadArrears();
    renderCollection();
  } catch (error) {
    toast(error.message);
  }
});

$("dashboardPage").addEventListener("change", (event) => {
  if (event.target.id !== "dashboardMonth") return;
  state.dashboardMonth = event.target.value;
  renderDashboard();
});
$("dashboardPage").addEventListener("click", (event) => {
  const target = event.target.closest("[data-go]");
  if (target) openMessages(target.dataset.go);
});

$("shellToggle").addEventListener("click", () => {
  const open = !$("sidebar").classList.contains("open");
  $("sidebar").classList.toggle("open", open);
  document.body.classList.toggle("nav-open", open);
});
$("navBackdrop").addEventListener("click", closeMobileNav);

$("agentName").addEventListener("change", () => {
  localStorage.setItem("csAgent", agentName());
  syncUserChip();
});
$("agentName").value = localStorage.getItem("csAgent") || "客服";
syncUserChip();

setInterval(() => { if (state.token) refresh().catch(() => {}); }, 3000);
  setInterval(() => { if (state.token && complaintsVisible()) loadComplaints(); }, 15000);
  setInterval(() => { if (state.token && repairsVisible()) loadRepairs(); }, 8000);
  setInterval(() => { if (state.token) pollNotifications().catch(() => {}); }, 4000);
  setInterval(() => { if (state.token && renewalsVisible() && renewalsCalling()) loadRenewals({ quiet: true }); }, 4000);

if (state.token) {
  showApp();
  refresh().then(() => {
    renderChat();
    checkVersionMatch();
  }).catch((error) => showLogin(error.message));
} else {
  showLogin();
  renderList();
  renderChat();
}

restoreComplaintTab();

// ---------- 客訴件紀錄 ----------
const COMPLAINT_LEVELS = ["S", "A", "B", "C"];
const COMPLAINT_STATUSES = ["待處理", "處理中", "已結案"];
state.complaints = [];
state.complaintCounts = {};
state.complaintLevel = "";
state.complaintTab = "待處理";
state.complaintStatus = "待處理";
state.complaintsLoaded = false;
state.openComplaints = {};

function levelBadge(level) {
  if (level !== "S" && level !== "A" && level !== "B" && level !== "C") return "";
  return '<span class="lv lv-' + level + '" title="客訴 ' + level + '級">' + level + "級</span>";
}

function dateTime(at) {
  return formatDeskDateTime(at);
}

const REPLY_DEADLINE_MS = 2 * 60 * 60 * 1000;

function clockHtml(at, open, soonWindow) {
  if (!at) return "—";
  const overdue = open && at < Date.now();
  const soon = open && !overdue && at - Date.now() < soonWindow;
  return '<span class="deadline' + (overdue ? " overdue" : soon ? " soon" : "") + '">' + esc(dateTime(at)) +
    (overdue ? "（已逾期）" : "") + "</span>";
}

function replyDeadlineHtml(c) {
  return clockHtml(c.createdAt ? c.createdAt + REPLY_DEADLINE_MS : 0, c.status !== "已結案", 30 * 60 * 1000);
}

function deadlineHtml(c) {
  return clockHtml(c.deadline, c.status !== "已結案", 12 * 60 * 60 * 1000) +
    (c.deadline && c.deadlineSuggested ? '<small class="muted">預設結案</small>' : "");
}

function statusClass(status) {
  return status === "已結案" ? "b-green" : status === "處理中" ? "b-orange" : "b-gray";
}

function complaintsVisible() {
  return !$("complaintsPage").hidden;
}

const COMPLAINT_TABS = ["待處理", "處理中", "已結案", "全部"];

function complaintTabStorageKey() {
  return "csComplaintTab:" + (state.user?.username || document.body.dataset.deskUser || "guest");
}

function restoreComplaintTab() {
  let tab = "待處理";
  try {
    const saved = localStorage.getItem(complaintTabStorageKey());
    if (COMPLAINT_TABS.includes(saved)) tab = saved;
  } catch { /* ignore broken storage */ }
  state.complaintTab = tab;
  state.complaintStatus = tab === "全部" ? "" : tab;
  syncComplaintTabs();
}

function saveComplaintTab(tab) {
  state.complaintTab = tab;
  state.complaintStatus = tab === "全部" ? "" : tab;
  try { localStorage.setItem(complaintTabStorageKey(), tab); } catch { /* ignore quota */ }
  syncComplaintTabs();
}

function syncComplaintTabs() {
  const counts = state.complaintCounts || {};
  const map = {
    待處理: counts["待處理"] || 0,
    處理中: counts["處理中"] || 0,
    已結案: counts["已結案"] || 0,
    全部: counts.all || 0
  };
  document.querySelectorAll("#complaintStatusTabs [data-complaint-tab]").forEach((button) => {
    const tab = button.dataset.complaintTab;
    const active = tab === state.complaintTab;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
    const count = button.querySelector(".count");
    if (count) count.textContent = String(map[tab] ?? 0);
  });
}

async function loadComplaints() {
  const box = $("complaintsTable");
  const params = new URLSearchParams({ scope: state.scope });
  if (state.complaintLevel) params.set("level", state.complaintLevel);
  if (state.complaintStatus) params.set("status", state.complaintStatus);
  try {
    const data = await api("/api/complaints?" + params.toString());
    state.complaints = data.complaints || [];
    state.complaintCounts = data.counts || {};
    state.complaintsLoaded = true;
    renderComplaints();
  } catch (error) {
    box.innerHTML = '<div class="accounts-empty">' + esc(error.message) + "</div>";
  }
}

function complaintTriggerSet(complaint, messages) {
  const ids = new Set((complaint.triggerMessageIds || []).filter(Boolean));
  const texts = new Set();
  if (complaint.customerText) texts.add(String(complaint.customerText).trim());
  for (const item of complaint.history || []) {
    if (item?.messageId) ids.add(String(item.messageId));
    if (item?.customerText) texts.add(String(item.customerText).trim());
  }
  for (const message of messages || []) {
    if (message.role === "user" && texts.has(String(message.text || "").trim())) ids.add(message.id);
    if (message.role === "system" && /客訴/.test(message.text || "") && Math.abs((message.at || 0) - (complaint.createdAt || 0)) < 8000) {
      ids.add(message.id);
    }
  }
  return ids;
}

function complaintThreadHtml(complaint) {
  const open = state.openComplaints[complaint.id];
  if (!open) return "";
  if (open.status === "loading") {
    return '<div class="complaint-thread-panel"><div class="complaint-thread-empty">正在載入對話…</div></div>';
  }
  if (open.status === "error") {
    return '<div class="complaint-thread-panel"><div class="complaint-thread-empty">' + esc(open.error || "無法載入對話") + "</div></div>";
  }
  const thread = open.data?.thread || {};
  const messages = open.data?.messages || [];
  const triggers = complaintTriggerSet(complaint, messages);
  const rows = messages.map((message) => {
    const trigger = triggers.has(message.id) ? " is-trigger" : "";
    if (message.role === "system") {
      return `<div class="system-line${trigger}">${esc(staffVisibleText(message.text))}</div>`;
    }
    const mine = message.role === "agent" || message.role === "ai";
    const who = message.role === "ai" ? "AI" : message.sender || (mine ? "客服" : (thread.displayName || "客人"));
    return `<div class="bubble-row${mine ? " me" : ""}${trigger}" data-message-id="${esc(message.id)}"><div class="bubble">${bubbleBody(message)}</div><span class="bubble-meta">${esc(who)} · ${esc(dateTime(message.at))}</span></div>`;
  }).join("");
  return `<div class="complaint-thread-panel">
    <div class="complaint-thread-head">
      <b>${esc(thread.displayName || complaint.displayName || "對話內容")}</b>
      <a href="#" data-goto-thread="${esc(complaint.threadId)}" data-thread-scope="${esc(complaint.scope || "")}">前往訊息中心</a>
    </div>
    <div class="complaint-thread-scroll" data-thread-scroll="${esc(complaint.id)}">
      <div class="thread">${rows || '<div class="system-line">這段對話還沒有訊息</div>'}</div>
    </div>
    <div class="split-handle split-handle-row" data-thread-split="${esc(complaint.id)}" role="separator" tabindex="0" aria-orientation="horizontal" aria-label="調整對話預覽高度" aria-valuemin="140" aria-valuemax="560" title="拖曳調整高度，雙擊還原"></div>
  </div>`;
}

function renderComplaints() {
  const counts = state.complaintCounts || {};
  $("complaintOpenBadge").textContent = "未結案 " + (counts.open || 0) + " 件";
  syncComplaintTabs();
  $("complaintCounts").innerHTML = COMPLAINT_LEVELS.map((lv) =>
    '<button type="button" class="count-chip' + (state.complaintLevel === lv ? " active" : "") + '" data-level="' + lv + '">' + levelBadge(lv) + "<b>" + (counts[lv] || 0) + "</b></button>"
  ).join("");
  const list = state.complaints;
  const box = $("complaintsTable");
  const admin = isAdmin();
  const selected = [...state.complaintSelected].filter((id) => list.some((item) => item.id === id));
  state.complaintSelected = new Set(selected);
  if ($("complaintBulkDelete")) {
    $("complaintBulkDelete").hidden = !admin;
    $("complaintBulkDelete").disabled = selected.length === 0;
  }
  if (!list.length) {
    box.innerHTML = '<div class="accounts-empty"><div class="empty-icon">□</div><strong>目前沒有符合條件的客訴紀錄</strong><div>AI 判斷客人訊息是客訴時，會自動分級並記錄在這裡。</div></div>';
    return;
  }
  const colCount = admin ? 11 : 10;
  box.innerHTML = '<table class="account-table complaint-table"><thead><tr>' +
    (admin ? "<th></th>" : "") +
    "<th>等級</th><th>類別</th><th>摘要</th><th>客戶</th><th>記入時間</th><th>回覆期限</th><th>需結案時間</th><th>狀態</th><th>負責人</th><th>操作</th>" +
    "</tr></thead><tbody>" + list.map((c) => {
      const summary = c.summary || c.customerText || "—";
      const opened = Boolean(state.openComplaints[c.id]);
      return '<tr data-id="' + esc(c.id) + '"' + (c.status === "已結案" ? ' class="is-closed"' : "") + ">" +
        (admin ? '<td><input class="record-select" type="checkbox" data-complaint-select="' + esc(c.id) + '"' + (state.complaintSelected.has(c.id) ? " checked" : "") + ' aria-label="選取客訴紀錄"></td>' : "") +
        "<td>" + levelBadge(c.level) + (c.repeat || c.occurrences > 1 ? '<small class="repeat-tag">再次客訴' + (c.occurrences > 1 ? " ×" + c.occurrences : "") + "</small>" : "") + "</td>" +
        "<td>" + esc(c.category || "—") + "</td>" +
        '<td class="wrap"><div class="complaint-summary">' + esc(summary) + "</div>" +
          (c.customerText && c.customerText !== summary ? '<div class="complaint-customer-text">客人訊息：' + esc(c.customerText) + "</div>" : "") +
          (c.note ? '<div class="complaint-note">備註：' + esc(c.note) + "</div>" : "") + "</td>" +
        "<td>" + esc(c.displayName || "LINE 好友") + '<small class="muted">' + esc(c.scope) + "</small></td>" +
        "<td>" + esc(dateTime(c.createdAt)) + "</td>" +
        "<td>" + replyDeadlineHtml(c) + "</td>" +
        "<td>" + deadlineHtml(c) + "</td>" +
        '<td><select class="status-select ' + statusClass(c.status) + '" data-complaint-status="' + esc(c.id) + '" aria-label="客訴狀態">' +
          COMPLAINT_STATUSES.map((s) => "<option" + (s === c.status ? " selected" : "") + ">" + s + "</option>").join("") + "</select></td>" +
        "<td>" + esc(c.assignee || "尚未指定") + "</td>" +
        '<td><div class="row-actions">' +
          '<button class="btn ghost btn-sm" type="button" data-open-thread="' + esc(c.threadId) + '" data-complaint-id="' + esc(c.id) + '" data-thread-scope="' + esc(c.scope) + '" aria-expanded="' + (opened ? "true" : "false") + '">' + (opened ? "收合對話" : "開啟對話") + "</button>" +
          '<button class="btn ghost btn-sm" type="button" data-complaint-edit="' + esc(c.id) + '">處理</button>' +
          (admin ? '<button class="btn ghost btn-sm btn-delete-record" type="button" data-complaint-delete="' + esc(c.id) + '">刪除</button>' : "") +
        "</div></td></tr>" +
        (opened ? '<tr class="complaint-thread-row" data-thread-row="' + esc(c.id) + '"><td colspan="' + colCount + '">' + complaintThreadHtml(c) + "</td></tr>" : "");
    }).join("") + "</tbody></table>";
  box.querySelectorAll(".complaint-thread-scroll").forEach((panel) => {
    hydrateChatImages(panel);
    const trigger = panel.querySelector(".is-trigger");
    if (trigger) trigger.scrollIntoView({ block: "nearest" });
    else panel.scrollTop = panel.scrollHeight;
  });
  if (typeof window.csRestoreThreadLayout === "function") window.csRestoreThreadLayout();
}

async function toggleComplaintThread(complaintId, threadId) {
  if (state.openComplaints[complaintId]) {
    delete state.openComplaints[complaintId];
    renderComplaints();
    return;
  }
  state.openComplaints[complaintId] = { status: "loading" };
  renderComplaints();
  try {
    const data = await api("/api/threads/" + encodeURIComponent(threadId));
    if (!state.openComplaints[complaintId]) return;
    state.openComplaints[complaintId] = { status: "ready", data };
  } catch (error) {
    if (!state.openComplaints[complaintId]) return;
    state.openComplaints[complaintId] = { status: "error", error: error.message };
  }
  renderComplaints();
}

async function updateComplaint(id, patch) {
  await api("/api/complaints/" + encodeURIComponent(id), { method: "POST", body: JSON.stringify({ ...patch, by: agentName() }) });
  await loadComplaints();
}

function editComplaint(id) {
  const c = state.complaints.find((item) => item.id === id);
  if (!c) return;
  const assignee = prompt("負責人（可留空）", c.assignee || "");
  if (assignee === null) return;
  const note = prompt("處理備註（可留空）", c.note || "");
  if (note === null) return;
  const level = prompt("客訴等級（S / A / B / C）", c.level);
  if (level === null) return;
  const patch = { assignee: assignee.trim(), note: note.trim() };
  const lv = level.trim().toUpperCase().replace(/級$/, "");
  if (lv && lv !== c.level) {
    if (!COMPLAINT_LEVELS.includes(lv)) { toast("等級只能是 S、A、B 或 C"); return; }
    patch.level = lv;
  }
  updateComplaint(id, patch).then(() => toast("客訴紀錄已更新")).catch((error) => toast(error.message));
}

async function openThreadFromComplaint(threadId, scope) {
  if (scope && scope !== state.scope) {
    state.scope = scope;
    document.querySelectorAll("#scopeSwitch button").forEach((item) => item.classList.toggle("active", item.dataset.scope === scope));
    setScopeLabel(scope);
    listSignature = "";
  }
  await refresh();
  const thread = state.threads.find((item) => item.id === threadId);
  if (thread && threadStatus(thread) !== state.status) {
    state.status = threadStatus(thread);
    document.querySelectorAll("#statusSwitch button").forEach((item) => item.classList.toggle("active", item.dataset.status === threadStatus(thread)));
    listSignature = "";
  }
  $("nav").querySelector('[data-page="messages"]').click();
  renderList();
  await openThread(threadId, true);
}

$("reloadComplaints").addEventListener("click", () => loadComplaints());
$("complaintLevel").addEventListener("change", (event) => { state.complaintLevel = event.target.value; loadComplaints(); });
$("complaintStatusTabs").addEventListener("click", (event) => {
  const button = event.target.closest("[data-complaint-tab]");
  if (!button) return;
  saveComplaintTab(button.dataset.complaintTab);
  loadComplaints();
});
$("complaintCounts").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-level]");
  if (!chip) return;
  state.complaintLevel = state.complaintLevel === chip.dataset.level ? "" : chip.dataset.level;
  $("complaintLevel").value = state.complaintLevel;
  loadComplaints();
});
$("complaintsTable").addEventListener("change", async (event) => {
  const box = event.target.closest("[data-complaint-select]");
  if (box) {
    if (box.checked) state.complaintSelected.add(box.dataset.complaintSelect);
    else state.complaintSelected.delete(box.dataset.complaintSelect);
    if ($("complaintBulkDelete")) $("complaintBulkDelete").disabled = state.complaintSelected.size === 0;
    return;
  }
  const select = event.target.closest("[data-complaint-status]");
  if (!select) return;
  try {
    await updateComplaint(select.dataset.complaintStatus, { status: select.value });
    toast("客訴狀態已更新為「" + select.value + "」");
  } catch (error) {
    toast(error.message);
    loadComplaints();
  }
});
$("complaintsTable").addEventListener("click", (event) => {
  const image = event.target.closest("img.bubble-image");
  if (image?.src) {
    window.open(image.src, "_blank", "noopener");
    return;
  }
  const jump = event.target.closest("[data-goto-thread]");
  if (jump) {
    event.preventDefault();
    openThreadFromComplaint(jump.dataset.gotoThread, jump.dataset.threadScope).catch((error) => toast(error.message));
    return;
  }
  const open = event.target.closest("[data-open-thread]");
  if (open) {
    toggleComplaintThread(open.dataset.complaintId, open.dataset.openThread).catch((error) => toast(error.message));
    return;
  }
  const edit = event.target.closest("[data-complaint-edit]");
  if (edit) editComplaint(edit.dataset.complaintEdit);
  const remove = event.target.closest("[data-complaint-delete]");
  if (remove) deleteComplaints([remove.dataset.complaintDelete]);
});

async function deleteComplaints(ids) {
  if (!isAdmin()) return;
  const unique = [...new Set((ids || []).filter(Boolean))];
  if (!unique.length) return;
  const message = unique.length > 1
    ? "確定要刪除所選的 " + unique.length + " 筆客訴紀錄嗎？對話紀錄會保留。"
    : "確定要刪除這筆客訴紀錄嗎？對話紀錄會保留。";
  if (!confirm(message)) return;
  try {
    if (unique.length === 1) {
      await api("/api/complaints/" + encodeURIComponent(unique[0]) + "/delete", { method: "POST", body: "{}" });
    } else {
      await api("/api/complaints/delete-bulk", { method: "POST", body: JSON.stringify({ ids: unique }) });
    }
    unique.forEach((id) => {
      state.complaintSelected.delete(id);
      delete state.openComplaints[id];
    });
    await loadComplaints();
    toast(unique.length > 1 ? "已刪除所選客訴紀錄" : "客訴紀錄已刪除");
  } catch (error) {
    toast(error.message);
  }
}

$("complaintBulkDelete")?.addEventListener("click", () => deleteComplaints([...state.complaintSelected]));

$("detail").addEventListener("change", async (event) => {
  const select = event.target.closest("[data-complaint-level]");
  if (!select || !state.selectedId) return;
  const level = select.value;
  if (!level) return;
  try {
    const result = await api("/api/threads/" + encodeURIComponent(state.selectedId) + "/complaint", {
      method: "POST",
      body: JSON.stringify({ level, assignee: agentName() })
    });
    toast("客訴等級已設為 " + result.complaint.level + "級");
    state.complaintsLoaded = false;
    await refresh();
    await openThread(state.selectedId, false);
  } catch (error) {
    toast(error.message);
  }
});

function complaintDetailHtml(thread) {
  const list = (state.detail?.complaints || []);
  const open = list.find((c) => c.status !== "已結案");
  if (!open) {
    const closed = list[0];
    return `<div class="message-detail-block">${closed ? `先前的客訴已結案（${esc(closed.level)}級）。` : "這則對話目前沒有客訴紀錄。"}AI 判定客訴時會自動分級；也可以在下方手動設定。</div>`;
  }
  return `<div class="message-detail-block">
    <div><b>${esc(open.category || "客訴")}</b> · <span class="badge ${statusClass(open.status)}">${esc(open.status)}</span>${open.repeat || open.occurrences > 1 ? ' · <span class="repeat-tag">再次客訴</span>' : ""}</div>
    ${open.summary ? `<div>${esc(open.summary)}</div>` : ""}
    <div>回覆期限：${replyDeadlineHtml(open)}</div>
    <div>需結案時間：${deadlineHtml(open)}</div>
  </div>`;
}

// ---------- 管理員刪除案件 ----------
$("deleteThread").addEventListener("click", async () => {
  const thread = state.detail?.thread;
  if (!thread || state.user?.role !== "admin") return;
  if (!confirm("確定要刪除這筆案件嗎？\n「" + thread.displayName + "」的對話紀錄、客訴紀錄和修繕紀錄都會一起刪除，無法復原。")) return;
  const button = $("deleteThread");
  button.disabled = true;
  try {
    await api(`/api/threads/${encodeURIComponent(thread.id)}/delete`, { method: "POST", body: "{}" });
    state.threads = state.threads.filter((item) => item.id !== thread.id);
    state.selectedId = "";
    state.detail = null;
    $("draft").value = "";
    clearAttachment();
    listSignature = "";
    $("split").classList.remove("chat-open");
    renderList();
    renderChat();
    await refresh();
    if (complaintsVisible()) loadComplaints();
    if (repairsVisible()) loadRepairs();
    toast("案件已刪除");
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});

// ---------- 修繕介面與通知中心 ----------
const REPAIR_STATUSES = ["待處理", "已建檔"];
const REPAIR_KINDS = ["代管", "業務"];
const ATTACHMENT_KINDS = ["修繕前", "修繕中", "修繕後", "發票", "其他"];

function repairsVisible() {
  return !$("repairsPage").hidden;
}

function notificationsVisible() {
  return !$("notificationsPage").hidden;
}

function renderNotificationBadge() {
  const count = Number(state.notificationUnread) || 0;
  const badge = $("navNotifyUnread");
  if (badge) {
    badge.hidden = !count;
    badge.textContent = count > 99 ? "99+" : String(count);
  }
  if ($("notificationUnreadBadge")) $("notificationUnreadBadge").textContent = "未讀 " + count + " 則";
}

function repairStatusClass(status) {
  return status === "已建檔" ? "b-green" : "b-orange";
}

function repairDetailHtml() {
  const list = state.detail?.repairs || [];
  if (!list.length) return `<div class="message-detail-block">這則對話目前沒有修繕紀錄。若客人傳來修繕照片，可在這裡手動建立。</div>`;
  return `<div class="message-detail-block">${list.map((item) =>
    `<div><b>${esc(item.description || "修繕")}</b> · <span class="badge ${repairStatusClass(item.status)}">${esc(item.status)}</span>${item.subsidyCaseNo ? " · " + esc(item.subsidyCaseNo) : ""}</div>`
  ).join("")}</div>`;
}

async function loadRepairs() {
  const box = $("repairsTable");
  const params = new URLSearchParams({ scope: state.scope });
  if (state.repairStatus) params.set("status", state.repairStatus);
  if (state.repairKind) params.set("caseKind", state.repairKind);
  try {
    const data = await api("/api/repairs?" + params.toString());
    state.repairs = data.repairs || [];
    state.repairCounts = data.counts || {};
    renderRepairs();
  } catch (error) {
    box.innerHTML = '<div class="accounts-empty">' + esc(error.message) + "</div>";
  }
}

function renderRepairs() {
  const counts = state.repairCounts || {};
  $("repairOpenBadge").textContent = "待處理 " + (counts["待處理"] || counts.open || 0) + " 件";
  $("repairCounts").innerHTML = REPAIR_STATUSES.map((status) =>
    '<button type="button" class="count-chip' + (state.repairStatus === status ? " active" : "") + '" data-repair-status="' + status + '"><b>' + esc(status) + "</b> " + (counts[status] || 0) + "</button>"
  ).join("");
  const list = state.repairs;
  const box = $("repairsTable");
  const admin = isAdmin();
  if (!list.length) {
    box.innerHTML = '<div class="accounts-empty"><div class="empty-icon">□</div><strong>目前沒有符合條件的修繕紀錄</strong><div>AI 或客服確認是修繕案件後，會記錄在這裡。一般照片不會自動變成修繕件。</div></div>';
    return;
  }
  box.innerHTML = '<table class="account-table repair-table"><thead><tr>' +
    "<th>客戶</th><th>照片</th><th>客人訊息</th><th>收到時間</th><th>地址／戶別</th><th>問題描述</th><th>類型</th><th>狀態</th><th>補助案號</th><th>操作</th>" +
    "</tr></thead><tbody>" + list.map((item) => {
      const photos = (item.photos && item.photos.length ? item.photos : (item.mediaIds || []).map((mediaId) => ({ mediaId })));
      return '<tr data-id="' + esc(item.id) + '">' +
        "<td>" + esc(item.displayName || "LINE 好友") + '<small class="muted">' + esc(item.scope) + "</small></td>" +
        '<td><div class="repair-photos">' + (photos.length ? photos.map((photo) =>
          '<div class="repair-photo"><img data-media="' + esc(photo.mediaId) + '" alt="修繕原圖"><button class="btn ghost btn-sm repair-download" type="button" data-download-media="' + esc(photo.mediaId) + '" data-filename="' + esc(photo.filename || "") + '">下載原檔</button></div>'
        ).join("") : "—") + "</div></td>" +
        '<td class="wrap">' + esc(item.customerText || "—") + "</td>" +
        "<td>" + esc(dateTime(item.receivedAt || item.createdAt)) + "</td>" +
        '<td class="wrap">' + esc([item.address, item.unit].filter(Boolean).join(" ") || "—") + "</td>" +
        '<td class="wrap"><div class="complaint-summary">' + esc(item.description || "—") + "</div>" +
          (item.note ? '<div class="complaint-note">備註：' + esc(item.note) + "</div>" : "") + "</td>" +
        "<td>" + esc(item.caseKind || "—") + "</td>" +
        '<td><select class="status-select ' + repairStatusClass(item.status) + '" data-repair-status-id="' + esc(item.id) + '" aria-label="修繕狀態">' +
          REPAIR_STATUSES.map((status) => "<option" + (status === item.status ? " selected" : "") + ">" + status + "</option>").join("") + "</select></td>" +
        "<td>" + esc(item.subsidyCaseNo || "—") + "</td>" +
        '<td><div class="row-actions">' +
          '<button class="btn ghost btn-sm" type="button" data-open-thread="' + esc(item.threadId) + '" data-thread-scope="' + esc(item.scope) + '">開啟對話</button>' +
          '<button class="btn ghost btn-sm" type="button" data-repair-open="' + esc(item.id) + '">處理</button>' +
          (admin ? '<button class="btn ghost btn-sm btn-delete-record" type="button" data-repair-delete="' + esc(item.id) + '">刪除</button>' : "") +
        "</div></td></tr>";
    }).join("") + "</tbody></table>";
  hydrateChatImages(box);
}

async function downloadMedia(mediaId, filename) {
  const params = new URLSearchParams({ download: "1" });
  if (filename) params.set("filename", filename);
  const response = await fetch(apiUrl("/api/media/" + encodeURIComponent(mediaId) + "?" + params.toString()), {
    headers: state.token ? { Authorization: "Bearer " + state.token } : {}
  });
  if (response.status === 401) {
    state.token = "";
    localStorage.removeItem("csToken");
    showLogin("登入已逾期，請重新進入");
    throw new Error("請重新登入");
  }
  if (!response.ok) throw new Error("原始檔下載失敗");
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename || "repair-original";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      resolve(text.includes(",") ? text.slice(text.indexOf(",") + 1) : text);
    };
    reader.onerror = () => reject(new Error("讀取檔案失敗"));
    reader.readAsDataURL(file);
  });
}

function openRepairModal(id) {
  const item = state.repairs.find((row) => row.id === id);
  if (!item) return;
  $("repairModalTitle").textContent = "修繕紀錄｜" + (item.displayName || "LINE 好友");
  const attachments = item.attachments || [];
  $("repairModalBody").innerHTML = `
    <form class="repair-form" id="repairEditForm" data-id="${esc(item.id)}">
      <label class="field">問題描述<input class="input" name="description" value="${esc(item.description || "")}" required></label>
      <label class="field">地址<input class="input" name="address" value="${esc(item.address || "")}"></label>
      <label class="field">戶別<input class="input" name="unit" value="${esc(item.unit || "")}"></label>
      <label class="field">案件類型
        <select name="caseKind">${REPAIR_KINDS.map((kind) => `<option ${kind === item.caseKind ? "selected" : ""}>${kind}</option>`).join("")}</select>
      </label>
      <label class="field">狀態
        <select name="status">${REPAIR_STATUSES.map((status) => `<option ${status === item.status ? "selected" : ""}>${status}</option>`).join("")}</select>
      </label>
      <label class="field">Skyfun 補助案號<input class="input" name="subsidyCaseNo" value="${esc(item.subsidyCaseNo || "")}" placeholder="已建檔後可填寫"></label>
      <label class="field">備註<textarea class="input" name="note" rows="3">${esc(item.note || "")}</textarea></label>
      <div class="repair-attach-list">
        <b>附件（原檔保存，不會壓縮或轉檔）</b>
        ${attachments.length ? attachments.map((file) => `<div class="repair-attach-item"><span>${esc(file.kind)} · ${esc(file.filename || file.mediaId)}</span><button class="btn ghost btn-sm" type="button" data-download-media="${esc(file.mediaId)}" data-filename="${esc(file.filename || "")}">下載原檔</button></div>`).join("") : "<div class='muted'>目前沒有附件</div>"}
      </div>
      <label class="field">新增附件類型
        <select id="repairAttachKind">${ATTACHMENT_KINDS.map((kind) => `<option>${kind}</option>`).join("")}</select>
      </label>
      <label class="field">上傳發票或修繕中／後照片
        <input class="input" id="repairAttachFile" type="file" accept="image/jpeg,image/png,image/gif,image/webp,application/pdf">
      </label>
      <div class="detail-actions">
        <button class="btn ghost" type="button" data-open-thread="${esc(item.threadId)}" data-thread-scope="${esc(item.scope)}">開啟對話</button>
        <button class="btn primary" type="submit">儲存</button>
      </div>
    </form>`;
  openDialog("repairModal");
}

function openCreateRepairModal() {
  const thread = state.detail?.thread;
  if (!thread) return;
  const photos = (state.detail.messages || []).filter((message) => message.mediaId);
  $("repairModalTitle").textContent = "建立修繕紀錄｜" + thread.displayName;
  $("repairModalBody").innerHTML = `
    <form class="repair-form" id="repairCreateForm">
      <label class="field">問題描述<input class="input" name="description" required placeholder="例如：廚房水龍頭漏水"></label>
      <label class="field">客人訊息<textarea class="input" name="customerText" rows="3">${esc((state.detail.messages || []).filter((m) => m.role === "user" && m.kind !== "image").slice(-3).map((m) => m.text).join("\n"))}</textarea></label>
      <label class="field">地址<input class="input" name="address" placeholder="客人選擇的地址"></label>
      <label class="field">戶別<input class="input" name="unit" placeholder="例如：3 樓之 2"></label>
      <label class="field">案件類型
        <select name="caseKind">${REPAIR_KINDS.map((kind) => `<option ${kind === (thread.scope === "業務件" ? "業務" : "代管") ? "selected" : ""}>${kind}</option>`).join("")}</select>
      </label>
      <div class="repair-attach-list"><b>對話中的照片（將保存原始檔）</b>
        ${photos.length ? photos.map((photo) => `<label class="repair-attach-item"><span><input type="checkbox" name="mediaIds" value="${esc(photo.mediaId)}" checked> ${esc(photo.text || "照片")}</span></label>`).join("") : "<div class='muted'>這則對話目前沒有已保存的照片</div>"}
      </div>
      <div class="detail-actions">
        <button class="btn primary" type="submit">建立修繕紀錄</button>
      </div>
    </form>`;
  openDialog("repairModal");
}

async function loadNotifications() {
  const box = $("notificationsList");
  try {
    const data = await api("/api/notifications");
    state.notifications = data.notifications || [];
    state.notificationUnread = Number(data.unread) || 0;
    renderNotificationBadge();
    renderNotifications();
  } catch (error) {
    box.innerHTML = '<div class="accounts-empty">' + esc(error.message) + "</div>";
  }
}

async function pollNotifications() {
  if (!state.token) return;
  if (notificationsVisible()) {
    await loadNotifications();
    return;
  }
  const data = await api("/api/notifications?unread=1");
  state.notificationUnread = Number(data.unread) || 0;
  renderNotificationBadge();
}

function notifyKindLabel(kind) {
  return {
    repair_new: "新修繕",
    repair_filed: "已建檔",
    duplicate: "重複案件",
    missing_document: "缺件",
    failure: "失敗",
    info: "通知",
    overdue: "逾時未處理",
    renewal_complaint: "續約客訴"
  }[kind] || "通知";
}

function renderNotifications() {
  const box = $("notificationsList");
  const list = state.notifications || [];
  if ($("clearReadNotifications")) $("clearReadNotifications").hidden = !isAdmin();
  if (!list.length) {
    box.innerHTML = '<div class="accounts-empty"><div class="empty-icon">□</div><strong>目前沒有通知</strong><div>新的修繕紀錄、建檔結果或缺件問題會出現在這裡。</div></div>';
    return;
  }
  box.innerHTML = '<div class="notify-list">' + list.map((item) => `
    <article class="notify-item${item.read ? "" : " is-unread"}" data-id="${esc(item.id)}">
      <div class="notify-item-top">
        <div>
          <span class="badge ${item.kind === "failure" || item.kind === "missing_document" || item.sensitive ? "b-red" : item.kind === "repair_filed" ? "b-green" : "b-orange"}">${esc(notifyKindLabel(item.kind))}</span>
          ${item.sensitive ? '<span class="badge b-red">敏感</span>' : ""}
          ${item.priority === "high" ? '<span class="badge b-orange">高優先</span>' : ""}
          <h3>${esc(item.title)}</h3>
        </div>
        <span class="muted">${esc(dateTime(item.createdAt))}</span>
      </div>
      <p>${esc(item.body || "—")}</p>
      <div class="notify-actions">
        ${item.repairId ? `<button class="btn ghost btn-sm" type="button" data-open-repair="${esc(item.repairId)}">查看修繕紀錄</button>` : ""}
        ${item.threadId ? `<button class="btn ghost btn-sm" type="button" data-open-thread="${esc(item.threadId)}">開啟對話</button>` : ""}
        ${item.read ? '<span class="muted">已讀</span>' : `<button class="btn primary btn-sm" type="button" data-read-notify="${esc(item.id)}">標成已讀</button>`}
        ${isAdmin() ? `<button class="btn ghost btn-sm btn-delete-record" type="button" data-notify-delete="${esc(item.id)}">刪除</button>` : ""}
      </div>
    </article>`).join("") + "</div>";
}

async function openRepairRecord(id) {
  $("nav").querySelector('[data-page="repairs"]').click();
  await loadRepairs();
  if (id) openRepairModal(id);
}

$("reloadRepairs").addEventListener("click", () => loadRepairs());
$("repairStatus").addEventListener("change", (event) => { state.repairStatus = event.target.value; loadRepairs(); });
$("repairKind").addEventListener("change", (event) => { state.repairKind = event.target.value; loadRepairs(); });
$("repairCounts").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-repair-status]");
  if (!chip) return;
  state.repairStatus = state.repairStatus === chip.dataset.repairStatus ? "" : chip.dataset.repairStatus;
  $("repairStatus").value = state.repairStatus;
  loadRepairs();
});
$("repairsTable").addEventListener("change", async (event) => {
  const select = event.target.closest("[data-repair-status-id]");
  if (!select) return;
  try {
    const patch = { status: select.value, by: agentName() };
    if (select.value === "已建檔") {
      const current = state.repairs.find((item) => item.id === select.dataset.repairStatusId);
      const caseNo = prompt("Skyfun 補助案號（可留空）", current?.subsidyCaseNo || "");
      if (caseNo === null) {
        loadRepairs();
        return;
      }
      patch.subsidyCaseNo = caseNo.trim();
    }
    await api("/api/repairs/" + encodeURIComponent(select.dataset.repairStatusId), { method: "POST", body: JSON.stringify(patch) });
    toast("修繕狀態已更新為「" + select.value + "」");
    await loadRepairs();
  } catch (error) {
    toast(error.message);
    loadRepairs();
  }
});
$("repairsTable").addEventListener("click", async (event) => {
  const download = event.target.closest("[data-download-media]");
  if (download) {
    downloadMedia(download.dataset.downloadMedia, download.dataset.filename).catch((error) => toast(error.message));
    return;
  }
  const image = event.target.closest("img[data-media]");
  if (image?.src) {
    window.open(image.src, "_blank", "noopener");
    return;
  }
  const open = event.target.closest("[data-open-thread]");
  if (open) {
    openThreadFromComplaint(open.dataset.openThread, open.dataset.threadScope).catch((error) => toast(error.message));
    return;
  }
  const edit = event.target.closest("[data-repair-open]");
  if (edit) openRepairModal(edit.dataset.repairOpen);
  const remove = event.target.closest("[data-repair-delete]");
  if (remove) deleteRepairRecord(remove.dataset.repairDelete);
});

async function deleteRepairRecord(id) {
  if (!isAdmin() || !id) return;
  if (!confirm("確定要刪除這筆修繕紀錄嗎？相關附件也會一起刪除，對話紀錄會保留。")) return;
  try {
    await api("/api/repairs/" + encodeURIComponent(id) + "/delete", { method: "POST", body: "{}" });
    await loadRepairs();
    toast("修繕紀錄已刪除");
  } catch (error) {
    toast(error.message);
  }
}
$("repairModalClose").addEventListener("click", () => closeDialog("repairModal"));
$("repairModal").addEventListener("click", (event) => {
  if (event.target.id === "repairModal") closeDialog("repairModal");
  const download = event.target.closest("[data-download-media]");
  if (download) downloadMedia(download.dataset.downloadMedia, download.dataset.filename).catch((error) => toast(error.message));
  const open = event.target.closest("[data-open-thread]");
  if (open) {
    closeDialog("repairModal");
    openThreadFromComplaint(open.dataset.openThread, open.dataset.threadScope).catch((error) => toast(error.message));
  }
});
$("repairModal").addEventListener("submit", async (event) => {
  const createForm = event.target.closest("#repairCreateForm");
  const editForm = event.target.closest("#repairEditForm");
  if (!createForm && !editForm) return;
  event.preventDefault();
  try {
    if (createForm) {
      const mediaIds = [...createForm.querySelectorAll('input[name="mediaIds"]:checked')].map((input) => input.value);
      await api("/api/threads/" + encodeURIComponent(state.selectedId) + "/repair", {
        method: "POST",
        body: JSON.stringify({
          description: createForm.description.value.trim(),
          customerText: createForm.customerText.value.trim(),
          address: createForm.address.value.trim(),
          unit: createForm.unit.value.trim(),
          caseKind: createForm.caseKind.value,
          mediaIds,
          by: agentName()
        })
      });
      closeDialog("repairModal");
      toast("已建立修繕紀錄");
      await openThread(state.selectedId, false);
      await pollNotifications();
      return;
    }
    const id = editForm.dataset.id;
    await api("/api/repairs/" + encodeURIComponent(id), {
      method: "POST",
      body: JSON.stringify({
        description: editForm.description.value.trim(),
        address: editForm.address.value.trim(),
        unit: editForm.unit.value.trim(),
        caseKind: editForm.caseKind.value,
        status: editForm.status.value,
        subsidyCaseNo: editForm.subsidyCaseNo.value.trim(),
        note: editForm.note.value.trim(),
        by: agentName()
      })
    });
    const file = $("repairAttachFile")?.files?.[0];
    if (file) {
      await api("/api/repairs/" + encodeURIComponent(id) + "/attachments", {
        method: "POST",
        body: JSON.stringify({
          kind: $("repairAttachKind").value,
          filename: file.name,
          contentType: file.type,
          data: await fileToBase64(file)
        })
      });
    }
    toast("修繕紀錄已更新");
    await loadRepairs();
    openRepairModal(id);
    await pollNotifications();
  } catch (error) {
    toast(error.message);
  }
});
$("reloadNotifications").addEventListener("click", () => loadNotifications());
$("readAllNotifications").addEventListener("click", async () => {
  try {
    await api("/api/notifications/read-all", { method: "POST", body: "{}" });
    await loadNotifications();
    toast("通知已全部標成已讀");
  } catch (error) {
    toast(error.message);
  }
});
$("clearReadNotifications")?.addEventListener("click", async () => {
  if (!isAdmin()) return;
  if (!confirm("確定要清除所有已讀通知嗎？")) return;
  try {
    const result = await api("/api/notifications/clear-read", { method: "POST", body: "{}" });
    await loadNotifications();
    toast(result.deleted ? "已清除 " + result.deleted + " 則已讀通知" : "目前沒有已讀通知");
  } catch (error) {
    toast(error.message);
  }
});
$("notificationsList").addEventListener("click", async (event) => {
  const remove = event.target.closest("[data-notify-delete]");
  if (remove) {
    if (!isAdmin()) return;
    if (!confirm("確定要刪除這則通知嗎？")) return;
    try {
      await api("/api/notifications/" + encodeURIComponent(remove.dataset.notifyDelete) + "/delete", { method: "POST", body: "{}" });
      await loadNotifications();
      toast("通知已刪除");
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  const read = event.target.closest("[data-read-notify]");
  if (read) {
    try {
      await api("/api/notifications/" + encodeURIComponent(read.dataset.readNotify) + "/read", { method: "POST", body: "{}" });
      await loadNotifications();
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  const repair = event.target.closest("[data-open-repair]");
  if (repair) {
    const item = state.notifications.find((row) => row.repairId === repair.dataset.openRepair);
    if (item && !item.read) {
      api("/api/notifications/" + encodeURIComponent(item.id) + "/read", { method: "POST", body: "{}" }).catch(() => {});
    }
    openRepairRecord(repair.dataset.openRepair).catch((error) => toast(error.message));
    return;
  }
  const thread = event.target.closest("[data-open-thread]");
  if (thread) openThreadFromComplaint(thread.dataset.openThread).catch((error) => toast(error.message));
});

const RENEWAL_STATUS_LABEL = {
  pending: "待確認",
  confirmed: "已確認",
  calling: "撥打中",
  done: "已完成",
  failed: "失敗",
  skipped: "已略過"
};

function renewalsVisible() {
  return !$("renewalsPage").hidden;
}

function renewalsCalling() {
  return (state.renewals || []).some((item) => item.status === "calling" || item.status === "confirmed");
}

function renewalStatusClass(status) {
  if (status === "done") return "b-green";
  if (status === "failed") return "b-red";
  if (status === "calling" || status === "confirmed") return "b-orange";
  if (status === "skipped") return "b-gray";
  return "b-orange";
}

function renewalResultBadge(item) {
  if (item.status === "failed") return "未接通";
  const intent = String(item.renewalIntent || "").trim();
  const text = intent.toLowerCase();
  if (!intent) return "";
  if (["要續約", "續約", "yes", "renew"].includes(intent) || text.includes("要續") || text === "yes") return "要續約";
  if (["不續約", "不續", "no"].includes(intent) || text.includes("不續")) return "不續約";
  if (intent.includes("考慮") || text.includes("consider")) return "考慮中";
  if (intent.includes("非本人") || intent.includes("不是本人") || text.includes("wrong")) return "非本人";
  if (intent.includes("再撥") || intent.includes("稍後") || text.includes("callback")) return "稍後再撥";
  if (intent.includes("未接通")) return "未接通";
  return intent;
}

function renewalResultClass(label) {
  if (label === "要續約") return "b-green";
  if (label === "不續約" || label === "未接通") return "b-red";
  if (label === "考慮中" || label === "稍後再撥") return "b-orange";
  return "b-gray";
}

function fillRenewalFilters(months) {
  const monthSelect = $("renewalMonth");
  const countySelect = $("renewalCounty");
  const currentMonth = state.renewalMonth;
  const currentCounty = state.renewalCounty;
  const monthValues = [...new Set([...(months || []), currentMonth].filter(Boolean))].sort();
  monthSelect.innerHTML = '<option value="">全部月份</option>' + monthValues.map((month) =>
    `<option value="${esc(month)}"${month === currentMonth ? " selected" : ""}>${esc(month)}</option>`
  ).join("");
  const counties = state.roster.counties || [];
  countySelect.innerHTML = '<option value="">全部縣市</option>' + counties.map((county) =>
    `<option value="${esc(county)}"${county === currentCounty ? " selected" : ""}>${esc(county)}</option>`
  ).join("");
}

async function loadRenewals(options = {}) {
  const box = $("renewalsBoard");
  const params = new URLSearchParams();
  if (state.renewalStatus) params.set("status", state.renewalStatus);
  if (state.renewalMonth) params.set("month", state.renewalMonth);
  if (state.renewalCounty) params.set("county", state.renewalCounty);
  try {
    const data = await api("/api/renewals?" + params.toString());
    state.renewals = data.renewals || [];
    fillRenewalFilters(data.months || []);
    renderRenewals();
  } catch (error) {
    if (!options.quiet) box.innerHTML = '<div class="accounts-empty">' + esc(error.message) + "</div>";
  }
}

function renewalCanCall(item) {
  return item.status === "pending" || item.status === "failed";
}

function renewalSelectable(item) {
  if (item.status === "calling") return false;
  return renewalCanCall(item) || isAdmin();
}

function renewalFailLabel(reason) {
  return {
    "no-answer": "無人接聽",
    busy: "忙線中",
    voicemail: "語音信箱"
  }[reason] || reason || "";
}

function renderRenewals() {
  const list = state.renewals || [];
  const box = $("renewalsBoard");
  $("renewalCountBadge").textContent = list.length + " 筆";
  const selected = [...state.renewalSelected].filter((id) => list.some((item) => item.id === id && (renewalCanCall(item) || (isAdmin() && item.status !== "calling"))));
  state.renewalSelected = new Set(selected);
  $("renewalBulkCall").disabled = ![...state.renewalSelected].some((id) => list.some((item) => item.id === id && renewalCanCall(item)));
  if ($("renewalBulkDelete")) {
    $("renewalBulkDelete").hidden = !isAdmin();
    $("renewalBulkDelete").disabled = ![...state.renewalSelected].some((id) => list.some((item) => item.id === id && item.status !== "calling"));
  }
  if (!list.length) {
    box.innerHTML = '<div class="accounts-empty"><div class="empty-icon">☎</div><strong>目前沒有續約名單</strong><div>公司系統串接後會自動帶入合約剩兩個月的名單；目前可手動新增或匯入 CSV</div></div>';
    return;
  }
  const rowsHtml = list.map((item) => renewalRowHtml(item)).join("");
  const cardsHtml = list.map((item) => renewalCardHtml(item)).join("");
  box.innerHTML = `<div class="account-table-wrap renewal-table-wrap"><table class="renewal-table"><thead><tr>
    <th></th><th>案件</th><th>對象</th><th>電話</th><th>地址</th><th>到期日</th><th>專員</th><th>狀態</th><th>結果</th><th>操作</th>
  </tr></thead><tbody>${rowsHtml}</tbody></table></div><div class="renewal-cards">${cardsHtml}</div>`;
}

function renewalRowHtml(item) {
  const result = renewalResultBadge(item);
  return `<tr data-id="${esc(item.id)}">
    <td>${renewalSelectable(item) ? `<input type="checkbox" data-renewal-select="${esc(item.id)}"${state.renewalSelected.has(item.id) ? " checked" : ""} aria-label="選取 ${esc(item.customerName)}">` : ""}</td>
    <td>${esc(item.caseId)}<small class="muted">${esc(item.role)}</small></td>
    <td>${esc(item.customerName)}</td>
    <td>${esc(item.phoneMasked || item.phone)}</td>
    <td class="wrap">${esc(item.propertyAddress || "—")}${item.county ? `<small class="muted">${esc(item.county)}</small>` : ""}</td>
    <td>${esc(item.leaseEndDate)}</td>
    <td>${esc(item.specialistName || "—")}</td>
    <td><span class="badge ${renewalStatusClass(item.status)}">${esc(RENEWAL_STATUS_LABEL[item.status] || item.status)}</span></td>
    <td>${result ? `<span class="badge ${renewalResultClass(result)}">${esc(result)}</span>` : "—"}<div class="renewal-summary">${esc(item.summary || renewalFailLabel(item.failReason) || "")}</div></td>
    <td><div class="renewal-actions">${renewalActionButtons(item)}</div></td>
  </tr>`;
}

function renewalCardHtml(item) {
  const result = renewalResultBadge(item);
  return `<article class="renewal-card" data-id="${esc(item.id)}">
    <div class="renewal-card-top">
      <div>
        ${renewalSelectable(item) ? `<input type="checkbox" data-renewal-select="${esc(item.id)}"${state.renewalSelected.has(item.id) ? " checked" : ""} aria-label="選取 ${esc(item.customerName)}">` : ""}
        <b>${esc(item.customerName)}</b>
        <div class="muted">${esc(item.role)} · ${esc(item.caseId)}</div>
      </div>
      <span class="badge ${renewalStatusClass(item.status)}">${esc(RENEWAL_STATUS_LABEL[item.status] || item.status)}</span>
    </div>
    <div>${esc(item.phoneMasked || "")} · 到期 ${esc(item.leaseEndDate)}</div>
    <div class="muted">${esc(item.propertyAddress || "—")} · ${esc(item.county || "")}</div>
    ${result ? `<span class="badge ${renewalResultClass(result)}">${esc(result)}</span>` : ""}
    <div class="renewal-summary">${esc(item.summary || renewalFailLabel(item.failReason) || "")}</div>
    <div class="renewal-actions">${renewalActionButtons(item)}</div>
  </article>`;
}

function renewalActionButtons(item) {
  const call = renewalCanCall(item)
    ? `<button class="btn primary btn-sm" type="button" data-renewal-call="${esc(item.id)}">確認撥打</button>`
    : "";
  const skip = item.status === "pending" || item.status === "failed"
    ? `<button class="btn ghost btn-sm" type="button" data-renewal-skip="${esc(item.id)}">略過</button>`
    : "";
  const edit = item.status !== "calling"
    ? `<button class="btn ghost btn-sm" type="button" data-renewal-edit="${esc(item.id)}">編輯</button>`
    : "";
  const remove = isAdmin() && item.status !== "calling"
    ? `<button class="btn ghost btn-sm btn-delete-record" type="button" data-renewal-delete="${esc(item.id)}">刪除</button>`
    : "";
  return call + skip + edit + remove;
}

function renewalFormHtml(item = {}) {
  const counties = state.roster.counties || [];
  return `<form class="repair-form" id="renewalEditForm" data-id="${esc(item.id || "")}">
    <label class="field">案件編號<input class="input" name="caseId" value="${esc(item.caseId || "")}" ${item.id ? "readonly" : "required"}></label>
    <label class="field">角色
      <select name="role" ${item.id ? "disabled" : ""}>
        <option ${item.role === "房東" ? "selected" : ""}>房東</option>
        <option ${item.role === "房客" || !item.role ? "selected" : ""}>房客</option>
      </select>
    </label>
    <label class="field">姓名<input class="input" name="customerName" value="${esc(item.customerName || "")}" required></label>
    <label class="field">電話<input class="input" name="phone" value="${esc(item.phone || "")}" required placeholder="09xxxxxxxx"></label>
    <label class="field">地址<input class="input" name="propertyAddress" value="${esc(item.propertyAddress || "")}"></label>
    <label class="field">縣市
      <select name="county">${["", ...counties].map((county) => `<option value="${esc(county)}" ${county === item.county ? "selected" : ""}>${esc(county || "未填")}</option>`).join("")}</select>
    </label>
    <label class="field">到期日<input class="input" name="leaseEndDate" type="date" value="${esc(item.leaseEndDate || "")}" required></label>
    <label class="field">負責專員<input class="input" name="specialistName" value="${esc(item.specialistName || "")}"></label>
    <label class="field">備註<textarea class="input" name="notes" rows="3">${esc(item.notes || "")}</textarea></label>
    <div class="detail-actions"><button class="btn primary" type="submit">${item.id ? "儲存" : "新增"}</button></div>
  </form>`;
}

function openRenewalAdd() {
  $("renewalModalTitle").textContent = "手動新增續約名單";
  $("renewalModalBody").innerHTML = renewalFormHtml();
  openDialog("renewalModal");
}

function openRenewalImport() {
  $("renewalModalTitle").textContent = "匯入 CSV";
  $("renewalModalBody").innerHTML = `<form id="renewalImportForm">
    <p>欄位：case_id, 角色, 姓名, 電話, 地址, 縣市, 到期日, 負責專員。相同案件編號加角色會略過，不會重複建立。</p>
    <label class="field">CSV 內容<textarea class="input" name="csv" rows="10" required placeholder="case_id,角色,姓名,電話,地址,縣市,到期日,負責專員"></textarea></label>
    <label class="field">或選擇檔案<input class="input" id="renewalCsvFile" type="file" accept=".csv,text/csv"></label>
    <div class="detail-actions"><button class="btn primary" type="submit">匯入</button></div>
  </form>`;
  openDialog("renewalModal");
}

function openRenewalEdit(id) {
  const item = state.renewals.find((row) => row.id === id);
  if (!item) return;
  $("renewalModalTitle").textContent = "編輯續約名單";
  $("renewalModalBody").innerHTML = renewalFormHtml(item);
  openDialog("renewalModal");
}

function openRenewalCallConfirm(ids) {
  const rows = ids.map((id) => state.renewals.find((item) => item.id === id)).filter(Boolean);
  if (!rows.length) return;
  $("renewalModalTitle").textContent = rows.length > 1 ? "確認批次撥打" : "確認撥打";
  $("renewalModalBody").innerHTML = `
    <p>請確認以下資料後再撥打。電話只會在您按下確認後送出，系統不會自動撥號。</p>
    <div class="renewal-confirm-list">${rows.map((item) => `
      <div class="renewal-confirm-item">
        <b>${esc(item.customerName)}</b>
        <div>電話 ${esc(item.phoneMasked || "")}</div>
        <div>到期日 ${esc(item.leaseEndDate)}</div>
      </div>`).join("")}</div>
    <div class="detail-actions">
      <button class="btn ghost" type="button" id="renewalCallCancel">取消</button>
      <button class="btn primary" type="button" id="renewalCallConfirm" data-ids="${esc(rows.map((item) => item.id).join(","))}">確認撥打</button>
    </div>`;
  openDialog("renewalModal");
}

$("reloadRenewals")?.addEventListener("click", () => loadRenewals());
$("openRenewalAdd")?.addEventListener("click", openRenewalAdd);
$("openRenewalImport")?.addEventListener("click", openRenewalImport);
$("renewalStatus")?.addEventListener("change", (event) => { state.renewalStatus = event.target.value; loadRenewals(); });
$("renewalMonth")?.addEventListener("change", (event) => { state.renewalMonth = event.target.value; loadRenewals(); });
$("renewalCounty")?.addEventListener("change", (event) => { state.renewalCounty = event.target.value; loadRenewals(); });
$("renewalBulkCall")?.addEventListener("click", () => openRenewalCallConfirm([...state.renewalSelected]));
$("renewalModalClose")?.addEventListener("click", () => closeDialog("renewalModal"));
$("renewalModal")?.addEventListener("click", (event) => {
  if (event.target.id === "renewalModal") closeDialog("renewalModal");
});
$("renewalsBoard")?.addEventListener("change", (event) => {
  const box = event.target.closest("[data-renewal-select]");
  if (!box) return;
  if (box.checked) state.renewalSelected.add(box.dataset.renewalSelect);
  else state.renewalSelected.delete(box.dataset.renewalSelect);
  $("renewalBulkCall").disabled = state.renewalSelected.size === 0;
});
$("renewalsBoard")?.addEventListener("click", async (event) => {
  const call = event.target.closest("[data-renewal-call]");
  if (call) {
    openRenewalCallConfirm([call.dataset.renewalCall]);
    return;
  }
  const skip = event.target.closest("[data-renewal-skip]");
  if (skip) {
    try {
      await api("/api/renewals/" + encodeURIComponent(skip.dataset.renewalSkip), { method: "PATCH", body: JSON.stringify({ skip: true }) });
      toast("已略過這筆名單");
      await loadRenewals();
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  const edit = event.target.closest("[data-renewal-edit]");
  if (edit) openRenewalEdit(edit.dataset.renewalEdit);
  const remove = event.target.closest("[data-renewal-delete]");
  if (remove) deleteRenewals([remove.dataset.renewalDelete]);
});

async function deleteRenewals(ids) {
  if (!isAdmin()) return;
  const unique = [...new Set((ids || []).filter(Boolean))];
  if (!unique.length) return;
  const message = unique.length > 1
    ? "確定要刪除所選的 " + unique.length + " 筆續約名單嗎？撥打中的列會保留。"
    : "確定要刪除這筆續約名單嗎？";
  if (!confirm(message)) return;
  try {
    if (unique.length === 1) {
      await api("/api/renewals/" + encodeURIComponent(unique[0]) + "/delete", { method: "POST", body: "{}" });
    } else {
      await api("/api/renewals/delete-bulk", { method: "POST", body: JSON.stringify({ ids: unique }) });
    }
    unique.forEach((id) => state.renewalSelected.delete(id));
    await loadRenewals();
    toast(unique.length > 1 ? "已刪除所選續約名單" : "續約名單已刪除");
  } catch (error) {
    toast(error.message);
  }
}

$("renewalBulkDelete")?.addEventListener("click", () => {
  const ids = [...state.renewalSelected].filter((id) => {
    const item = (state.renewals || []).find((row) => row.id === id);
    return item && item.status !== "calling";
  });
  deleteRenewals(ids);
});
$("renewalModalBody")?.addEventListener("click", async (event) => {
  if (event.target.id === "renewalCallCancel") {
    closeDialog("renewalModal");
    return;
  }
  if (event.target.id !== "renewalCallConfirm") return;
  const ids = String(event.target.dataset.ids || "").split(",").filter(Boolean);
  event.target.disabled = true;
  try {
    if (ids.length === 1) {
      await api("/api/renewals/" + encodeURIComponent(ids[0]) + "/call", { method: "POST", body: JSON.stringify({ confirm: true }) });
    } else {
      await api("/api/renewals/call-bulk", { method: "POST", body: JSON.stringify({ confirm: true, ids }) });
    }
    closeDialog("renewalModal");
    toast(ids.length > 1 ? "已送出批次撥打" : "已送出撥打");
    state.renewalSelected = new Set();
    await loadRenewals();
  } catch (error) {
    event.target.disabled = false;
    toast(error.message);
  }
});
$("renewalModalBody")?.addEventListener("change", async (event) => {
  if (event.target.id !== "renewalCsvFile") return;
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const text = await file.text();
  const area = $("renewalImportForm")?.querySelector("textarea[name=csv]");
  if (area) area.value = text;
});
$("renewalModalBody")?.addEventListener("submit", async (event) => {
  const addForm = event.target.closest("#renewalEditForm");
  const importForm = event.target.closest("#renewalImportForm");
  if (!addForm && !importForm) return;
  event.preventDefault();
  try {
    if (importForm) {
      const csv = importForm.csv.value;
      const result = await api("/api/renewals/import", { method: "POST", body: JSON.stringify({ csv }) });
      closeDialog("renewalModal");
      toast(`匯入完成：新增 ${result.created || 0}、略過 ${result.skipped || 0}`);
      await loadRenewals();
      return;
    }
    const payload = {
      caseId: addForm.caseId.value,
      role: addForm.role.value,
      customerName: addForm.customerName.value,
      phone: addForm.phone.value,
      propertyAddress: addForm.propertyAddress.value,
      county: addForm.county.value,
      leaseEndDate: addForm.leaseEndDate.value,
      specialistName: addForm.specialistName.value,
      notes: addForm.notes.value
    };
    if (addForm.dataset.id) {
      await api("/api/renewals/" + encodeURIComponent(addForm.dataset.id), { method: "PATCH", body: JSON.stringify(payload) });
      toast("續約名單已更新");
    } else {
      await api("/api/renewals", { method: "POST", body: JSON.stringify(payload) });
      toast("已新增續約名單");
    }
    closeDialog("renewalModal");
    await loadRenewals();
  } catch (error) {
    toast(error.message);
  }
});
