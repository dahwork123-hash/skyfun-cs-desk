import {
  accessForUser,
  isPublicCounty,
  parseCounty
} from "./roster.js";

export const RENEWAL_ROLES = ["房東", "房客"];
export const RENEWAL_STATUSES = ["pending", "confirmed", "calling", "done", "failed", "skipped"];
export const RENEWAL_BULK_MAX = 10;
export const RETELL_CREATE_CALL_URL = "https://api.retellai.com/v2/create-phone-call";

const FAIL_DISCONNECT = new Set([
  "dial_no_answer",
  "dial_busy",
  "voicemail_reached",
  "dial_failed",
  "user_declined",
  "invalid_destination"
]);

export function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

export function forbidden(message = "沒有權限查看這筆續約名單") {
  return Object.assign(new Error(message), { status: 403 });
}

export function notFound(message = "找不到這筆續約名單") {
  return Object.assign(new Error(message), { status: 404 });
}

export function normalizeRenewalRole(value) {
  const text = String(value || "").trim();
  if (text === "房東" || /^landlord$/i.test(text) || text === "屋主") return "房東";
  if (text === "房客" || /^tenant$/i.test(text) || text === "承租人") return "房客";
  return "";
}

export function normalizeTaiwanPhone(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  let digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  digits = digits.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("886")) digits = digits.slice(3);
  if (digits.startsWith("0")) digits = digits.slice(1);
  if (!/^[1-9]\d{7,9}$/.test(digits)) return "";
  return `+886${digits}`;
}

export function isValidE164Tw(phone) {
  return /^\+886[1-9]\d{7,9}$/.test(String(phone || ""));
}

export function maskPhone(phone) {
  const e164 = normalizeTaiwanPhone(phone) || String(phone || "");
  const local = e164.startsWith("+886") ? `0${e164.slice(4)}` : e164.replace(/\D/g, "");
  if (local.length < 6) return local ? `${local.slice(0, 2)}***` : "";
  return `${local.slice(0, 4)}***${local.slice(-3)}`;
}

export function normalizeLeaseEndDate(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) {
    const year = iso[1];
    const month = iso[2].padStart(2, "0");
    const day = iso[3].padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  const compact = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  return "";
}

export function monthKey(dateText) {
  const date = normalizeLeaseEndDate(dateText);
  return date ? date.slice(0, 7) : "";
}

export function renewalCountyAllowed(row, user, routing) {
  if (!user) return true;
  const access = accessForUser(user, routing);
  if (access.unrestricted) return true;
  const county = parseCounty(row?.county || "");
  if (isPublicCounty(county)) return true;
  return access.counties.includes(county);
}

export function parseCsv(text) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell);
      cell = "";
      if (row.some((item) => String(item).trim())) rows.push(row);
      row = [];
      continue;
    }
    cell += ch;
  }
  row.push(cell);
  if (row.some((item) => String(item).trim())) rows.push(row);
  return rows;
}

const CSV_HEADERS = {
  case_id: ["case_id", "caseid", "案件編號", "案號"],
  role: ["role", "角色"],
  customer_name: ["customer_name", "name", "姓名"],
  phone: ["phone", "電話", "手機"],
  property_address: ["property_address", "address", "地址"],
  county: ["county", "縣市"],
  lease_end_date: ["lease_end_date", "到期日", "合約到期日"],
  specialist_name: ["specialist_name", "負責專員", "專員"]
};

function headerKey(value) {
  return String(value || "").replace(/^\uFEFF/, "").trim().toLowerCase().replace(/\s+/g, "");
}

function mapCsvHeader(headerRow) {
  const mapped = {};
  headerRow.forEach((cell, index) => {
    const key = headerKey(cell);
    for (const [field, aliases] of Object.entries(CSV_HEADERS)) {
      if (aliases.some((alias) => headerKey(alias) === key)) mapped[field] = index;
    }
  });
  return mapped;
}

export function parseRenewalCsv(text) {
  const table = parseCsv(text);
  if (!table.length) throw badRequest("CSV 沒有資料");
  const header = mapCsvHeader(table[0]);
  const required = ["case_id", "role", "customer_name", "phone", "property_address", "county", "lease_end_date", "specialist_name"];
  const missing = required.filter((field) => header[field] === undefined);
  if (missing.length) {
    throw badRequest("CSV 欄位需包含 case_id, 角色, 姓名, 電話, 地址, 縣市, 到期日, 負責專員");
  }
  return table.slice(1).map((cells, index) => ({
    line: index + 2,
    caseId: cells[header.case_id],
    role: cells[header.role],
    customerName: cells[header.customer_name],
    phone: cells[header.phone],
    propertyAddress: cells[header.property_address],
    county: cells[header.county],
    leaseEndDate: cells[header.lease_end_date],
    specialistName: cells[header.specialist_name]
  }));
}

