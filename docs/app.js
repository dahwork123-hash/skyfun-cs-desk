const state = {
  token: localStorage.getItem("csToken") || "",
  api: "https://skyfun-cs-desk.jeff54317.workers.dev",
  scope: "公司件",
  status: "human",
  region: "all",
  sort: "latest",
  query: "",
  threads: [],
  counts: { human: 0, ai: 0, normal: 0 },
  unread: {},
  flags: {},
  webhookUrl: "",
  selectedId: "",
  detail: null,
  sending: false,
  user: null,
  dashboardMonth: "",
  collectionFilter: "all",
  collectionQuery: "",
  collectionPageNo: 1,
  collectionMonth: "all",
  collectionFacets: { region: new Set(), status: new Set(), office: new Set(), city: new Set(), staff: new Set() },
  arrears: null,
  kb: null,
  kbInbox: null,
  kbQuery: "",
  kbCategory: "",
  kbStatus: "",
  kbView: "entries",
  kbPageNo: 1,
  kbMapQuery: "",
  kbMapCategory: ""
};

const $ = (id) => document.getElementById(id);

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]));
}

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
  if (!response.ok) throw new Error(data.error || "連線失敗");
  return data;
}

function showLogin(message = "") {
  $("login").hidden = false;
  $("app").hidden = true;
  $("loginError").hidden = !message;
  $("loginError").textContent = message;
}

function showApp() {
  $("login").hidden = true;
  $("app").hidden = false;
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
  if (state.user) {
    const name = state.user.displayName || state.user.username;
    $("agentName").value = name;
    const avatar = $("avatar");
    if (avatar) avatar.textContent = name.slice(0, 1) || "客";
  }
  if (!admin && !$("accountsPage").hidden) $("nav").querySelector('[data-page="messages"]').click();
}

const USER_STATUS = { pending: "待核准", approved: "已核准", disabled: "已停用" };

async function loadUsers() {
  const box = $("usersTable");
  try {
    const data = await api("/api/users");
    const users = data.users || [];
    if (!users.length) {
      box.innerHTML = `<div class="accounts-empty">目前沒有註冊的帳號</div>`;
      return;
    }
    box.innerHTML = `<table class="account-table"><thead><tr><th>帳號</th><th>姓名</th><th>狀態</th><th>註冊時間</th><th>操作</th></tr></thead><tbody>${users.map((u) => `<tr>
      <td>${esc(u.username)}</td><td>${esc(u.displayName || "—")}</td><td>${esc(USER_STATUS[u.status] || u.status)}</td>
      <td>${esc(new Date(u.createdAt).toLocaleString("zh-TW", { hour12: false }))}</td>
      <td><div class="row-actions">
        ${u.status !== "approved" ? `<button class="btn primary btn-sm" type="button" data-user="${esc(u.username)}" data-action="approve">核准</button>` : ""}
        ${u.status !== "disabled" ? `<button class="btn ghost btn-sm" type="button" data-user="${esc(u.username)}" data-action="disable">停用</button>` : ""}
        <button class="btn ghost btn-sm" type="button" data-user="${esc(u.username)}" data-action="delete">刪除</button>
      </div></td></tr>`).join("")}</tbody></table>`;
  } catch (error) {
    box.innerHTML = `<div class="accounts-empty">${esc(error.message)}</div>`;
  }
}

function formatWait(from) {
  const seconds = Math.max(0, Math.floor((Date.now() - from) / 1000));
  return `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, "0")} 秒`;
}

