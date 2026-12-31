import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import worker from "../src/index.js";
import { maskArrearsPhone, parseArrearsCsv, parseArrearsPayload } from "../src/arrears.js";

function desk() {
  return env.DESK.getByName("inbox");
}

async function api(path, { method = "GET", token, body, headers } = {}) {
  const init = { method, headers: { ...(headers || {}) } };
  if (token) init.headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !(body instanceof Uint8Array) && !(body instanceof ArrayBuffer)) {
    init.headers["Content-Type"] = init.headers["Content-Type"] || "application/json";
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  } else if (body !== undefined) {
    init.body = body;
  }
  const response = await worker.fetch(new Request(`https://desk.test${path}`, init), env, {});
  const contentType = response.headers.get("Content-Type") || "";
  const data = contentType.includes("application/json") ? await response.json() : null;
  return { status: response.status, data };
}

async function login(username = "admin", password = "test-console-password") {
  const result = await api("/api/login", { method: "POST", body: { username, password } });
  expect(result.status).toBe(200);
  return result.data;
}

async function registerApprove(admin, username, displayName) {
  const registered = await api("/api/register", {
    method: "POST",
    body: { username, password: "password1", displayName }
  });
  expect(registered.status).toBe(200);
  const approved = await api(`/api/users/${username}/approve`, { method: "POST", token: admin, body: {} });
  expect(approved.status).toBe(200);
}

const fakeNorth = {
  caseId: "DEMO-AR-001",
  address: "新北市測試路 1 號",
  tenant: "測試承租人甲",
  phone: "0912000678",
  days: 9,
  status: "未繳款",
  arrears: 1200,
  dueDate: "2026-12-01",
  paidDate: "",
  paid: 0,
  staff: "測試專員甲",
  office: "測試營業處甲",
  note: "示範備註甲",
  city: "新北市",
  region: "北區",
  receivable: 1200,
  leaseStart: "2026-01-01",
  leaseEnd: "2026-12-31"
};

const fakeSouth = {
  caseId: "DEMO-AR-002",
  address: "高雄市測試路 2 號",
  tenant: "測試承租人乙",
  phone: "0912000679",
  days: 3,
  status: "未繳款",
  arrears: 800,
  dueDate: "2026-12-05",
  paidDate: "",
  paid: 0,
  staff: "測試專員乙",
  office: "測試營業處乙",
  note: "示範備註乙",
  city: "高雄市",
  region: "高雄區",
  receivable: 800,
  leaseStart: "2026-02-01",
  leaseEnd: "2027-01-31"
};

const csvChinese = `\uFEFF案件編號,物件地址,承租人,電話,欠租天數,催收狀態,欠款金額,應收日,實收款日,實收金額,代管人員,營業處,備註,物件縣市,管理區域,應收租金,合約起日,合約迄日
DEMO-AR-001,新北市測試路 1 號,測試承租人甲,0912000678,9,未繳款,1200,2026-12-01,,0,測試專員甲,測試營業處甲,示範備註甲,新北市,北區,1200,2026-01-01,2026-12-31
DEMO-AR-002,高雄市測試路 2 號,測試承租人乙,0912000679,3,未繳款,800,2026-12-05,,0,測試專員乙,測試營業處乙,示範備註乙,高雄市,高雄區,800,2026-02-01,2027-01-31`;

let adminToken = "";
let staffToken = "";
let allowedStaffToken = "";
let supervisorToken = "";

beforeAll(async () => {
  const admin = await login();
  adminToken = admin.token;
  await registerApprove(adminToken, "demo.arrears.staff", "測試催收客服");
  await registerApprove(adminToken, "demo.arrears.open", "測試催收開放");
  await registerApprove(adminToken, "demo.arrears.super", "測試催收主管");
  expect((await api("/api/users/demo.arrears.super/role", {
    method: "POST",
    token: adminToken,
    body: { role: "supervisor", supervisorCounties: ["新北市"] }
  })).status).toBe(200);
  expect((await api("/api/users/demo.arrears.open/collection", {
    method: "POST",
    token: adminToken,
    body: { enabled: true }
  })).status).toBe(200);
  staffToken = (await login("demo.arrears.staff", "password1")).token;
  allowedStaffToken = (await login("demo.arrears.open", "password1")).token;
  supervisorToken = (await login("demo.arrears.super", "password1")).token;
});

describe("arrears parsing and masking", () => {
  it("maps Chinese CSV headers, strips BOM, and masks phones", () => {
    const parsed = parseArrearsCsv(csvChinese);
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0].caseId).toBe("DEMO-AR-001");
    expect(parsed.lines[0].tenant).toBe("測試承租人甲");
    expect(maskArrearsPhone("0912000678")).toBe("0912***678");
  });

  it("maps English CSV headers used by the collection page", () => {
    const csv = `caseId,address,tenant,phone,days,status,arrears,dueDate,paidDate,paid,staff,office,note,city,region,receivable,leaseStart,leaseEnd
DEMO-AR-001,新北市測試路 1 號,測試承租人甲,0912000678,9,未繳款,1200,2026-12-01,,0,測試專員甲,測試營業處甲,示範備註甲,新北市,北區,1200,2026-01-01,2026-12-31`;
    const parsed = parseArrearsCsv(csv);
    expect(parsed.lines[0]).toMatchObject({
      caseId: "DEMO-AR-001",
      dueDate: "2026-12-01",
      paid: 0,
      staff: "測試專員甲",
      city: "新北市"
    });
  });

  it("accepts English JSON field names used by the collection page", () => {
    const parsed = parseArrearsPayload({ asOf: "2026-12-30", lines: [fakeNorth] });
    expect(parsed.asOf).toBe("2026-12-30");
    expect(parsed.lines[0]).toMatchObject({
      caseId: "DEMO-AR-001",
      dueDate: "2026-12-01",
      paid: 0,
      staff: "測試專員甲"
    });
  });
});

