import { parseCounty, parseCountyList } from "./roster.js";
import { maskPhone, parseCsv } from "./renewals.js";

export const ARREARS_SOURCE_ADMIN = "admin-import";
export const ARREARS_SOURCE_RPA = "skyfun-arrears-rpa";
export const ARREARS_MAX_ROWS = 8000;
export const ARREARS_FORBIDDEN = "你沒有查看催收資料的權限";

const HEADER_ALIASES = {
  caseId: ["caseid", "case_id", "案件編號", "案號"],
  address: ["address", "物件地址", "地址"],
  tenant: ["tenant", "承租人", "姓名"],
  phone: ["phone", "電話", "手機"],
  days: ["days", "欠租天數", "逾期天數"],
  status: ["status", "催收狀態", "狀態"],
  arrears: ["arrears", "欠款金額", "欠款", "欠租金額"],
  dueDate: ["duedate", "due_date", "應收日", "應繳日"],
  period: ["period", "期間", "應收月份"],
  paidDate: ["paiddate", "paid_date", "實收款日", "繳款日"],
  paid: ["paid", "paidamount", "paid_amount", "實收金額"],
  staff: ["staff", "specialist", "代管人員", "負責專員"],
  office: ["office", "營業處"],
  note: ["note", "notes", "備註"],
  city: ["city", "county", "物件縣市", "縣市"],
  region: ["region", "管理區域", "區域"],
  receivable: ["receivable", "應收租金", "應收"],
  rent: ["rent", "租金"],
  leaseStart: ["leasestart", "lease_start", "合約起日", "合約開始"],
  leaseEnd: ["leaseend", "lease_end", "合約迄日", "合約結束"],
  asOf: ["asof", "as_of", "截至日期", "資料日期"]
};

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function headerKey(value) {
  return String(value || "").replace(/^\uFEFF/, "").trim().toLowerCase().replace(/[\s_-]+/g, "");
}

function pick(body, keys) {
  for (const key of keys) {
    if (body[key] !== undefined && body[key] !== null && String(body[key]).trim() !== "") return body[key];
  }
  return "";
}

function text(value, max = 200) {
  return String(value ?? "").trim().slice(0, max);
}

function numberValue(value) {
  const raw = String(value ?? "").replace(/[,，元\s]/g, "").trim();
  if (!raw) return 0;
  const num = Number(raw);
  return Number.isFinite(num) ? num : 0;
}

export function normalizeAsOf(value) {
  const raw = String(value || "").trim().replace(/\//g, "-");
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const compact = raw.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  return "";
}

export function todayAsOf(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function arrearsCounty(row) {
  return parseCounty(row?.city || row?.county || row?.address || "");
}

export function canViewArrears(user) {
  if (!user) return false;
  if (user.role === "admin" || user.role === "supervisor") return true;
  return Boolean(user.collectionAccess);
}

export function arrearsRowAllowed(row, user) {
  if (!user || user.role === "admin") return true;
  if (user.role !== "supervisor") return Boolean(user.collectionAccess);
  const county = arrearsCounty(row);
  if (!county) return true;
  const allowed = parseCountyList(user.supervisorCounties);
  return allowed.includes(county);
}

export function maskArrearsPhone(phone) {
  return maskPhone(phone);
}

function mapCsvHeader(headerRow) {
  const mapped = {};
  headerRow.forEach((cell, index) => {
    const key = headerKey(cell);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.some((alias) => headerKey(alias) === key)) mapped[field] = index;
    }
  });
  return mapped;
}