function clock(at) {
  return new Date(at).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function visual(thread) {
  if (thread.status === "ai") return { badge: "b-orange", item: "status-ai", wait: "", label: "AI 問答中" };
  if (thread.status === "normal") return { badge: "b-gray", item: "status-normal", wait: "", label: "普通狀態" };
  if (thread.accepted) return { badge: "b-green", item: "status-green", wait: "wait-green", label: "已由專人接手" };
  const seconds = thread.queuedAt ? (Date.now() - thread.queuedAt) / 1000 : 0;
  if (seconds >= 300) return { badge: "b-red", item: "status-red", wait: "wait-red", label: "尚未接手" };
  if (seconds >= 180) return { badge: "b-orange", item: "status-yellow", wait: "wait-yellow", label: "再次提醒" };
  return { badge: "b-gray", item: "status-normal", wait: "", label: "等待接案" };
}

function statusBadge(thread) {
  const look = visual(thread);
  return `<span class="badge ${look.badge}">${esc(look.label)}</span>`;
}

function subtitleCopy() {
  if (state.status === "human") {
    return state.scope === "業務件"
      ? "房東、房客與新客戶的業務件轉人工對話；由業務人員依區域分流回應"
      : "房東、房客與新客戶的公司件轉人工對話；所有客服皆可看到，並依區域分流回應";
  }
  if (state.status === "ai") return "目前查看正在由 Grok Bot 自動回答與引導的對話";
  return "目前查看沒有觸發 AI 問答或轉人工流程的一般聊天";
}

function visibleThreads() {
  const query = state.query.trim().toLowerCase();
  const list = state.threads.filter((thread) => {
    if (thread.status !== state.status) return false;
    if (state.region !== "all" && thread.region !== state.region) return false;
    if (!query) return true;
    return `${thread.displayName} ${thread.lastText} ${thread.audience}`.toLowerCase().includes(query);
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
  $("countNormal").textContent = state.counts.normal || 0;
  const company = state.unread["公司件"] || 0;
  const business = state.unread["業務件"] || 0;
  $("unreadCompany").hidden = !company;
  $("unreadBusiness").hidden = !business;
  $("unreadCompany").textContent = company;
  $("unreadBusiness").textContent = business;
  const ready = state.flags.line && state.flags.grok;
  const live = $("liveBadge");
  live.textContent = ready ? "官方帳號已接上" : "接線尚未完成";
  live.className = ready ? "badge b-green" : "badge b-orange";
  live.title = ready ? "官方帳號與 Grok Bot 已接上" : "接線尚未完成";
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
      return `${thread.id}:${thread.updatedAt}:${thread.complaintLevel || ""}:${thread.unread}:${thread.status}:${thread.accepted}:${thread.lastText}:${bucket}`;
    }).join("|")
  ].join("~");
  if (nextSignature === listSignature) return;
  listSignature = nextSignature;
  const emptyCopy = {
    human: "目前沒有轉人工中的對話",
    ai: "目前沒有 AI 問答中的對話",
    normal: "目前沒有普通狀態的對話"
  }[state.status];
  $("list").innerHTML = list.length ? list.map((thread) => {
    const look = visual(thread);
    const when = thread.status === "human" && thread.queuedAt
      ? `<b class="wait-time ${look.wait}" data-queued="${thread.queuedAt}">等待 ${formatWait(thread.queuedAt)}</b>`
      : `<b>${clock(thread.lastAt)}</b>`;
    return `<div class="message-item ${look.item}${thread.id === state.selectedId ? " is-selected" : ""}" data-id="${esc(thread.id)}" role="button" tabindex="0">
      <div class="message-item-top">
        <div>
          <div class="message-item-title">${esc(thread.displayName)}${thread.unread ? " · 未讀" : ""} ${levelBadge(thread.complaintLevel)}</div>
          <span class="badge b-gray">${esc(thread.region || "未分區")}</span>
        </div>
        <span class="badge ${look.badge}">${esc(look.label)}</span>
      </div>
      <div class="message-snippet">${esc(thread.lastText || "尚無訊息")}</div>
      <div class="message-routing">
        <span>負責人員：<b>${esc(thread.assignee || "尚未指定")}</b></span>
        <span>時間：${when}</span>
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
    $("chatTitle").textContent = "尚未選擇對話";
    $("chatMeta").textContent = "請先從左側選擇聊天";
    $("chatStatus").className = "badge b-gray";
    $("chatStatus").textContent = "訊息中心";
    $("deleteThread").hidden = true;
    box.innerHTML = `<div class="message-chat-empty"><div><div class="empty-icon">◎</div><strong>尚未選擇對話</strong><div>選擇左側訊息後，這裡會顯示完整聊天紀錄。</div></div></div>`;
    draft.placeholder = "尚未選擇對話";
    draft.disabled = true;
    send.disabled = true;
    renderDetail(null);
    return;
  }
  const look = visual(thread);
  $("chatTitle").innerHTML = `${esc(thread.displayName)}｜${esc(thread.region)} ${levelBadge(thread.complaintLevel)}`;
  $("chatMeta").textContent = thread.assignee ? `負責人員：${thread.assignee}` : "公司回覆會從這裡送到官方帳號";
  $("chatStatus").className = `badge ${look.badge}`;
  $("chatStatus").textContent = look.label;
  $("deleteThread").hidden = state.user?.role !== "admin";
  const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
  const messages = (state.detail.messages || []).map((message) => {
    if (message.role === "system") return `<div class="system-line">${esc(message.text)}</div>`;
    const mine = message.role === "agent" || message.role === "ai";
    const who = message.role === "ai" ? "Grok Bot" : message.sender || (mine ? "客服" : thread.displayName);
    return `<div class="bubble-row${mine ? " me" : ""}"><div class="bubble">${esc(message.text)}</div><span class="bubble-meta">${esc(who)} · ${clock(message.at)}</span></div>`;
  }).join("");
  const suggestion = thread.suggestedReply
    ? `<article class="suggestion"><b>Grok Bot 草稿</b><p>${esc(thread.suggestedReply)}</p><button class="btn primary" id="useSuggestion" type="button">改由人工送出這則</button></article>`
    : "";
  box.innerHTML = `<div class="thread">${messages || `<div class="system-line">這段對話還沒有訊息</div>`}</div>${suggestion}`;
  if (stick) box.scrollTop = box.scrollHeight;
  draft.disabled = false;
  draft.placeholder = `回覆${thread.displayName}，這則訊息會送到官方帳號`;
  send.disabled = state.sending;
  renderDetail(thread);
}

function renderDetail(thread) {
  if (!thread) {
    $("detail").innerHTML = `
      <div class="card contract-info-card"><div class="section-title"><h3>媒合與合約資訊</h3></div><div class="message-detail-block">選擇對話後，這裡會帶出名稱與進線來源。</div></div>
      <div class="card"><div class="section-title"><h3>客戶與案件資訊</h3></div><div class="message-list-empty" style="min-height:140px"><div><div class="empty-icon">□</div><strong>尚未選擇對話</strong></div></div></div>
      <div class="card"><div class="section-title"><h3>標籤與推播控制</h3></div><div class="message-detail-block">公司端回覆官方帳號一律透過這個客服平台。接手後 Grok Bot 會停止自動回覆。</div></div>`;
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
      <div class="section-title"><h3>客戶與案件資訊</h3>${statusBadge(thread)}</div>
      <div class="detail-fields">
        <label class="field">服務區域<select data-meta="region">${options(["未分區", "北區", "中區", "南區"], thread.region)}</select></label>
        <label class="field">身分<select data-meta="audience">${options(["未綁定", "房東", "房客", "新客戶"], thread.audience)}</select></label>
        <label class="field">資料範圍<select data-meta="scope">${options(["公司件", "業務件"], thread.scope)}</select></label>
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
      <div class="section-title"><h3>標籤與推播控制</h3></div>
      <div class="message-detail-block">回覆只會從這個平台送到官方帳號。接手後 Grok Bot 會停止自動回覆。</div>
      <div class="detail-actions">
        <button class="btn ghost" id="normal" type="button">標成一般對話</button>
        <button class="btn ghost" id="release" type="button">交回 Grok Bot</button>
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
  const humanRows = rows.filter((thread) => thread.status === "human");
  const normalRows = rows.filter((thread) => thread.status === "normal");
  const pending = humanRows.filter((thread) => !thread.accepted).length;
  const working = humanRows.filter((thread) => thread.accepted).length;
  const humanDone = normalRows.filter((thread) => thread.assignee).length;
  const human = pending + working + humanDone;
  const aiAsking = rows.filter((thread) => thread.status === "ai").length;
  const aiDone = normalRows.filter((thread) => !thread.assignee).length;
  const ai = aiAsking + aiDone;
  const total = rows.length;
  const humanPercent = total ? Math.round((human / total) * 100) : 0;
  const aiPercent = total ? 100 - humanPercent : 0;
  const intakeRows = rows.filter((thread) => thread.audience === "房東" || thread.audience === "房客");
  const name = agentName();
  const mine = rows.filter((thread) => (thread.assignee || "").replace(/\s/g, "") === name.replace(/\s/g, ""));
  const landlord = mine.filter((thread) => thread.audience === "房東").length;
  const tenant = mine.filter((thread) => thread.audience === "房客").length;
  const region = mine.find((thread) => thread.region)?.region || "未分區";
  const role = state.user?.role === "admin" ? "系統管理者" : "客服部";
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
    $("subtitle").textContent = subtitleCopy();
    if (state.detail?.thread && state.detail.thread.status !== state.status) {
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
    if (data.user) applyUser(data.user);
    renderCounts();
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
  state.detail = await api(`/api/threads/${encodeURIComponent(id)}`);
  await api(`/api/threads/${encodeURIComponent(id)}/read`, { method: "POST", body: "{}" });
  const listed = state.threads.find((thread) => thread.id === id);
  if (listed) listed.unread = 0;
  if (resetDraft) $("draft").value = "";
  renderList();
  renderChat();
  if (window.innerWidth <= 780) $("split").classList.add("chat-open");
}

async function act(path, body) {
  await api(path, { method: "POST", body: JSON.stringify(body || {}) });
  await refresh();
  if (state.selectedId) await openThread(state.selectedId, false);
}

function settingsHtml() {
  const flag = (ok, text) => `<p class="flag-line"><span class="badge ${ok ? "b-green" : "b-orange"}">${ok ? "已完成" : "尚未設定"}</span> ${esc(text)}</p>`;
  return `
    ${flag(state.flags.line, "LINE Channel secret 與 access token")}
    ${flag(state.flags.grok, "Grok Bot webhook、授權與 callback secret")}
    <label class="field">官方帳號 Webhook URL
      <input class="input" readonly value="${esc(state.webhookUrl)}">
    </label>
    <p>請在 LINE Developers 貼上這個網址並打開 Use webhook。到官方帳號後台關閉自動回應，公司同仁改由這個平台回覆。</p>
    <p>Grok Bot 例行任務請保存同一組 GROK_CALLBACK_SECRET，收到 webhook 後把回覆 POST 到平台的 /api/grok/reply。不要自己呼叫 LINE。</p>
    <button class="btn ghost" id="logout" type="button">登出</button>`;
}

function tick() {
  document.querySelectorAll("[data-queued]").forEach((node) => {
    node.textContent = `等待 ${formatWait(Number(node.dataset.queued))}`;
  });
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
    await refresh();
    renderChat();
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

$("reloadUsers").addEventListener("click", () => loadUsers());
$("usersTable").addEventListener("click", async (event) => {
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

async function loadArrears() {
  if (state.arrears) return state.arrears;
  const response = await fetch("data/arrears.json");
  if (!response.ok) throw new Error("催收資料載入失敗");
  state.arrears = await response.json();
  return state.arrears;
}

function renderCollection() {
  const box = $("collectionBody");
  if (!state.arrears) {
    box.innerHTML = `<tr><td colspan="12">催收資料載入中…</td></tr>`;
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
  $("collectionSummary").textContent = `共 ${visible.length} 筆・星鴻呆帳截至 ${state.arrears.asOf || "—"}`;
  $("collectionCount").textContent = `${open.length} 件未完成`;
  $("collectionSub").textContent = `星鴻呆帳截至 ${state.arrears.asOf || "—"}。案件、欠款與備註來自催收看板。`;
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
      <dt>電話</dt><dd>${row.phone ? `<a href="tel:${esc(row.phone)}">${esc(row.phone)}</a>` : "—"}</dd>
      <dt>地址</dt><dd>${esc(row.address || "—")}</dd>
      <dt>合約期間</dt><dd>${esc(row.leaseStart || "—")} – ${esc(row.leaseEnd || "—")}</dd>
      <dt>應收／實收</dt><dd>${money(row.receivable || row.rent)}／${money(row.paid)}</dd>
      <dt>欠款金額</dt><dd>${money(row.arrears)}</dd>
      <dt>欠租天數</dt><dd>${Number(row.days) || 0} 天・應收日 ${esc(row.dueDate || "—")}</dd>
      <dt>代管人員</dt><dd>${esc(row.staff || "—")}・${esc(row.office || row.region || "")}</dd>
    </dl><div class="collection-note-block">${esc(String(row.note || "沒有備註"))}</div>`;
  openDialog("caseModal");
}

const KB_PASS_KEY = "xinghong-kb.sessionPassword";
const KB_FILES = {
  kb: "https://dahwork123-hash.github.io/xinghong-kb/data/kb.enc.json",
  inbox: "https://dahwork123-hash.github.io/xinghong-kb/data/unanswered.enc.json"
};

function kbBytes(value) {
  const bin = atob(String(value).replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function decryptKb(blob, password) {
  if (!blob || blob.format !== "xinghong-kb-enc-v1" || blob.cipher !== "AES-GCM") throw new Error("資料格式不對，無法解開。");
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: kbBytes(blob.salt), iterations: Number(blob.iterations), hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: kbBytes(blob.iv) }, key, kbBytes(blob.ciphertext));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error("密碼不正確，請再試一次。");
  }
}

function kbRich(text) {
  const source = String(text || "");
  const re = /https?:\/\/[^\s<>"']+/g;
  let html = "";
  let last = 0;
  let match;
  while ((match = re.exec(source))) {
    html += esc(source.slice(last, match.index));
    const raw = match[0];
    const url = raw.replace(/[)）\]】.,，。；;]+$/g, "");
    html += `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`;
    if (url.length < raw.length) html += esc(raw.slice(url.length));
    last = match.index + raw.length;
  }
  return html + esc(source.slice(last));
}

