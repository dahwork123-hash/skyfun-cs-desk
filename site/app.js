const state = {
  token: localStorage.getItem("csToken") || "",
  api: localStorage.getItem("csApi") || "",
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
  sending: false
};

const $ = (id) => document.getElementById(id);

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]));
}

function toast(text) {
  const node = $("toast");
  node.textContent = text;
  node.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove("show"), 2800);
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
  $("loginError").textContent = message;
}

function showApp() {
  $("login").hidden = true;
  $("app").hidden = false;
}

function formatWait(from) {
  const seconds = Math.max(0, Math.floor((Date.now() - from) / 1000));
  return `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, "0")} 秒`;
}

function clock(at) {
  return new Date(at).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function visual(thread) {
  if (thread.status === "ai") return { cls: "status-ai", label: "AI 問答中", wait: "" };
  if (thread.status === "normal") return { cls: "status-archive", label: "普通狀態", wait: "" };
  if (thread.accepted) return { cls: "status-green", label: "已由專人接手", wait: "wait-green" };
  const seconds = thread.queuedAt ? (Date.now() - thread.queuedAt) / 1000 : 0;
  if (seconds >= 300) return { cls: "status-red", label: "尚未接手", wait: "wait-red" };
  if (seconds >= 180) return { cls: "status-yellow", label: "再次提醒", wait: "wait-yellow" };
  return { cls: "status-normal", label: "等待接案", wait: "" };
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
  $("scopeLabel").textContent = state.scope;
  const ready = state.flags.line && state.flags.grok;
  $("liveBadge").textContent = ready ? "官方帳號與 Grok Bot 已接上" : "接線尚未完成";
  $("linkDot").classList.toggle("on", Boolean(state.flags.line));
  $("seedBtn").hidden = !state.flags.demo;
}

let listSignature = "";
function renderList() {
  const list = visibleThreads();
  const nextSignature = list.map((thread) => `${thread.id}:${thread.updatedAt}:${thread.unread}:${thread.status}:${thread.accepted}:${thread.lastText}:${state.selectedId === thread.id}`).join("|");
  if (nextSignature === listSignature) return;
  listSignature = nextSignature;
  $("list").innerHTML = list.length ? list.map((thread) => {
    const look = visual(thread);
    const wait = thread.status === "human" && thread.queuedAt
      ? `<span>本次等待：<b class="wait-time ${look.wait}" data-queued="${thread.queuedAt}">${formatWait(thread.queuedAt)}</b></span>`
      : `<span>最後訊息：<b>${clock(thread.lastAt)}</b></span>`;
    return `<article class="message-item ${look.cls} ${thread.id === state.selectedId ? "is-selected" : ""}" data-id="${esc(thread.id)}" role="button" tabindex="0" aria-label="${esc(thread.displayName)}">
      <div class="message-item-top"><div><div class="message-item-title">${esc(thread.displayName)}${thread.unread ? " ●" : ""}</div><span class="badge">${esc(thread.region)} · ${esc(thread.audience)}</span></div><span class="badge">${look.label}</span></div>
      <div class="message-snippet">${esc(thread.lastText || "尚無訊息")}</div>
      <div class="message-routing"><span>負責人員：<b>${esc(thread.assignee || "尚未指定")}</b></span>${wait}<span>未讀：<b>${thread.unread}</b></span><span>資料範圍：<b>${esc(thread.scope)}</b></span></div>
    </article>`;
  }).join("") : `<div class="message-list-empty"><div><div class="empty-icon">□</div><strong>這個分頁目前沒有對話</strong><div>官方帳號一有新訊息，就會出現在這裡。</div></div></div>`;
}

function renderChat() {
  const thread = state.detail?.thread;
  const box = $("messages");
  const draft = $("draft");
  const send = $("send");
  if (!thread) {
    $("chatTitle").textContent = "尚未選擇對話";
    $("chatMeta").textContent = "請先從左側選擇官方帳號的對話";
    $("chatStatus").textContent = "訊息中心";
    box.innerHTML = `<div class="message-chat-empty"><div><div class="empty-icon">◎</div><strong>尚未選擇對話</strong><div>選擇左側訊息後，這裡會顯示完整聊天紀錄。</div></div></div>`;
    draft.disabled = true;
    send.disabled = true;
    renderDetail(null);
    return;
  }
  const look = visual(thread);
  $("chatTitle").textContent = `${thread.displayName}｜${thread.region}`;
  $("chatMeta").textContent = thread.assignee ? `負責人員：${thread.assignee}` : "公司回覆會從這裡送到官方帳號";
  $("chatStatus").textContent = look.label;
  const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
  const messages = (state.detail.messages || []).map((message) => {
    if (message.role === "system") return `<div class="system-note">${esc(message.text)}</div>`;
    const mine = message.role === "agent" || message.role === "ai";
    const who = message.role === "ai" ? "ai" : mine ? "me" : "";
    const time = `<span class="line-time">${esc(message.sender || "")} ${clock(message.at)}</span>`;
    const bubble = `<div class="line-bubble">${esc(message.text)}</div>`;
    return `<div class="line-row ${who}">${mine ? time + bubble : bubble + time}</div>`;
  }).join("");
  const suggestion = thread.suggestedReply
    ? `<div class="suggestion"><b>Grok Bot 草稿，尚未送出</b><p>${esc(thread.suggestedReply)}</p><button class="btn primary" id="useSuggestion" type="button">改由人工送出這則</button></div>`
    : "";
  box.innerHTML = `<div class="line-thread">${messages || `<div class="system-note">這段對話還沒有訊息</div>`}</div>${suggestion}`;
  if (stick) box.scrollTop = box.scrollHeight;
  draft.disabled = false;
  draft.placeholder = `回覆${thread.displayName}，這則訊息會送到官方帳號`;
  send.disabled = state.sending;
  renderDetail(thread);
}

function renderDetail(thread) {
  if (!thread) {
    $("detail").innerHTML = `
      <div class="card"><div class="section-title"><h3>媒合與合約資訊</h3></div><div class="message-list-empty"><div><div class="empty-icon">□</div><strong>尚未選擇對話</strong></div></div></div>
      <div class="card"><div class="section-title"><h3>客戶與案件資訊</h3></div><div class="message-detail-block">選擇對話後，可在此調整區域、身分與資料範圍。</div></div>
      <div class="card"><div class="section-title"><h3>標籤與推播控制</h3></div><div class="message-detail-block">公司端回覆官方帳號一律透過這個客服平台，不會另外從 LINE 後台發送。</div></div>`;
    return;
  }
  const id = esc(thread.id);
  $("detail").innerHTML = `
    <div class="card"><div class="section-title"><h3>媒合與合約資訊</h3></div>
      <dl class="kv"><dt>顯示名稱</dt><dd>${esc(thread.displayName)}</dd><dt>官方帳號</dt><dd>${thread.id.startsWith("U") ? `LINE 好友 ${esc(thread.id.slice(-4))}` : "測試進線"}</dd><dt>媒合編號</dt><dd>尚未綁定</dd><dt>合約狀態</dt><dd>尚未帶入 CRM</dd></dl>
    </div>
    <div class="card"><div class="section-title"><h3>客戶與案件資訊</h3><span class="badge">${esc(visual(thread).label)}</span></div>
      <div class="stack">
        <label>服務區域<select data-meta="region">${["未分區", "北區", "中區", "南區"].map((item) => `<option ${item === thread.region ? "selected" : ""}>${item}</option>`).join("")}</select></label>
        <label>身分<select data-meta="audience">${["未綁定", "房東", "房客", "新客戶"].map((item) => `<option ${item === thread.audience ? "selected" : ""}>${item}</option>`).join("")}</select></label>
        <label>資料範圍<select data-meta="scope">${["公司件", "業務件"].map((item) => `<option ${item === thread.scope ? "selected" : ""}>${item}</option>`).join("")}</select></label>
      </div>
    </div>
    <div class="card"><div class="section-title"><h3>標籤與推播控制</h3></div>
      <div class="message-detail-block">回覆只會從這個平台送到官方帳號。接手後 Grok Bot 會停止自動回覆。</div>
      <div class="stack">
        <button class="btn primary" id="takeover" type="button" ${thread.accepted ? "disabled" : ""}>立即接手</button>
        <button class="btn" id="release" type="button">交回 Grok Bot</button>
        <button class="btn" id="normal" type="button">標成一般對話</button>
      </div>
    </div>`;
  $("detail").dataset.threadId = id;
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
  renderCounts();
  renderList();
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
  const flag = (ok, text) => `<div class="check"><b>${ok ? "已完成" : "尚未設定"} · ${text}</b></div>`;
  return `
    ${flag(state.flags.line, "LINE Channel secret 與 access token")}
    ${flag(state.flags.grok, "Grok Bot webhook、授權與 callback secret")}
    <div class="check"><b>官方帳號 Webhook URL</b><input class="copy" readonly value="${esc(state.webhookUrl)}"></div>
    <div class="check"><b>請在 LINE Developers 貼上這個網址並打開 Use webhook。到官方帳號後台關閉自動回應，公司同仁改由這個平台回覆。</b></div>
    <div class="check"><b>Grok Bot 例行任務請保存同一組 GROK_CALLBACK_SECRET，收到 webhook 後把回覆 POST 回上面的網址加上 /api/grok/reply。不要自己呼叫 LINE。</b></div>
    <button class="btn" id="logout" type="button">登出</button>`;
}

function tick() {
  document.querySelectorAll("[data-queued]").forEach((node) => {
    node.textContent = formatWait(Number(node.dataset.queued));
  });
}

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  state.api = $("apiBase").value.trim().replace(/\/$/, "");
  localStorage.setItem("csApi", state.api);
  $("loginError").textContent = "登入中…";
  try {
    const data = await api("/api/login", { method: "POST", body: JSON.stringify({ password: $("password").value }) });
    state.token = data.token;
    localStorage.setItem("csToken", state.token);
    $("password").value = "";
    showApp();
    await refresh();
    renderChat();
  } catch (error) {
    $("loginError").textContent = error.message;
  }
});

