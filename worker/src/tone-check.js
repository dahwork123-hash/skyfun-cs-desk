// Staff outbound tone check via Workers AI. Fail open on errors or timeout.

export const TONE_CHECK_MODEL = "@cf/zai-org/glm-4.7-flash";
export const TONE_CHECK_TIMEOUT_MS = 3000;
export const TONE_CACHE_TTL_MS = 10 * 60 * 1000;

const SYSTEM_PROMPT = [
  "你是台灣社宅客服平台的回覆審查員。",
  "只判斷客服即將送給住戶的回覆語氣與內容，不要改寫原文。",
  "請只輸出 JSON，格式為 {\"verdict\":\"ok\"|\"warn\"|\"block\",\"reason\":\"繁體中文原因\"}。",
  "verdict 規則：",
  "block：辱罵、髒話、嘲諷或挖苦住戶、威脅、色情或猥褻、敵意或不耐煩（例如「你自己不會看嗎」「說幾次了」）。",
  "warn：語氣簡短生硬，但沒有敵意。",
  "ok：禮貌、中性或正常客服說明。",
  "reason 請用繁體中文，一句話即可。"
].join("");

export function toneBlockedError(reason) {
  return Object.assign(new Error("tone_blocked"), {
    status: 422,
    payload: { error: "tone_blocked", reason: String(reason || "回覆語氣不適合傳送") }
  });
}

export function toneWarnError(reason) {
  return Object.assign(new Error("tone_warn"), {
    status: 409,
    payload: { error: "tone_warn", reason: String(reason || "回覆語氣偏簡短，請確認後再送出") }
  });
}

export async function hashText(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((item) => item.toString(16).padStart(2, "0")).join("");
}

export function parseToneResult(raw) {
  const source = typeof raw === "string"
    ? raw
    : (raw?.response ?? raw?.result?.response ?? raw?.choices?.[0]?.message?.content ?? "");
  const text = String(source || "").trim();
  const jsonText = text.startsWith("{") ? text : (text.match(/\{[\s\S]*\}/) || [])[0];
  if (!jsonText) return null;
  try {
    const parsed = JSON.parse(jsonText);
    const verdict = String(parsed.verdict || "").toLowerCase();
    if (!["ok", "warn", "block"].includes(verdict)) return null;
    return {
      verdict,
      reason: String(parsed.reason || "").trim() || (verdict === "ok" ? "語氣正常" : "語氣需要再確認")
    };
  } catch {
    return null;
  }
}

function withTimeout(promise, ms) {
  let timer;
  const guarded = Promise.resolve(promise);
  guarded.catch(() => {});
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("tone_timeout"), { timeout: true })), ms);
  });
  return Promise.race([guarded, timeout]).finally(() => clearTimeout(timer));
}

export async function classifyStaffTone(ai, text, timeoutMs = TONE_CHECK_TIMEOUT_MS) {
  if (!ai || typeof ai.run !== "function") return { verdict: "ok", reason: "", skipped: true };
  const body = String(text || "").trim();
  if (!body) return { verdict: "ok", reason: "", skipped: true };
  try {
    const raw = await withTimeout(ai.run(TONE_CHECK_MODEL, {
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `請審查這則客服回覆：\n${body}` }
      ],
      temperature: 0,
      max_tokens: 200,
      response_format: {
        type: "json_schema",
        json_schema: {
          type: "object",
          properties: {
            verdict: { type: "string", enum: ["ok", "warn", "block"] },
            reason: { type: "string" }
          },
          required: ["verdict", "reason"]
        }
      }
    }), timeoutMs);
    return parseToneResult(raw) || { verdict: "ok", reason: "", skipped: true };
  } catch {
    return { verdict: "ok", reason: "", skipped: true };
  }
}