function kbWhen(iso) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

function kbBadge(status) {
  const kind = status === "確認" || status === "已補進知識庫" ? "b-green" : status === "不用補" ? "b-gray" : "b-orange";
  return `<span class="badge ${kind}">${esc(status || "—")}</span>`;
}

function showKnowledgeLock(message = "") {
  $("knowledgeLock").hidden = false;
  $("knowledgeApp").hidden = true;
  $("knowledgeTools").hidden = true;
  $("knowledgeLockMsg").hidden = !message;
  $("knowledgeLockMsg").textContent = message;
}

async function unlockKnowledge(password) {
  const [kbFile, inboxFile] = await Promise.all([
    fetch(KB_FILES.kb, { cache: "no-store" }).then((response) => { if (!response.ok) throw new Error("知識庫檔案載入失敗"); return response.json(); }),
    fetch(KB_FILES.inbox, { cache: "no-store" }).then((response) => { if (!response.ok) throw new Error("未收錄問題載入失敗"); return response.json(); })
  ]);
  const kb = await decryptKb(kbFile, password);
  const inbox = await decryptKb(inboxFile, password);
  if (!kb || !Array.isArray(kb.entries) || !inbox || !Array.isArray(inbox.items)) throw new Error("資料格式不對，無法解開。");
  state.kb = kb;
  state.kbInbox = inbox;
  sessionStorage.setItem(KB_PASS_KEY, password);
  $("knowledgePassword").value = "";
  $("knowledgeSub").textContent = `星鴻知識庫・${kb.entries.length} 筆・更新 ${kbWhen(kb.meta?.updatedAt)}。這裡只閱讀，修改仍在知識庫完成。`;
  renderKnowledge();
}

