export const NAV_IDS = [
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

export const NAV_ORDER_MAX = 30;

const NAV_ID_SET = new Set(NAV_IDS);

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

export function normalizeNavOrder(value) {
  if (!Array.isArray(value)) throw badRequest("選單順序必須是陣列");
  if (value.length > NAV_ORDER_MAX) throw badRequest("選單順序最多 30 項");
  const seen = new Set();
  const navOrder = [];
  for (const item of value) {
    if (typeof item !== "string" || !NAV_ID_SET.has(item)) {
      throw badRequest("選單順序含有未知項目");
    }
    if (seen.has(item)) throw badRequest("選單順序不可重複");
    seen.add(item);
    navOrder.push(item);
  }
  return navOrder;
}

export function normalizeMessageListCollapsed(value) {
  if (typeof value !== "boolean") throw badRequest("對話列表收合狀態必須是布林值");
  return value;
}

export function parseStoredPrefs(raw) {
  const empty = { navOrder: [], messageListCollapsed: false };
  try {
    const data = JSON.parse(raw || "{}");
    if (!data || typeof data !== "object") return empty;
    const seen = new Set();
    const navOrder = [];
    if (Array.isArray(data.navOrder)) {
      for (const item of data.navOrder) {
        if (typeof item !== "string" || !NAV_ID_SET.has(item) || seen.has(item)) continue;
        seen.add(item);
        navOrder.push(item);
        if (navOrder.length >= NAV_ORDER_MAX) break;
      }
    }
    return {
      navOrder,
      messageListCollapsed: data.messageListCollapsed === true
    };
  } catch {
    return empty;
  }
}