export function parseRenewalInput(body = {}) {
  const caseId = String(body.caseId ?? body.case_id ?? "").trim();
  const role = normalizeRenewalRole(body.role ?? body.角色);
  const customerName = String(body.customerName ?? body.customer_name ?? body.姓名 ?? body.name ?? "").trim();
  const phoneRaw = body.phone ?? body.電話 ?? "";
  const phone = normalizeTaiwanPhone(phoneRaw);
  const propertyAddress = String(body.propertyAddress ?? body.property_address ?? body.地址 ?? body.address ?? "").trim();
  const county = parseCounty(body.county ?? body.縣市 ?? "") || String(body.county ?? body.縣市 ?? "").trim();
  const leaseEndDate = normalizeLeaseEndDate(body.leaseEndDate ?? body.lease_end_date ?? body.到期日 ?? "");
  const specialistName = String(body.specialistName ?? body.specialist_name ?? body.負責專員 ?? "").trim();
  const notes = String(body.notes ?? body.note ?? "").trim();
  if (!caseId) throw badRequest("缺少案件編號");
  if (!role) throw badRequest("角色必須是房東或房客");
  if (!customerName) throw badRequest("缺少姓名");
  if (String(phoneRaw).trim() && !phone) throw badRequest("電話格式不正確，請使用台灣門號");
  if (!phone) throw badRequest("缺少電話");
  if (!leaseEndDate) throw badRequest("到期日格式不正確");
  return {
    caseId,
    role,
    customerName: customerName.slice(0, 80),
    phone,
    propertyAddress: propertyAddress.slice(0, 200),
    county: parseCounty(county) || county.slice(0, 20),
    leaseEndDate,
    specialistName: specialistName.slice(0, 40),
    notes: notes.slice(0, 500)
  };
}

export function publicRenewal(row) {
  return {
    id: row.id,
    caseId: row.case_id,
    role: row.role,
    customerName: row.customer_name || "",
    phone: row.phone || "",
    phoneMasked: maskPhone(row.phone),
    propertyAddress: row.property_address || "",
    county: row.county || "",
    leaseEndDate: row.lease_end_date || "",
    specialistName: row.specialist_name || "",
    status: row.status,
    retellCallId: row.retell_call_id || "",
    renewalIntent: row.renewal_intent || "",
    wantsChanges: row.wants_changes || "",
    callbackTime: row.callback_time || "",
    notRenewReason: row.not_renew_reason || "",
    complaint: Boolean(row.complaint),
    summary: row.summary || "",
    recordingUrl: row.recording_url || "",
    duration: row.duration == null ? null : Number(row.duration),
    disconnectionReason: row.disconnection_reason || "",
    failReason: row.fail_reason || "",
    callAttempt: Number(row.call_attempt) || 0,
    createdBy: row.created_by || "",
    confirmedBy: row.confirmed_by || "",
    notes: row.notes || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    confirmedAt: row.confirmed_at || null,
    calledAt: row.called_at || null,
    completedAt: row.completed_at || null
  };
}

export function resultBadge(row) {
  if (row.status === "failed") return "未接通";
  const intent = String(row.renewalIntent || row.renewal_intent || "").trim();
  const mapped = mapIntent(intent);
  if (mapped) return mapped;
  if (row.status === "done" && !intent) return "";
  return mapped;
}

export function mapIntent(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text) return "";
  if (["要續約", "續約", "yes", "renew", "renewing", "will_renew", "true"].includes(text) || text.includes("要續")) return "要續約";
  if (["不續約", "不續", "no", "not_renew", "wont_renew", "false"].includes(text) || text.includes("不續")) return "不續約";
  if (["考慮中", "考慮", "maybe", "considering", "undecided"].includes(text) || text.includes("考慮")) return "考慮中";
  if (["非本人", "不是本人", "wrong_person", "not_the_person"].includes(text) || text.includes("非本人") || text.includes("不是本人")) return "非本人";
  if (["稍後再撥", "再撥", "callback", "call_later", "later"].includes(text) || text.includes("再撥") || text.includes("稍後")) return "稍後再撥";
  if (["未接通", "no_answer", "busy", "voicemail"].includes(text)) return "未接通";
  return String(value || "").trim();
}