export function parseArrearsLine(body = {}, line = 0) {
  const caseId = text(pick(body, ["caseId", "case_id", "案件編號", "案號"]), 80);
  if (!caseId) throw badRequest(line ? `第 ${line} 列缺少案件編號` : "缺少案件編號");
  const dueDate = text(pick(body, ["dueDate", "due_date", "應收日", "應繳日", "period", "期間"]), 32);
  const staff = text(pick(body, ["staff", "specialist", "代管人員", "負責專員"]), 40);
  const paid = numberValue(pick(body, ["paid", "paidAmount", "paid_amount", "實收金額"]));
  const city = text(pick(body, ["city", "county", "物件縣市", "縣市"]), 20);
  const address = text(pick(body, ["address", "物件地址", "地址"]), 200);
  const row = {
    caseId,
    address,
    tenant: text(pick(body, ["tenant", "承租人", "姓名"]), 80),
    phone: text(pick(body, ["phone", "電話", "手機"]), 40),
    days: numberValue(pick(body, ["days", "欠租天數", "逾期天數"])),
    status: text(pick(body, ["status", "催收狀態", "狀態"]), 40),
    arrears: numberValue(pick(body, ["arrears", "欠款金額", "欠款", "欠租金額"])),
    dueDate,
    period: text(pick(body, ["period", "期間", "應收月份"]), 32) || dueDate,
    paidDate: text(pick(body, ["paidDate", "paid_date", "實收款日", "繳款日"]), 32),
    paid,
    paidAmount: paid,
    staff,
    specialist: staff,
    office: text(pick(body, ["office", "營業處"]), 40),
    note: text(pick(body, ["note", "notes", "備註"]), 500),
    city: parseCounty(city) || city,
    county: parseCounty(city || address) || city,
    region: text(pick(body, ["region", "管理區域", "區域"]), 40),
    receivable: numberValue(pick(body, ["receivable", "應收租金", "應收"])),
    rent: numberValue(pick(body, ["rent", "租金"])),
    leaseStart: text(pick(body, ["leaseStart", "lease_start", "合約起日", "合約開始"]), 32),
    leaseEnd: text(pick(body, ["leaseEnd", "lease_end", "合約迄日", "合約結束"]), 32)
  };
  return row;
}

export function parseArrearsCsv(csvText) {
  const table = parseCsv(csvText);
  if (!table.length) throw badRequest("CSV 沒有資料");
  const header = mapCsvHeader(table[0]);
  if (header.caseId === undefined) {
    throw badRequest("CSV 欄位需包含案件編號（或 caseId）");
  }
  let asOf = "";
  const lines = [];
  const seen = new Set();
  table.slice(1).forEach((cells, index) => {
    const body = {};
    for (const [field, col] of Object.entries(header)) {
      body[field] = cells[col];
    }
    if (!asOf && body.asOf) asOf = normalizeAsOf(body.asOf);
    if (!String(body.caseId || "").trim()) return;
    const row = parseArrearsLine(body, index + 2);
    if (seen.has(row.caseId)) throw badRequest(`案件編號重複：${row.caseId}`);
    seen.add(row.caseId);
    lines.push(row);
  });
  if (!lines.length) throw badRequest("CSV 沒有案件資料");
  if (lines.length > ARREARS_MAX_ROWS) throw badRequest(`一次最多匯入 ${ARREARS_MAX_ROWS} 筆`);
  return { asOf, lines };
}

export function parseArrearsPayload(payload = {}) {
  if (typeof payload === "string") return parseArrearsCsv(payload);
  if (payload.csv) {
    const parsed = parseArrearsCsv(payload.csv);
    return { asOf: normalizeAsOf(payload.asOf) || parsed.asOf, lines: parsed.lines };
  }
  const list = Array.isArray(payload.lines) ? payload.lines : (Array.isArray(payload.rows) ? payload.rows : null);
  if (!list) throw badRequest("請提供 lines 或 CSV");
  if (!list.length) throw badRequest("沒有案件資料");
  if (list.length > ARREARS_MAX_ROWS) throw badRequest(`一次最多匯入 ${ARREARS_MAX_ROWS} 筆`);
  const seen = new Set();
  const lines = list.map((item, index) => {
    const row = parseArrearsLine(item || {}, index + 1);
    if (seen.has(row.caseId)) throw badRequest(`案件編號重複：${row.caseId}`);
    seen.add(row.caseId);
    return row;
  });
  return { asOf: normalizeAsOf(payload.asOf), lines };
}

export function publicArrearsRow(row, { reveal = false } = {}) {
  const phone = String(row.phone || "");
  return {
    ...row,
    phone: reveal ? phone : maskArrearsPhone(phone),
    phoneMasked: !reveal && Boolean(phone)
  };
}

export function csvHeaderTemplate() {
  return "案件編號,物件地址,承租人,電話,欠租天數,催收狀態,欠款金額,應收日,實收款日,實收金額,代管人員,營業處,備註,物件縣市,管理區域,應收租金,合約起日,合約迄日";
}