$("nav").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  document.querySelectorAll(".nav button").forEach((item) => item.classList.toggle("active", item === button));
  const messages = button.dataset.page === "messages";
  $("messagesPage").hidden = !messages;
  $("otherPage").hidden = messages;
  $("otherTitle").textContent = button.textContent.trim();
  $("sidebar").classList.remove("open");
});

document.querySelectorAll(".scope-switch button").forEach((button) => {
  button.addEventListener("click", async () => {
    state.scope = button.dataset.scope;
    document.querySelectorAll(".scope-switch button").forEach((item) => item.classList.toggle("active", item === button));
    state.selectedId = "";
    state.detail = null;
    renderChat();
    await refresh();
  });
});

document.querySelectorAll(".message-status-switch button").forEach((button) => {
  button.addEventListener("click", () => {
    state.status = button.dataset.status;
    document.querySelectorAll(".message-status-switch button").forEach((item) => item.classList.toggle("active", item === button));
    const copy = {
      human: "需要人工接手的官方帳號對話。回覆會從這裡送出。",
      ai: "Grok Bot 正在回覆的對話。接手後 AI 會停止。",
      normal: "已標成一般狀態的對話，AI 與轉人工都先停止。"
    };
    $("subtitle").textContent = copy[state.status];
    if (state.detail?.thread && state.detail.thread.status !== state.status) {
      state.selectedId = "";
      state.detail = null;
      renderChat();
    }
    renderList();
  });
});