async function openKnowledgePage() {
  if (state.kb) {
    renderKnowledge();
    return;
  }
  const saved = sessionStorage.getItem(KB_PASS_KEY) || "";
  if (!saved) {
    showKnowledgeLock();
    return;
  }
  $("knowledgeLockMsg").hidden = false;
  $("knowledgeLockMsg").textContent = "正在解開資料…";
  try {
    await unlockKnowledge(saved);
  } catch (error) {
    sessionStorage.removeItem(KB_PASS_KEY);
    showKnowledgeLock(error.message);
  }
}

function knowledgeEntries() {
  const needle = state.kbQuery.trim().toLowerCase().replace(/\s+/g, "");
  return [...state.kb.entries].sort((a, b) => {
    const left = Number(String(a.id || "").replace(/\D/g, "")) || Number.MAX_SAFE_INTEGER;
    const right = Number(String(b.id || "").replace(/\D/g, "")) || Number.MAX_SAFE_INTEGER;
    return left - right || String(a.id).localeCompare(String(b.id));
  }).filter((entry) => {
    if (state.kbCategory && entry.category !== state.kbCategory) return false;
    if (state.kbStatus && entry.status !== state.kbStatus) return false;
    if (!needle) return true;
    const hay = [entry.id, entry.question, entry.answer, entry.category, entry.sourceText, ...(entry.sources || [])].join("\n").toLowerCase().replace(/\s+/g, "");
    return hay.includes(needle);
  });
}

