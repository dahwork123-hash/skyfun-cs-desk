// Keyword heuristics for sensitive handoff. Keep every pattern in this file.
export const SENSITIVE_KEYWORD_RULES = [
  { category: "合約糾紛", keywords: ["解約", "違約", "押金", "合約糾紛", "合約", "存證信函", "律師", "提告", "訴訟", "法院"] },
  { category: "欠租 / 租金未入帳 / 匯款", keywords: ["欠租", "租金沒有入帳", "租金未入帳", "租金未入", "沒有入帳", "未入帳", "匯款", "匯款帳號"] },
  { category: "個資", keywords: ["身分證", "身份證", "個資", "個人資料", "個人資料變更", "身分資料"] },
  { category: "報價", keywords: ["報價", "報價單", "估價"] },
  { category: "緊急修繕", keywords: ["緊急修繕", "緊急", "瓦斯", "火災", "漏水", "停電", "漏電", "無法上鎖", "門無法鎖"] }
];

export function matchSensitiveKeywords(text) {
  const source = String(text || "");
  if (!source) return null;
  for (const rule of SENSITIVE_KEYWORD_RULES) {
    const hit = rule.keywords.find((keyword) => source.includes(keyword));
    if (hit) return { category: rule.category, keyword: hit, reason: `${rule.category}（${hit}）` };
  }
  return null;
}

export function sensitiveCategoryLabel(category) {
  const text = String(category || "").trim();
  return text.slice(0, 40);
}