export function truthyFlag(value) {
  if (value === true || value === 1) return true;
  const text = String(value ?? "").trim().toLowerCase();
  return ["true", "1", "yes", "y", "是", "有"].includes(text);
}

export function stringifyField(value) {
  if (value === undefined || value === null) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value).trim();
}

export function retellEnvMissing(env) {
  const missing = [];
  if (!env?.RETELL_API_KEY) missing.push("RETELL_API_KEY");
  if (!env?.RETELL_FROM_NUMBER) missing.push("RETELL_FROM_NUMBER");
  if (!env?.RETELL_RENEWAL_AGENT_ID) missing.push("RETELL_RENEWAL_AGENT_ID");
  return missing;
}

export function buildRetellCallBody(row, env, attempt) {
  return {
    from_number: String(env.RETELL_FROM_NUMBER),
    to_number: row.phone,
    override_agent_id: String(env.RETELL_RENEWAL_AGENT_ID),
    idempotency_key: `renewal-${row.id}-${attempt}`,
    retell_llm_dynamic_variables: {
      customer_name: String(row.customer_name || row.customerName || ""),
      role: String(row.role || ""),
      property_address: String(row.property_address || row.propertyAddress || ""),
      lease_end_date: String(row.lease_end_date || row.leaseEndDate || ""),
      specialist_name: String(row.specialist_name || row.specialistName || ""),
      case_id: String(row.case_id || row.caseId || "")
    },
    metadata: {
      renewal_id: String(row.id),
      case_id: String(row.case_id || row.caseId || "")
    }
  };
}

export async function verifyRetellSignature(rawBody, signature, apiKey, now = Date.now()) {
  if (!apiKey || typeof signature !== "string") return false;
  const match = signature.match(/v=(\d+),d=(.*)/);
  if (!match) return false;
  const timestamp = match[1];
  const digest = String(match[2] || "").trim().toLowerCase();
  if (!digest) return false;
  if (Math.abs(now - Number(timestamp)) > 5 * 60 * 1000) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(apiKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(String(rawBody) + timestamp)
  ));
  const expected = [...mac].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return timingSafeEqual(expected, digest);
}

function timingSafeEqual(left, right) {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  if (a.byteLength !== b.byteLength) return false;
  return crypto.subtle.timingSafeEqual(a, b);
}

export function extractCallAnalysis(call = {}) {
  const analysis = call.call_analysis || {};
  const custom = analysis.custom_analysis_data || call.custom_analysis_data || {};
  return {
    renewalIntent: stringifyField(custom.renewal_intent ?? custom.renewalIntent),
    wantsChanges: stringifyField(custom.wants_changes ?? custom.wantsChanges),
    callbackTime: stringifyField(custom.callback_time ?? custom.callbackTime),
    notRenewReason: stringifyField(custom.not_renew_reason ?? custom.notRenewReason),
    complaint: truthyFlag(custom.complaint),
    summary: stringifyField(custom.summary || analysis.call_summary || analysis.summary),
    recordingUrl: stringifyField(call.recording_url || call.recordingUrl),
    duration: callDurationSeconds(call),
    disconnectionReason: stringifyField(call.disconnection_reason || call.disconnectionReason),
    inVoicemail: Boolean(call.in_voicemail || analysis.in_voicemail)
  };
}

export function callDurationSeconds(call = {}) {
  if (Number.isFinite(Number(call.duration_ms))) return Math.round(Number(call.duration_ms) / 1000);
  if (Number.isFinite(Number(call.duration))) return Number(call.duration);
  const start = Number(call.start_timestamp);
  const end = Number(call.end_timestamp);
  if (start && end && end >= start) return Math.round((end - start) / 1000);
  return null;
}

export function webhookFailureReason(extracted) {
  const reason = extracted.disconnectionReason;
  if (extracted.inVoicemail || reason === "voicemail_reached") return "voicemail";
  if (reason === "dial_no_answer") return "no-answer";
  if (reason === "dial_busy") return "busy";
  if (FAIL_DISCONNECT.has(reason)) return reason;
  return "";
}

export function renewalIdFromCall(call = {}) {
  const metadata = call.metadata || {};
  return String(metadata.renewal_id || metadata.renewalId || "").trim();
}
