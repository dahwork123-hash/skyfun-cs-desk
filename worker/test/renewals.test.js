import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import worker from "../src/index.js";
import {
  buildRetellCallBody,
  maskPhone,
  normalizeTaiwanPhone,
  verifyRetellSignature
} from "../src/renewals.js";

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
  return { status: response.status, data, response };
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

async function signRetell(raw, apiKey, timestamp = Date.now()) {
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
    new TextEncoder().encode(raw + String(timestamp))
  ));
  const digest = [...mac].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `v=${timestamp},d=${digest}`;
}

const fakeNorth = {
  caseId: "REN-N-1001",
  role: "房客",
  customerName: "測試房客甲",
  phone: "0912000101",
  propertyAddress: "新北市測試路 1 號",
  county: "新北市",
  leaseEndDate: "2027-03-15",
  specialistName: "測試專員甲"
};

const fakeSouth = {
  caseId: "REN-S-1001",
  role: "房東",
  customerName: "測試房東乙",
  phone: "0912000202",
  propertyAddress: "高雄市測試路 2 號",
  county: "高雄市",
  leaseEndDate: "2027-03-20",
  specialistName: "測試專員乙"
};

let adminToken = "";
let northToken = "";
let southToken = "";
let superToken = "";
let northId = "";
let southId = "";

beforeAll(async () => {
  const admin = await login();
  adminToken = admin.token;
  await registerApprove(adminToken, "demo.renew.north", "測試北區續約");
  await registerApprove(adminToken, "demo.renew.south", "測試南區續約");
  await registerApprove(adminToken, "demo.renew.super", "測試續約主管");
  expect((await api("/api/users/demo.renew.north/roster", {
    method: "POST", token: adminToken, body: { specialist: "唐郁琳" }
  })).status).toBe(200);
  expect((await api("/api/users/demo.renew.south/roster", {
    method: "POST", token: adminToken, body: { specialist: "陳怡均" }
  })).status).toBe(200);
  expect((await api("/api/users/demo.renew.super/role", {
    method: "POST", token: adminToken, body: { role: "supervisor", supervisorCounties: ["新北市", "高雄市"] }
  })).status).toBe(200);
  northToken = (await login("demo.renew.north", "password1")).token;
  southToken = (await login("demo.renew.south", "password1")).token;
  superToken = (await login("demo.renew.super", "password1")).token;

  const north = await api("/api/renewals", { method: "POST", token: adminToken, body: fakeNorth });
  expect(north.status).toBe(200);
  northId = north.data.renewal.id;
  const south = await api("/api/renewals", { method: "POST", token: adminToken, body: fakeSouth });
  expect(south.status).toBe(200);
  southId = south.data.renewal.id;
});

afterEach(() => {
  delete env.RETELL_API_KEY;
  delete env.RETELL_FROM_NUMBER;
  delete env.RETELL_RENEWAL_AGENT_ID;
});

describe("renewal helpers", () => {
  it("normalizes Taiwan numbers to +886 E.164 and masks them", () => {
    expect(normalizeTaiwanPhone("0912-000-101")).toBe("+886912000101");
    expect(normalizeTaiwanPhone("886912000101")).toBe("+886912000101");
    expect(normalizeTaiwanPhone("+886 912 000 101")).toBe("+886912000101");
    expect(normalizeTaiwanPhone("02-1234-5678")).toBe("+886212345678");
    expect(maskPhone("+886912000101")).toBe("0912***101");
  });
});

describe("renewal role scoping", () => {
  it("lets staff see only their counties and lets admin see all", async () => {
    const north = await api("/api/renewals", { token: northToken });
    const northIds = north.data.renewals.map((item) => item.id);
    expect(northIds).toContain(northId);
    expect(northIds).not.toContain(southId);

    const south = await api("/api/renewals?month=2027-03", { token: southToken });
    expect(south.data.renewals.map((item) => item.id)).toContain(southId);
    expect(south.data.renewals.map((item) => item.id)).not.toContain(northId);

    const admin = await api("/api/renewals?status=pending", { token: adminToken });
    const adminIds = admin.data.renewals.map((item) => item.id);
    expect(adminIds).toEqual(expect.arrayContaining([northId, southId]));
  });

  it("lets a supervisor see assigned counties and blocks the rest", async () => {
    const listed = await api("/api/renewals", { token: superToken });
    const ids = listed.data.renewals.map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining([northId, southId]));

    const blocked = await api(`/api/renewals/${southId}`, {
      method: "PATCH",
      token: northToken,
      body: { notes: "不該改到" }
    });
    expect(blocked.status).toBe(403);
  });
});