function renderKnowledge() {
  $("knowledgeLock").hidden = true;
  $("knowledgeApp").hidden = false;
  $("knowledgeTools").hidden = false;
  document.querySelectorAll("#knowledgeTabs button").forEach((button) => button.classList.toggle("active", button.dataset.kbView === state.kbView));
  $("knowledgeEntries").hidden = state.kbView !== "entries";
  $("knowledgeMap").hidden = state.kbView !== "map";
  $("knowledgeGuide").hidden = state.kbView !== "guide";
  $("knowledgeInbox").hidden = state.kbView !== "inbox";
  if (state.kbView === "map") ensureKnowledgeMap().catch((error) => { $("knowledgeMapCount").textContent = error.message; });
  else if (kbMapView) kbMapView.stop();
  const entries = state.kb.entries;
  const confirmed = entries.filter((entry) => entry.status === "確認").length;
  const pending = entries.filter((entry) => entry.status === "待確認").length;
  const categories = [];
  entries.forEach((entry) => { if (entry.category && !categories.includes(entry.category)) categories.push(entry.category); });
  $("knowledgeMetrics").innerHTML = [
    ["", "全部條目", entries.length, "問答"],
    ["確認", "確認", confirmed, "可直接引用"],
    ["待確認", "待確認", pending, "還要再核對"],
    ["cats", "分類", categories.length, "題庫分類"]
  ].map(([key, label, value, small]) => {
    const current = key !== "cats" && state.kbStatus === key && !state.kbCategory ? " is-current" : "";
    if (key === "cats") return `<div class="card simple-summary-card"><span>${label}</span><b>${value}</b><small>${small}</small></div>`;
    return `<button type="button" class="card simple-summary-card is-link${current}" data-kb-status="${key}"><span>${label}</span><b>${value}</b><small>${small}</small></button>`;
  }).join("");
  $("knowledgeCats").innerHTML = [`<button type="button" data-kb-category="" class="${state.kbCategory ? "" : "is-on"}">全部分類</button>`]
    .concat(categories.map((category) => `<button type="button" data-kb-category="${esc(category)}" class="${state.kbCategory === category ? "is-on" : ""}">${esc(category.replace(/^[一二三四五六七八九十]+、/, ""))}</button>`))
    .join("");
  const visible = knowledgeEntries();
  const pages = Math.max(1, Math.ceil(visible.length / 12));
  state.kbPageNo = Math.min(Math.max(1, state.kbPageNo), pages);
  const slice = visible.slice((state.kbPageNo - 1) * 12, state.kbPageNo * 12);
  $("knowledgeSummary").textContent = `符合 ${visible.length} 筆`;
  $("knowledgeList").innerHTML = slice.length ? slice.map((entry) => `<button type="button" class="kb-row" data-kb-id="${esc(entry.id)}">
      <span class="kb-row-top"><span><span class="kb-id">${esc(entry.id)}</span> <b>${esc(entry.question)}</b></span>${kbBadge(entry.status)}</span>
      <span class="kb-row-sub"><span class="badge b-gray">${esc(entry.category || "未分類")}</span><span class="kb-snippet">${esc(String(entry.answer || "").replace(/\s+/g, " ").slice(0, 88))}</span></span>
    </button>`).join("") : `<div class="accounts-empty">這個條件目前沒有知識庫問題</div>`;
  $("knowledgePager").innerHTML = `<span class="muted">第 ${state.kbPageNo} / ${pages} 頁</span>
    <button class="btn ghost" type="button" data-kb-step="-1" ${state.kbPageNo <= 1 ? "disabled" : ""}>上一頁</button>
    <button class="btn ghost" type="button" data-kb-step="1" ${state.kbPageNo >= pages ? "disabled" : ""}>下一頁</button>`;
  const preamble = state.kb.preamble || { sections: [] };
  $("knowledgeGuide").innerHTML = `<p class="kb-id">${esc(state.kb.meta?.org || "星鴻")}</p><h3>${esc(preamble.heading || "使用說明")}</h3><p>${esc(state.kb.meta?.title || "")}</p>${(preamble.sections || []).map((section) => `<section><h3>${esc(section.heading || "")}</h3><div class="kb-answer">${kbRich(section.body || "")}</div></section>`).join("")}`;
  const items = [...state.kbInbox.items].sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  $("knowledgeInboxSummary").textContent = `共 ${items.length} 筆・這裡只閱讀`;
  $("knowledgeInboxList").innerHTML = items.length ? items.map((item) => `<div class="kb-row">
      <span class="kb-row-top"><span><span class="kb-id">${esc(kbWhen(item.createdAt))}</span> <b>${esc(item.question)}</b></span>${kbBadge(item.status)}</span>
      ${item.note ? `<span class="kb-snippet">${esc(item.note)}</span>` : ""}
    </div>`).join("") : `<div class="accounts-empty">目前沒有未收錄問題</div>`;
}

