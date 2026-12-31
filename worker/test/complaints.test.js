import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../src/index.js";

function desk() {
  return env.DESK.getByName("inbox");
}

async function api(path, { method = "GET", token, body } = {}) {
  const init = { method, headers: {} };
  if (token) init.headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = typeof body === "string" ? body : JSON.stringify(body);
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

async function ingest(userId, text, eventId) {
  return desk().ingestLine({
    events: [{
      webhookEventId: eventId,
      type: "message",
      replyToken: `reply-${eventId}`,
      source: { type: "user", userId },
      message: { type: "text", id: `msg-${eventId}`, text }
    }]
  });
}

describe("complaint statuses and list filters", () => {
  it("accepts 待處理, 處理中 and 已結案, and rejects unknown values", async () => {
    const admin = await login();
    const userId = "Ucomplaint-status";
    await ingest(userId, "測試客訴：回覆太慢", "complaint-status-1");
    const created = await api(`/api/threads/${userId}/complaint`, {
      method: "POST",
      token: admin.token,
      body: { level: "C", summary: "測試回覆延遲", category: "服務" }
    });
    expect(created.status).toBe(200);
    expect(created.data.complaint.status).toBe("待處理");
    expect(created.data.complaint.triggerMessageIds.length).toBeGreaterThan(0);

    const id = created.data.complaint.id;
    const processing = await api(`/api/complaints/${id}`, {
      method: "POST",
      token: admin.token,
      body: { status: "處理中" }
    });
    expect(processing.status).toBe(200);
    expect(processing.data.complaint.status).toBe("處理中");

    const closed = await api(`/api/complaints/${id}`, {
      method: "POST",
      token: admin.token,
      body: { status: "已結案" }
    });
    expect(closed.status).toBe(200);
    expect(closed.data.complaint.status).toBe("已結案");

    const reopened = await api(`/api/complaints/${id}`, {
      method: "POST",
      token: admin.token,
      body: { status: "待處理" }
    });
    expect(reopened.status).toBe(200);
    expect(reopened.data.complaint.status).toBe("待處理");

    const invalid = await api(`/api/complaints/${id}`, {
      method: "POST",
      token: admin.token,
      body: { status: "已完成" }
    });
    expect(invalid.status).toBe(400);
    expect(invalid.data.error).toMatch(/待處理、處理中 或 已結案/);
  });

  it("filters the complaint list by status and returns live status counts", async () => {
    const admin = await login();
    const pendingId = "Ucomplaint-pending";
    const workingId = "Ucomplaint-working";
    const closedId = "Ucomplaint-closed";
    await ingest(pendingId, "測試待處理客訴", "complaint-pending-1");
    await ingest(workingId, "測試處理中客訴", "complaint-working-1");
    await ingest(closedId, "測試已結案客訴", "complaint-closed-1");

    const pending = await api(`/api/threads/${pendingId}/complaint`, {
      method: "POST", token: admin.token, body: { level: "B", summary: "待處理案件" }
    });
    const working = await api(`/api/threads/${workingId}/complaint`, {
      method: "POST", token: admin.token, body: { level: "A", summary: "處理中案件" }
    });
    const closed = await api(`/api/threads/${closedId}/complaint`, {
      method: "POST", token: admin.token, body: { level: "C", summary: "已結案案件" }
    });
    expect(pending.status).toBe(200);
    expect(working.status).toBe(200);
    expect(closed.status).toBe(200);

    expect((await api(`/api/complaints/${working.data.complaint.id}`, {
      method: "POST", token: admin.token, body: { status: "處理中" }
    })).status).toBe(200);
    expect((await api(`/api/complaints/${closed.data.complaint.id}`, {
      method: "POST", token: admin.token, body: { status: "已結案" }
    })).status).toBe(200);

    const pendingList = await api("/api/complaints?status=" + encodeURIComponent("待處理"), { token: admin.token });
    expect(pendingList.status).toBe(200);
    expect(pendingList.data.complaints.every((item) => item.status === "待處理")).toBe(true);
    expect(pendingList.data.complaints.some((item) => item.id === pending.data.complaint.id)).toBe(true);
    expect(pendingList.data.complaints.some((item) => item.id === working.data.complaint.id)).toBe(false);

    const workingList = await api("/api/complaints?status=" + encodeURIComponent("處理中"), { token: admin.token });
    expect(workingList.data.complaints.some((item) => item.id === working.data.complaint.id)).toBe(true);
    expect(workingList.data.complaints.every((item) => item.status === "處理中")).toBe(true);

    const closedList = await api("/api/complaints?status=" + encodeURIComponent("已結案"), { token: admin.token });
    expect(closedList.data.complaints.some((item) => item.id === closed.data.complaint.id)).toBe(true);
    expect(closedList.data.complaints.every((item) => item.status === "已結案")).toBe(true);

    const all = await api("/api/complaints", { token: admin.token });
    expect(all.data.counts.待處理).toBeGreaterThanOrEqual(1);
    expect(all.data.counts.處理中).toBeGreaterThanOrEqual(1);
    expect(all.data.counts.已結案).toBeGreaterThanOrEqual(1);
    expect(all.data.counts.all).toBe(all.data.counts.待處理 + all.data.counts.處理中 + all.data.counts.已結案);

    const graded = await api("/api/complaints?level=A", { token: admin.token });
    expect(graded.data.counts.處理中).toBeGreaterThanOrEqual(1);
    expect(graded.data.complaints.every((item) => item.level === "A")).toBe(true);
  });
});
