// 敏感案件判斷：關鍵字、類別與客訴等級集中在這一份設定。
// 被標成敏感的對話會留在人工，直到客服按下「交回 AI」。

export const SENSITIVE_KEYWORDS = [
  "解約",
  "違約",
  "違約金",
  "押金",
  "欠租",
  "租金沒有入帳",
  "租金未入帳",
  "租金未入",
  "未入帳",
  "匯款",
  "合約糾紛",
  "合約",
  "續約爭議",
  "退租糾紛",
  "身分證",
  "身份證",
  "個資",
  "個人資料",
  "身分資料",
  "存證信函",
  "存證信",
  "律師",
  "提告",
  "訴訟",
  "法院",
  "法律行動"
];

export const SENSITIVE_CATEGORIES = [
  {
    id: "contract",
    reason: "合約糾紛",
    labels: ["合約糾紛", "合約", "解約", "違約", "contract", "lease-dispute"]
  },
  {
    id: "arrears",
    reason: "欠租／租金未入帳／匯款",
    labels: ["欠租", "租金未入帳", "租金沒有入帳", "匯款", "租金", "arrears", "rent", "payment", "remittance"]
  },
  {
    id: "pii",
    reason: "個資",
    labels: ["個資", "個人資料", "身分證", "身份證", "pii", "personal", "personal-data", "identity"]
  }
];

const COMPLAINT_LEVELS = new Set(["S", "A", "B", "C"]);

export function normalizeSensitiveText(value) {
  return String(value || "").replace(/[\s\u3000]/g, "").trim();
}

export function matchSensitiveKeyword(text) {
  const haystack = normalizeSensitiveText(text);
  if (!haystack) return "";
  const ranked = [...SENSITIVE_KEYWORDS].sort((a, b) => b.length - a.length);
  return ranked.find((keyword) => haystack.includes(normalizeSensitiveText(keyword))) || "";
}

export function matchSensitiveCategory(category) {
  const needle = normalizeSensitiveText(category).toLowerCase();
  if (!needle) return null;
  return SENSITIVE_CATEGORIES.find((item) =>
    item.labels.some((label) => needle.includes(normalizeSensitiveText(label).toLowerCase()))
  ) || null;
}

export function complaintLevelIsSensitive(level) {
  return COMPLAINT_LEVELS.has(String(level || "").toUpperCase());
}

// Returns { sensitive, reason } for a handoff or staff toggle.
export function detectSensitive({
  text = "",
  reason = "",
  category = "",
  sensitive = false,
  complaintLevel = ""
} = {}) {
  if (sensitive === true || sensitive === "true" || sensitive === 1 || sensitive === "1") {
    const fromCategory = matchSensitiveCategory(category);
    return { sensitive: true, reason: fromCategory?.reason || String(reason || category || "callback 標記敏感").slice(0, 80) };
  }
  const fromCategory = matchSensitiveCategory(category) || matchSensitiveCategory(reason);
  if (fromCategory) return { sensitive: true, reason: fromCategory.reason };
  if (complaintLevelIsSensitive(complaintLevel)) {
    return { sensitive: true, reason: `客訴 ${String(complaintLevel).toUpperCase()}級` };
  }
  const keyword = matchSensitiveKeyword(text) || matchSensitiveKeyword(reason) || matchSensitiveKeyword(category);
  if (keyword) return { sensitive: true, reason: `關鍵字：${keyword}` };
  return { sensitive: false, reason: "" };
}