function openKnowledgeEntry(id) {
  const entry = state.kb?.entries.find((item) => item.id === id);
  if (!entry) return;
  $("caseTitle").textContent = `${entry.id}｜${entry.question}`;
  $("caseBody").innerHTML = `<p class="muted">${esc(entry.category || "未分類")}・更新 ${esc(kbWhen(entry.updatedAt))}・${kbBadge(entry.status)}</p>
    <p>來源：${esc(entry.sourceText || (entry.sources || []).join("、") || "無")}</p>
    <div class="kb-answer">${kbRich(entry.answer || "")}</div>`;
  openDialog("caseModal");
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
  $("messagesPage").hidden = !messages;
  $("dashboardPage").hidden = !dashboard;
  $("collectionPage").hidden = !collection;
  $("knowledgePage").hidden = !knowledge;
  $("accountsPage").hidden = !accounts;
  $("complaintsPage").hidden = !complaints;
  $("otherPage").hidden = messages || accounts || complaints || dashboard || collection || knowledge;
  if (dashboard) renderDashboard();
  if (collection) loadArrears().then(renderCollection).catch((error) => { $("collectionBody").innerHTML = `<tr><td colspan="12">${esc(error.message)}</td></tr>`; });
  if (knowledge) openKnowledgePage().catch((error) => showKnowledgeLock(error.message));
  else if (kbMapView) kbMapView.stop();
  if (accounts) loadUsers();
  if (complaints) loadComplaints();
  if (!messages && !accounts && !complaints && !dashboard && !collection && !knowledge) {
    $("otherTitle").textContent = navLabel(item);
    $("otherSub").textContent = item.dataset.desc || "正式收發都在訊息中心。";
  }
  closeMobileNav();
});

$("scopeSwitch").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-scope]");
  if (!button || button.dataset.scope === state.scope) return;
  state.scope = button.dataset.scope;
  document.querySelectorAll("#scopeSwitch button").forEach((item) => item.classList.toggle("active", item === button));
  setScopeLabel(state.scope);
  $("subtitle").textContent = subtitleCopy();
  if (complaintsVisible()) loadComplaints();
  state.selectedId = "";
  state.detail = null;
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
  $("subtitle").textContent = subtitleCopy();
  if (state.detail?.thread && state.detail.thread.status !== state.status) {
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

$("composer").addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = $("draft").value.trim();
  if (!text || !state.selectedId || state.sending) return;
  state.sending = true;
  $("send").disabled = true;
  try {
    const result = await api(`/api/threads/${encodeURIComponent(state.selectedId)}/reply`, {
      method: "POST",
      body: JSON.stringify({ text, assignee: agentName() })
    });
    $("draft").value = "";
    await refresh();
    await openThread(state.selectedId, false);
    toast(result.mode === "demo" ? "已記入對話。目前是本地示範，尚未送到 LINE。" : "已送到官方帳號");
  } catch (error) {
    toast(error.message);
  } finally {
    state.sending = false;
    $("send").disabled = false;
  }
});

$("draft").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $("composer").requestSubmit();
  }
});

$("messages").addEventListener("click", async (event) => {
  if (event.target.id !== "useSuggestion" || !state.selectedId) return;
  try {
    await act(`/api/threads/${encodeURIComponent(state.selectedId)}/suggestion`, { assignee: agentName() });
    toast("草稿已送到官方帳號");
  } catch (error) {
    toast(error.message);
  }
});

$("detail").addEventListener("change", async (event) => {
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
  const path = { takeover: "takeover", release: "release", normal: "normal" }[event.target.id];
  if (!path) return;
  try {
    await act(`/api/threads/${encodeURIComponent(state.selectedId)}/${path}`, { assignee: agentName() });
    toast("對話狀態已更新");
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
  api("/api/logout", { method: "POST", body: "{}" }).catch(() => {});
  state.token = "";
  localStorage.removeItem("csToken");
  state.user = null;
  showAuthTab("login");
  closeDialog("settings");
  showLogin();
});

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
  const row = event.target.closest("[data-case]");
  if (row) openCollectionCase(row.dataset.case);
});
$("knowledgeLock").addEventListener("submit", async (event) => {
  event.preventDefault();
  const password = $("knowledgePassword").value.trim();
  if (!password) return;
  $("knowledgeUnlock").disabled = true;
  $("knowledgeLockMsg").hidden = false;
  $("knowledgeLockMsg").textContent = "正在解開資料…";
  try {
    await unlockKnowledge(password);
  } catch (error) {
    sessionStorage.removeItem(KB_PASS_KEY);
    showKnowledgeLock(error.message);
  } finally {
    $("knowledgeUnlock").disabled = false;
  }
});
let kbMapView = null;
const KB_MAP_SWATCHES = ["#f2c14e", "#e8a04a", "#fff1c9", "#7fd1c7", "#f0d78c", "#f6b38a", "#ffe7c2", "#9ad7cf", "#f8d27a", "#e7c4a8"];