describe("renewal confirm and env", () => {
  it("requires explicit confirm before placing a call", async () => {
    env.RETELL_API_KEY = "test-retell-key";
    env.RETELL_FROM_NUMBER = "+886900000000";
    env.RETELL_RENEWAL_AGENT_ID = "agent-renewal-test";
    const missing = await api(`/api/renewals/${northId}/call`, {
      method: "POST",
      token: northToken,
      body: {}
    });
    expect(missing.status).toBe(400);
    expect(missing.data.error).toMatch(/確認/);

    const bulk = await api("/api/renewals/call-bulk", {
      method: "POST",
      token: northToken,
      body: { ids: [northId] }
    });
    expect(bulk.status).toBe(400);
  });

  it("returns 503 with a clear message when Retell env vars are missing", async () => {
    const result = await api(`/api/renewals/${northId}/call`, {
      method: "POST",
      token: northToken,
      body: { confirm: true }
    });
    expect(result.status).toBe(503);
    expect(result.data.error).toMatch(/RETELL_API_KEY/);
    expect(result.data.error).toMatch(/RETELL_FROM_NUMBER/);
    expect(result.data.error).toMatch(/RETELL_RENEWAL_AGENT_ID/);
    const listed = await api("/api/renewals", { token: adminToken });
    expect(listed.data.renewals.find((item) => item.id === northId).status).toBe("pending");
  });
});

describe("mocked Retell create-phone-call", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("sends the documented Retell request shape after staff confirm", async () => {
    env.RETELL_API_KEY = "test-retell-key";
    env.RETELL_FROM_NUMBER = "+886900000000";
    env.RETELL_RENEWAL_AGENT_ID = "agent-renewal-test";
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({
        url: String(url),
        headers: init.headers,
        body: JSON.parse(init.body)
      });
      return new Response(JSON.stringify({ call_id: "retell-call-north-1" }), {
        status: 201,
        headers: { "Content-Type": "application/json" }
      });
    };

    const placed = await api(`/api/renewals/${northId}/call`, {
      method: "POST",
      token: northToken,
      body: { confirm: true }
    });
    expect(placed.status).toBe(200);
    expect(placed.data.renewal.status).toBe("calling");
    expect(placed.data.renewal.retellCallId).toBe("retell-call-north-1");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.retellai.com/v2/create-phone-call");
    expect(calls[0].headers.Authorization).toBe("Bearer test-retell-key");
    expect(calls[0].body).toMatchObject({
      from_number: "+886900000000",
      to_number: "+886912000101",
      override_agent_id: "agent-renewal-test",
      idempotency_key: `renewal-${northId}-1`,
      metadata: { renewal_id: northId, case_id: "REN-N-1001" }
    });
    expect(calls[0].body.retell_llm_dynamic_variables).toEqual({
      customer_name: "測試房客甲",
      role: "房客",
      property_address: "新北市測試路 1 號",
      lease_end_date: "2027-03-15",
      specialist_name: "測試專員甲",
      case_id: "REN-N-1001"
    });
    for (const value of Object.values(calls[0].body.retell_llm_dynamic_variables)) {
      expect(typeof value).toBe("string");
    }
  });
});