describe("arrears auth and permissions", () => {
  it("requires login and blocks staff until collection access is enabled", async () => {
    const imported = await api("/api/arrears/import", {
      method: "POST",
      token: adminToken,
      body: { asOf: "2026-12-30", lines: [fakeNorth, fakeSouth] }
    });
    expect(imported.status).toBe(200);
    expect(imported.data.rowCount).toBe(2);

    const anon = await api("/api/arrears");
    expect(anon.status).toBe(401);

    const denied = await api("/api/arrears", { token: staffToken });
    expect(denied.status).toBe(403);
    expect(denied.data.error).toBe("你沒有查看催收資料的權限");

    const allowed = await api("/api/arrears", { token: allowedStaffToken });
    expect(allowed.status).toBe(200);
    expect(allowed.data.lines).toHaveLength(2);
    expect(allowed.data.lines[0].phone).toBe("0912***678");
    expect(JSON.stringify(allowed.data)).not.toContain("0912000678");
  });

  it("limits supervisors to mapped supervisor counties", async () => {
    const listed = await api("/api/arrears", { token: supervisorToken });
    expect(listed.status).toBe(200);
    expect(listed.data.lines.map((row) => row.caseId)).toEqual(["DEMO-AR-001"]);
  });
});

describe("arrears import, reveal, sync, and delete", () => {
  it("imports CSV and replaces the previous snapshot", async () => {
    const staffImport = await api("/api/arrears/import", {
      method: "POST",
      token: staffToken,
      body: { csv: csvChinese, asOf: "2026-12-29" }
    });
    expect(staffImport.status).toBe(403);

    const imported = await api("/api/arrears/import", {
      method: "POST",
      token: adminToken,
      body: { csv: csvChinese, asOf: "2026-12-29" }
    });
    expect(imported.status).toBe(200);
    expect(imported.data.asOf).toBe("2026-12-29");
    expect(imported.data.rowCount).toBe(2);

    const listed = await api("/api/arrears", { token: adminToken });
    expect(listed.data.asOf).toBe("2026-12-29");
    expect(listed.data.lines).toHaveLength(2);
    expect(listed.data.source).toBe("admin-import");
  });

  it("reveals a phone and writes an audit row without storing the number", async () => {
    const revealed = await api("/api/arrears/DEMO-AR-001/reveal", {
      method: "POST",
      token: adminToken,
      body: {}
    });
    expect(revealed.status).toBe(200);
    expect(revealed.data.phone).toBe("0912000678");

    await runInDurableObject(desk(), async (_instance, state) => {
      const audit = state.storage.sql.exec(
        "SELECT username, case_id, action FROM arrears_audit WHERE case_id = ?",
        "DEMO-AR-001"
      ).toArray();
      expect(audit.length).toBeGreaterThan(0);
      expect(audit[0].username).toBe("admin");
      expect(audit[0].action).toBe("reveal_phone");
      expect(JSON.stringify(audit)).not.toContain("0912000678");
    });
  });

  it("accepts RPA sync only with the callback secret", async () => {
    const denied = await api("/api/arrears/sync", {
      method: "POST",
      body: { asOf: "2026-12-31", lines: [fakeNorth] }
    });
    expect(denied.status).toBe(401);

    const wrong = await api("/api/arrears/sync", {
      method: "POST",
      token: "wrong-secret",
      body: { asOf: "2026-12-31", lines: [fakeNorth] }
    });
    expect(wrong.status).toBe(401);

    const synced = await api("/api/arrears/sync", {
      method: "POST",
      token: "test-callback-secret",
      body: { asOf: "2026-12-31", lines: [fakeSouth] }
    });
    expect(synced.status).toBe(200);
    expect(synced.data.source).toBe("skyfun-arrears-rpa");
    expect(synced.data.rowCount).toBe(1);

    const listed = await api("/api/arrears", { token: adminToken });
    expect(listed.data.lines.map((row) => row.caseId)).toEqual(["DEMO-AR-002"]);
    expect(listed.data.asOf).toBe("2026-12-31");
  });

  it("lets only an admin delete the arrears snapshot", async () => {
    const denied = await api("/api/arrears/delete", { method: "POST", token: staffToken, body: {} });
    expect(denied.status).toBe(403);

    const deleted = await api("/api/arrears/delete", { method: "POST", token: adminToken, body: {} });
    expect(deleted.status).toBe(200);

    const listed = await api("/api/arrears", { token: adminToken });
    expect(listed.status).toBe(200);
    expect(listed.data.lines).toEqual([]);
    expect(listed.data.asOf).toBe("");
  });
});