function showKnowledgeMapDetail(detail) {
  const tip = $("knowledgeMapTip");
  if (!detail) {
    tip.hidden = true;
    return;
  }
  tip.hidden = false;
  $("knowledgeMapKicker").textContent = detail.kicker || "";
  $("knowledgeMapTitle").textContent = detail.title || "";
  $("knowledgeMapBody").textContent = detail.body || "";
  const open = $("knowledgeMapOpen");
  open.hidden = !detail.entryId;
  open.dataset.kbId = detail.entryId || "";
}

async function ensureKnowledgeMap() {
  if (!state.kb) return;
  if (!kbMapView) {
    const module = await import("https://dahwork123-hash.github.io/xinghong-kb/js/map3d.js");
    kbMapView = module.mountKnowledgeMap($("knowledgeMapCanvas"), { onDetail: showKnowledgeMapDetail });
  }
  const categories = [];
  state.kb.entries.forEach((entry) => { if (entry.category && !categories.includes(entry.category)) categories.push(entry.category); });
  const select = $("knowledgeMapCategory");
  if (document.activeElement !== select) {
    select.innerHTML = `<option value="">全部</option>${categories.map((category) => `<option value="${esc(category)}">${esc(category)}</option>`).join("")}`;
    select.value = state.kbMapCategory;
  }
  $("knowledgeMapLegend").innerHTML = `<h3>分類（點一下聚焦）</h3>${categories.map((category, index) => {
    const color = KB_MAP_SWATCHES[index % KB_MAP_SWATCHES.length];
    const count = state.kb.entries.filter((entry) => entry.category === category).length;
    return `<button type="button" data-map-category="${esc(category)}" class="${state.kbMapCategory === category ? "active" : ""}"><i style="background:${color};color:${color}"></i>${esc(category.replace(/^[一二三四五六七八九十]+、/, ""))}<span>${count}</span></button>`;
  }).join("")}<p>問答、分類和關鍵詞連在一起。點分類或搜尋會把其他點淡掉。</p>`;
  const signature = `${state.kb.meta?.updatedAt || ""}:${state.kb.entries.length}:${state.kb.entries.map((entry) => entry.id).join(",")}`;
  if (kbMapView.signature !== signature) {
    kbMapView.setEntries(state.kb.entries);
    kbMapView.signature = signature;
  }
  kbMapView.setFilter({ query: state.kbMapQuery, category: state.kbMapCategory });
  const stats = kbMapView.stats();
  $("knowledgeMapCount").textContent = `${stats.nodes} 節點・${stats.edges} 條關聯`;
  kbMapView.start();
}