describe("Retell webhook", () => {
  it("rejects bad signatures", async () => {
    env.RETELL_API_KEY = "test-retell-key";
    const raw = JSON.stringify({ event: "call_ended", call: { call_id: "x" } });
    const bad = await worker.fetch(new Request("https://desk.test/retell/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-retell-signature": "v=1,d=deadbeef" },
      body: raw
    }), env, {});
    expect(bad.status).toBe(401);

    const helper = await verifyRetellSignature(raw, "v=1,d=deadbeef", "test-retell-key");
    expect(helper).toBe(false);
  });

  it("maps call_analyzed results and marks no-answer as failed", async () => {
    env.RETELL_API_KEY = "test-retell-key";
    const analyzed = {
      event: "call_analyzed",
      call: {
        call_id: "retell-call-north-1",
        metadata: { renewal_id: northId, case_id: "REN-N-1001" },
        disconnection_reason: "agent_hangup",
        duration_ms: 42000,
        recording_url: "https://example.test/recording-north",
        call_analysis: {
          custom_analysis_data: {
            renewal_intent: "要續約",
            wants_changes: "希望換約日期",
            callback_time: "",
            not_renew_reason: "",
            complaint: false,
            summary: "測試房客甲表示願意續約"
          }
        }
      }
    };
    const raw = JSON.stringify(analyzed);
    const signature = await signRetell(raw, "test-retell-key");
    const ok = await worker.fetch(new Request("https://desk.test/retell/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-retell-signature": signature },
      body: raw
    }), env, {});
    expect(ok.status).toBe(204);

    const listed = await api("/api/renewals", { token: adminToken });
    const north = listed.data.renewals.find((item) => item.id === northId);
    expect(north.status).toBe("done");
    expect(north.renewalIntent).toBe("要續約");
    expect(north.wantsChanges).toBe("希望換約日期");
    expect(north.summary).toBe("測試房客甲表示願意續約");
    expect(north.recordingUrl).toBe("https://example.test/recording-north");
    expect(north.duration).toBe(42);

    const southCall = {
      event: "call_ended",
      call: {
        call_id: "retell-call-south-miss",
        metadata: { renewal_id: southId, case_id: "REN-S-1001" },
        disconnection_reason: "dial_no_answer",
        duration_ms: 0
      }
    };
    const southRaw = JSON.stringify(southCall);
    const southSig = await signRetell(southRaw, "test-retell-key");
    const ended = await worker.fetch(new Request("https://desk.test/retell/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-retell-signature": southSig },
      body: southRaw
    }), env, {});
    expect(ended.status).toBe(204);
    const after = await api("/api/renewals", { token: adminToken });
    const south = after.data.renewals.find((item) => item.id === southId);
    expect(south.status).toBe("failed");
    expect(south.failReason).toBe("no-answer");
  });

  it("creates a sensitive high-priority notification when complaint is true", async () => {
    env.RETELL_API_KEY = "test-retell-key";
    const created = await api("/api/renewals", {
      method: "POST",
      token: adminToken,
      body: {
        caseId: "REN-N-1002",
        role: "房東",
        customerName: "測試房東丙",
        phone: "0912000303",
        propertyAddress: "新北市測試路 3 號",
        county: "新北市",
        leaseEndDate: "2027-04-01",
        specialistName: "測試專員甲"
      }
    });
    expect(created.status).toBe(200);
    const payload = {
      event: "call_analyzed",
      call: {
        call_id: "retell-call-complaint",
        metadata: { renewal_id: created.data.renewal.id },
        disconnection_reason: "user_hangup",
        call_analysis: {
          custom_analysis_data: {
            renewal_intent: "不續約",
            complaint: true,
            summary: "測試房東丙提出客訴"
          }
        }
      }
    };
    const raw = JSON.stringify(payload);
    const signature = await signRetell(raw, "test-retell-key");
    const response = await worker.fetch(new Request("https://desk.test/retell/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-retell-signature": signature },
      body: raw
    }), env, {});
    expect(response.status).toBe(204);
    const notes = await api("/api/notifications", { token: northToken });
    const hit = notes.data.notifications.find((item) => item.kind === "renewal_complaint" && item.body.includes("測試房東丙"));
    expect(hit).toBeTruthy();
    expect(hit.sensitive).toBe(true);
    expect(hit.priority).toBe("high");
    const southNotes = await api("/api/notifications", { token: southToken });
    expect(southNotes.data.notifications.some((item) => item.id === hit.id)).toBe(false);
  });

  it("ignores webhook events for calls that are not on the renewal list", async () => {
    env.RETELL_API_KEY = "test-retell-key";
    const payload = {
      event: "call_analyzed",
      call: {
        call_id: "collection-agent-call",
        metadata: { renewal_id: "missing-renewal" },
        call_analysis: { custom_analysis_data: { summary: "催收通話不該寫入" } }
      }
    };
    const raw = JSON.stringify(payload);
    const signature = await signRetell(raw, "test-retell-key");
    const response = await worker.fetch(new Request("https://desk.test/retell/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-retell-signature": signature },
      body: raw
    }), env, {});
    expect(response.status).toBe(204);
  });
});

