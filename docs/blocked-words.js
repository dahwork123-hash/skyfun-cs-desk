// Client-side copy of the staff outbound blocked-word matcher.
(function (global) {
  const STRIP_BETWEEN = /[\s\u3000\u200b-\u200d\ufeff\p{P}\p{S}]+/gu;

  function toHalfWidth(value) {
    return String(value || "")
      .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
      .replace(/\u3000/g, " ");
  }

  function normalizeForMatch(value) {
    return toHalfWidth(value).toLowerCase().replace(STRIP_BETWEEN, "");
  }

  function cleanBlockedWord(value) {
    return String(value || "").replace(/\u0000/g, "").trim();
  }

  function findBlockedWords(text, words) {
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

  function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[ch]));
  }

  function flexiblePattern(word) {
    const chars = Array.from(normalizeForMatch(word));
    if (!chars.length) return null;
    const sep = "[\\s\\u3000\\u200b-\\u200d\\ufeff\\p{P}\\p{S}]*";
    const body = chars.map((ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 0x21 && code <= 0x7e) {
        const full = String.fromCharCode(code + 0xFEE0);
        return "(?:" + escapeRegExp(ch) + "|" + escapeRegExp(full) + ")";
      }
      return escapeRegExp(ch);
    }).join(sep);
    return new RegExp(body, "giu");
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function highlightBlockedHtml(text, words) {
    const source = String(text || "");
    if (!source) return "";
    const ranges = [];
    for (const word of words || []) {
      const pattern = flexiblePattern(word);
      if (!pattern) continue;
      let match;
      while ((match = pattern.exec(source))) {
        ranges.push([match.index, match.index + match[0].length]);
        if (!match[0]) pattern.lastIndex += 1;
      }
    }
    if (!ranges.length) return escapeHtml(source);
    ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const merged = [];
    for (const range of ranges) {
      const last = merged[merged.length - 1];
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push(range.slice());
    }
    let html = "";
    let cursor = 0;
    for (const [start, end] of merged) {
      html += escapeHtml(source.slice(cursor, start));
      html += "<mark>" + escapeHtml(source.slice(start, end)) + "</mark>";
      cursor = end;
    }
    html += escapeHtml(source.slice(cursor));
    return html;
  }

  function blockedHintText(words) {
    return "訊息含有不當用詞：" + (words || []).join("、") + "，請修改後再送出";
  }

  global.BlockedWords = {
    normalizeForMatch,
    findBlockedWords,
    highlightBlockedHtml,
    blockedHintText
  };
})(window);