$("knowledgeLockBtn").addEventListener("click", () => {
  state.kb = null;
  state.kbInbox = null;
  if (kbMapView) {
    kbMapView.dispose();
    kbMapView = null;
  }
  sessionStorage.removeItem(KB_PASS_KEY);
  showKnowledgeLock();
});
$("knowledgeTabs").addEventListener("click", (event) => {
  const button = event.target.closest("[data-kb-view]");
  if (!button || !state.kb) return;
  state.kbView = button.dataset.kbView;
  renderKnowledge();
});
$("knowledgeMetrics").addEventListener("click", (event) => {
  const card = event.target.closest("[data-kb-status]");
  if (!card) return;
  state.kbStatus = card.dataset.kbStatus;
  state.kbCategory = "";
  state.kbPageNo = 1;
  renderKnowledge();
});
$("knowledgeCats").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-kb-category]");
  if (!chip) return;
  state.kbCategory = chip.dataset.kbCategory;
  state.kbPageNo = 1;
  renderKnowledge();
});
$("knowledgeSearch").addEventListener("input", (event) => {
  state.kbQuery = event.target.value;
  state.kbPageNo = 1;
  if (state.kb) renderKnowledge();
});
$("knowledgePager").addEventListener("click", (event) => {
  const button = event.target.closest("[data-kb-step]");
  if (!button || button.disabled) return;
  state.kbPageNo += Number(button.dataset.kbStep);
  renderKnowledge();
});
$("knowledgeMapSearch").addEventListener("input", (event) => {
  state.kbMapQuery = event.target.value;
  if (state.kb && state.kbView === "map") ensureKnowledgeMap().catch((error) => { $("knowledgeMapCount").textContent = error.message; });
});
$("knowledgeMapCategory").addEventListener("change", (event) => {
  state.kbMapCategory = event.target.value;
  if (state.kb) ensureKnowledgeMap().catch((error) => { $("knowledgeMapCount").textContent = error.message; });
});
$("knowledgeMapLegend").addEventListener("click", (event) => {
  const button = event.target.closest("[data-map-category]");
  if (!button) return;
  state.kbMapCategory = state.kbMapCategory === button.dataset.mapCategory ? "" : button.dataset.mapCategory;
  ensureKnowledgeMap().catch((error) => { $("knowledgeMapCount").textContent = error.message; });
});
$("knowledgeMapReset").addEventListener("click", () => { if (kbMapView) kbMapView.resetView(); });
$("knowledgeMapOpen").addEventListener("click", () => {
  if ($("knowledgeMapOpen").dataset.kbId) openKnowledgeEntry($("knowledgeMapOpen").dataset.kbId);
});
$("knowledgeList").addEventListener("click", (event) => {
  const row = event.target.closest("[data-kb-id]");
  if (row) openKnowledgeEntry(row.dataset.kbId);
});
$("caseClose").addEventListener("click", () => closeDialog("caseModal"));
$("caseModal").addEventListener("click", (event) => {
  if (event.target.id === "caseModal") closeDialog("caseModal");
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

$("agentName").addEventListener("change", () => localStorage.setItem("csAgent", agentName()));
$("agentName").value = localStorage.getItem("csAgent") || "客服";

setInterval(tick, 1000);
setInterval(() => { if (state.token) refresh().catch(() => {}); }, 3000);
  setInterval(() => { if (state.token && complaintsVisible()) loadComplaints(); }, 15000);

if (state.token) {
  showApp();
  refresh().then(renderChat).catch((error) => showLogin(error.message));
} else {
  showLogin();
  renderList();
  renderChat();
}

// ---------- 客訴件紀錄 ----------
const COMPLAINT_LEVELS = ["S", "A", "B", "C"];
const COMPLAINT_STATUSES = ["待處理", "處理中", "已結案"];
state.complaints = [];
state.complaintCounts = {};
state.complaintLevel = "";
state.complaintStatus = "";
state.complaintsLoaded = false;

function levelBadge(level) {
  if (level !== "S" && level !== "A" && level !== "B" && level !== "C") return "";
  return '<span class="lv lv-' + level + '" title="客訴 ' + level + '級">' + level + "級</span>";
}

function dateTime(at) {
  if (!at) return "—";
  return new Date(at).toLocaleString("zh-TW", { hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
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

function renderComplaints() {
  const counts = state.complaintCounts || {};
  $("complaintOpenBadge").textContent = "未結案 " + (counts.open || 0) + " 件";
  $("complaintCounts").innerHTML = COMPLAINT_LEVELS.map((lv) =>
    '<button type="button" class="count-chip' + (state.complaintLevel === lv ? " active" : "") + '" data-level="' + lv + '">' + levelBadge(lv) + "<b>" + (counts[lv] || 0) + "</b></button>"
  ).join("");
  const list = state.complaints;
  const box = $("complaintsTable");
  if (!list.length) {
    box.innerHTML = '<div class="accounts-empty"><div class="empty-icon">□</div><strong>目前沒有符合條件的客訴紀錄</strong><div>AI 判斷客人訊息是客訴時，會自動分級並記錄在這裡。</div></div>';
    return;
  }
  box.innerHTML = '<table class="account-table complaint-table"><thead><tr>' +
    "<th>等級</th><th>類別</th><th>摘要</th><th>客戶</th><th>記入時間</th><th>回覆期限</th><th>需結案時間</th><th>狀態</th><th>負責人</th><th>操作</th>" +
    "</tr></thead><tbody>" + list.map((c) => {
      const summary = c.summary || c.customerText || "—";
      return '<tr data-id="' + esc(c.id) + '"' + (c.status === "已結案" ? ' class="is-closed"' : "") + ">" +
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
          '<button class="btn ghost btn-sm" type="button" data-open-thread="' + esc(c.threadId) + '" data-thread-scope="' + esc(c.scope) + '">開啟對話</button>' +
          '<button class="btn ghost btn-sm" type="button" data-complaint-edit="' + esc(c.id) + '">處理</button>' +
        "</div></td></tr>";
    }).join("") + "</tbody></table>";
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
  if (thread && thread.status !== state.status) {
    state.status = thread.status;
    document.querySelectorAll("#statusSwitch button").forEach((item) => item.classList.toggle("active", item.dataset.status === thread.status));
    $("subtitle").textContent = subtitleCopy();
    listSignature = "";
  }
  $("nav").querySelector('[data-page="messages"]').click();
  renderList();
  await openThread(threadId, true);
}

$("reloadComplaints").addEventListener("click", () => loadComplaints());
$("complaintLevel").addEventListener("change", (event) => { state.complaintLevel = event.target.value; loadComplaints(); });
$("complaintStatus").addEventListener("change", (event) => { state.complaintStatus = event.target.value; loadComplaints(); });
$("complaintCounts").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-level]");
  if (!chip) return;
  state.complaintLevel = state.complaintLevel === chip.dataset.level ? "" : chip.dataset.level;
  $("complaintLevel").value = state.complaintLevel;
  loadComplaints();
});
$("complaintsTable").addEventListener("change", async (event) => {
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
  const open = event.target.closest("[data-open-thread]");
  if (open) {
    openThreadFromComplaint(open.dataset.openThread, open.dataset.threadScope).catch((error) => toast(error.message));
    return;
  }
  const edit = event.target.closest("[data-complaint-edit]");
  if (edit) editComplaint(edit.dataset.complaintEdit);
});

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
  if (!confirm("確定要刪除這筆案件嗎？\n「" + thread.displayName + "」的對話紀錄和客訴紀錄都會一起刪除，無法復原。")) return;
  const button = $("deleteThread");
  button.disabled = true;
  try {
    await api(`/api/threads/${encodeURIComponent(thread.id)}/delete`, { method: "POST", body: "{}" });
    state.threads = state.threads.filter((item) => item.id !== thread.id);
    state.selectedId = "";
    state.detail = null;
    $("draft").value = "";
    listSignature = "";
    $("split").classList.remove("chat-open");
    renderList();
    renderChat();
    await refresh();
    if (complaintsVisible()) loadComplaints();
    toast("案件已刪除");
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
});