describe("CSV import and sync", () => {
  it("imports CSV rows and dedupes by case_id plus role", async () => {
    const csv = [
      "case_id,角色,姓名,電話,地址,縣市,到期日,負責專員",
      "REN-N-2001,房客,測試房客丁,0912000404,新北市測試路 4 號,新北市,2027-03-08,測試專員甲",
      "REN-N-2001,房客,測試房客丁,0912000404,新北市測試路 4 號,新北市,2027-03-08,測試專員甲",
      "REN-N-1001,房客,測試房客甲,0912000101,新北市測試路 1 號,新北市,2027-03-15,測試專員甲"
    ].join("\n");
    const imported = await api("/api/renewals/import", {
      method: "POST",
      token: northToken,
      body: { csv }
    });
    expect(imported.status).toBe(200);
    expect(imported.data.created).toBe(1);
    expect(imported.data.skipped).toBe(2);
    const listed = await api("/api/renewals", { token: northToken });
    expect(listed.data.renewals.filter((item) => item.caseId === "REN-N-2001" && item.role === "房客")).toHaveLength(1);
  });

  it("rejects sync without the callback secret and upserts with it", async () => {
    const denied = await api("/api/renewals/sync", {
      method: "POST",
      body: { rows: [fakeNorth] }
    });
    expect(denied.status).toBe(401);

    const wrong = await api("/api/renewals/sync", {
      method: "POST",
      token: "wrong-secret",
      body: { rows: [fakeNorth] }
    });
    expect(wrong.status).toBe(401);

    const synced = await api("/api/renewals/sync", {
      method: "POST",
      token: "test-callback-secret",
      body: {
        rows: [{
          case_id: "REN-N-1001",
          role: "房客",
          customer_name: "測試房客甲",
          phone: "0912000101",
          property_address: "新北市測試路 1 號 2 樓",
          county: "新北市",
          lease_end_date: "2027-03-15",
          specialist_name: "測試專員甲"
        }, {
          case_id: "REN-C-3001",
          角色: "房東",
          姓名: "測試房東戊",
          電話: "0912000505",
          地址: "臺中市測試路 5 號",
          縣市: "臺中市",
          到期日: "2027-03-18",
          負責專員: "測試專員丙"
        }]
      }
    });
    expect(synced.status).toBe(200);
    expect(synced.data.updated).toBeGreaterThanOrEqual(1);
    expect(synced.data.created).toBeGreaterThanOrEqual(1);
    const listed = await api("/api/renewals", { token: adminToken });
    expect(listed.data.renewals.find((item) => item.caseId === "REN-N-1001").propertyAddress).toContain("2 樓");
    expect(listed.data.renewals.some((item) => item.caseId === "REN-C-3001")).toBe(true);
  });
});

describe("bulk call limit", () => {
  it("rejects more than 10 selected rows", async () => {
    env.RETELL_API_KEY = "test-retell-key";
    env.RETELL_FROM_NUMBER = "+886900000000";
    env.RETELL_RENEWAL_AGENT_ID = "agent-renewal-test";
    const ids = Array.from({ length: 11 }, (_, index) => `missing-${index}`);
    const result = await api("/api/renewals/call-bulk", {
      method: "POST",
      token: adminToken,
      body: { confirm: true, ids }
    });
    expect(result.status).toBe(400);
    expect(result.data.error).toMatch(/10/);
  });
});

describe("request builder", () => {
  it("keeps dynamic variables as strings", () => {
    const body = buildRetellCallBody({
      id: "rid",
      case_id: "C1",
      role: "房客",
      customer_name: "測試",
      phone: "+886912000101",
      property_address: "測試路",
      lease_end_date: "2027-03-01",
      specialist_name: "測試專員"
    }, {
      RETELL_FROM_NUMBER: "+886900000000",
      RETELL_RENEWAL_AGENT_ID: "agent"
    }, 2);
    expect(body.idempotency_key).toBe("renewal-rid-2");
  });
});