$("search").addEventListener("input", (event) => { state.query = event.target.value; renderList(); });
$("region").addEventListener("change", (event) => { state.region = event.target.value; renderList(); });
$("sort").addEventListener("change", (event) => { state.sort = event.target.value; renderList(); });
$("list").addEventListener("click", (event) => {
  const item = event.target.closest(".message-item");
  if (item) openThread(item.dataset.id, true).catch((error) => toast(error.message));
});
$("back").addEventListener("click", () => $("split").classList.remove("chat-open"));
$("hamburger").addEventListener("click", () => $("sidebar").classList.toggle("open"));
$("backToMessages").addEventListener("click", () => $("nav").querySelector('[data-page="messages"]').click());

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
  if (event.key === "Enter" && !event.shiftKey) {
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
  $("modal").hidden = false;
});
$("closeModal").addEventListener("click", () => { $("modal").hidden = true; });
$("modal").addEventListener("click", (event) => { if (event.target.id === "modal") $("modal").hidden = true; });
$("modal").addEventListener("click", (event) => {
  if (event.target.id === "logout") {
    api("/api/logout", { method: "POST", body: "{}" }).catch(() => {});
    state.token = "";
    localStorage.removeItem("csToken");
    $("modal").hidden = true;
    showLogin();
  }
});

$("agentName").addEventListener("change", () => localStorage.setItem("csAgent", agentName()));
$("agentName").value = localStorage.getItem("csAgent") || "客服";
$("avatar").textContent = agentName().slice(0, 1);
$("agentName").addEventListener("input", () => { $("avatar").textContent = agentName().slice(0, 1) || "客"; });

$("apiBase").value = state.api;
setInterval(tick, 1000);
setInterval(() => { if (state.token) refresh().catch(() => {}); }, 3000);

if (state.token && state.api) {
  showApp();
  refresh().then(renderChat).catch((error) => showLogin(error.message));
} else {
  showLogin();
}
