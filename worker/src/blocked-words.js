// Staff outbound text filter. Matching is case-insensitive substring search
// after full/half-width normalization and stripping spaces/punctuation.

export const BLOCKED_WORD_MAX_CHARS = 50;

export const DEFAULT_BLOCKED_WORDS = [
  "幹你娘",
  "幹拎娘",
  "幹你老師",
  "操你媽",
  "操妳媽",
  "肏你媽",
  "靠北",
  "靠夭",
  "機掰",
  "雞掰",
  "雞八",
  "懶趴",
  "懶覺",
  "智障",
  "白痴",
  "白癡",
  "腦殘",
  "去死",
  "滾開",
  "閉嘴",
  "王八蛋",
  "混蛋",
  "賤貨",
  "婊子",
  "你媽的",
  "他媽的",
  "神經病",
  "你有病",
  "關我什麼事",
  "自己去查",
  "你聽不懂嗎",
  "煩不煩",
  "關你屁事",
  "fuck",
  "shit",
  "bitch",
  "asshole",
  "bastard",
  "motherfucker",
  "cunt",
  "dickhead"
];

const STRIP_BETWEEN = /[\s\u3000\u200b-\u200d\ufeff\p{P}\p{S}]+/gu;

export function toHalfWidth(value) {
  return String(value || "")
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, " ");
}

export function normalizeForMatch(value) {
  return toHalfWidth(value).toLowerCase().replace(STRIP_BETWEEN, "");
}

export function cleanBlockedWord(value) {
  return String(value || "").replace(/\u0000/g, "").trim();
}

export function blockedWordLength(value) {
  return Array.from(cleanBlockedWord(value)).length;
}

export function parseBlockedWordInput(value) {
  if (Array.isArray(value)) {
    return value.flatMap((item) => parseBlockedWordInput(item));
  }
  return String(value || "")
    .split(/[,，\n\r]+/)
    .map(cleanBlockedWord)
    .filter(Boolean);
}

export function findBlockedWords(text, words) {
  const haystack = normalizeForMatch(text);
  if (!haystack) return [];
  const matched = [];
  const seen = new Set();
  for (const word of words || []) {
    const label = cleanBlockedWord(word);
    const needle = normalizeForMatch(label);
    if (!label || !needle || seen.has(needle)) continue;
    if (haystack.includes(needle)) {
      seen.add(needle);
      matched.push(label);
    }
  }
  return matched;
}

export function blockedWordsError(words) {
  return Object.assign(new Error("blocked_words"), {
    status: 422,
    payload: { error: "blocked_words", words: [...words] }
  });
}
