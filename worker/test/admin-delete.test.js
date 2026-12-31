import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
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

async function registerApprove(admin, username, displayName) {
  const registered = await api("/api/register", {
    method: "POST",
    body: { username, password: "password1", displayName }
  });
  expect(registered.status).toBe(200);
  const approved = await api(`/api/users/${username}/approve`, { method: "POST", token: admin, body: {} });
  expect(approved.status).toBe(200);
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

const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQj+hqAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAANSURBVBhXY2BgYPgPAAEEAQBj0XqJAAAAAElFTkSuQmCC";

let adminToken = "";
let staffToken = "";

beforeAll(async () => {
  const admin = await login();
  adminToken = admin.token;
  await registerApprove(adminToken, "demo.delete.staff", "測試刪除客服");
  staffToken = (await login("demo.delete.staff", "password1")).token;
});

describe("admin-only complaint delete", () => {
  it("lets an admin delete a complaint without deleting the conversation", async () => {
    const userId = "Udelete-complaint-admin";
    await ingest(userId, "測試刪除客訴", "delete-complaint-admin-1");
    const created = await api(`/api/threads/${userId}/complaint`, {
      method: "POST",
      token: adminToken,
      body: { level: "C", summary: "待刪除客訴" }
    });
    expect(created.status).toBe(200);
    const id = created.data.complaint.id;

    const staffDenied = await api(`/api/complaints/${id}/delete`, { method: "POST", token: staffToken, body: {} });
    expect(staffDenied.status).toBe(403);

    const missing = await api("/api/complaints/missing-complaint/delete", { method: "POST", token: adminToken, body: {} });
    expect(missing.status).toBe(404);

    const deleted = await api(`/api/complaints/${id}/delete`, { method: "POST", token: adminToken, body: {} });
    expect(deleted.status).toBe(200);
    expect(deleted.data.threadId).toBe(userId);

    const listed = await api("/api/complaints", { token: adminToken });
    expect(listed.data.complaints.some((item) => item.id === id)).toBe(false);
    const thread = await api(`/api/threads/${userId}`, { token: adminToken });
    expect(thread.status).toBe(200);
    expect(thread.data.thread.id).toBe(userId);
  });

  it("lets an admin bulk-delete complaints and rejects staff or unknown ids", async () => {
    const firstUser = "Udelete-complaint-bulk-a";
    const secondUser = "Udelete-complaint-bulk-b";
    await ingest(firstUser, "批次客訴甲", "delete-complaint-bulk-a");
    await ingest(secondUser, "批次客訴乙", "delete-complaint-bulk-b");
    const first = await api(`/api/threads/${firstUser}/complaint`, {
      method: "POST", token: adminToken, body: { level: "B", summary: "批次甲" }
    });
    const second = await api(`/api/threads/${secondUser}/complaint`, {
      method: "POST", token: adminToken, body: { level: "A", summary: "批次乙" }
    });
    const ids = [first.data.complaint.id, second.data.complaint.id];

    expect((await api("/api/complaints/delete-bulk", {
      method: "POST", token: staffToken, body: { ids }
    })).status).toBe(403);
    expect((await api("/api/complaints/delete-bulk", {
      method: "POST", token: adminToken, body: { ids: ["missing-bulk-complaint"] }
    })).status).toBe(404);

    const deleted = await api("/api/complaints/delete-bulk", {
      method: "POST", token: adminToken, body: { ids }
    });
    expect(deleted.status).toBe(200);
    const listed = await api("/api/complaints", { token: adminToken });
    expect(listed.data.complaints.some((item) => ids.includes(item.id))).toBe(false);
    expect((await api(`/api/threads/${firstUser}`, { token: adminToken })).status).toBe(200);
  });
});

describe("admin-only repair delete", () => {
  it("lets an admin delete a repair and its attachments", async () => {
    const userId = "Udelete-repair-admin";
    await ingest(userId, "測試刪除修繕", "delete-repair-admin-1");
    const created = await api("/api/repairs", {
      method: "POST",
      token: adminToken,
      body: { threadId: userId, description: "待刪除修繕", address: "台北市測試路 1 號" }
    });
    expect(created.status).toBe(200);
    const id = created.data.repair.id;
    const attached = await api(`/api/repairs/${id}/attachments`, {
      method: "POST",
      token: adminToken,
      body: { kind: "發票", filename: "invoice.png", contentType: "image/png", data: PNG_B64 }
    });
    expect(attached.status).toBe(200);
    const mediaId = attached.data.attachment.mediaId;

    expect((await api(`/api/repairs/${id}/delete`, { method: "POST", token: staffToken, body: {} })).status).toBe(403);
    expect((await api("/api/repairs/missing-repair/delete", { method: "POST", token: adminToken, body: {} })).status).toBe(404);

    const deleted = await api(`/api/repairs/${id}/delete`, { method: "POST", token: adminToken, body: {} });
    expect(deleted.status).toBe(200);
    expect((await api(`/api/repairs/${id}`, { token: adminToken })).status).toBe(404);
    expect((await api(`/api/media/${mediaId}`, { token: adminToken })).status).toBe(404);
    expect((await api(`/api/threads/${userId}`, { token: adminToken })).status).toBe(200);
  });
});

describe("admin-only notification delete", () => {
  it("lets an admin delete one notification and clear read notifications", async () => {
    const created = await api("/api/notifications", {
      method: "POST",
      token: adminToken,
      body: { kind: "info", title: "待刪除通知", body: "測試刪除" }
    });
    // Staff session cannot create via callback-only route; create through the desk object.
    const note = created.status === 200
      ? created.data.notification
      : await desk().createNotification({ kind: "info", title: "待刪除通知", body: "測試刪除", repairId: "", threadId: "" });
    const listed = await api("/api/notifications", { token: adminToken });
    const target = listed.data.notifications.find((item) => item.title === "待刪除通知") || note;
    expect(target?.id).toBeTruthy();

    expect((await api(`/api/notifications/${target.id}/delete`, { method: "POST", token: staffToken, body: {} })).status).toBe(403);
    expect((await api("/api/notifications/missing-note/delete", { method: "POST", token: adminToken, body: {} })).status).toBe(404);

    const deleted = await api(`/api/notifications/${target.id}/delete`, { method: "POST", token: adminToken, body: {} });
    expect(deleted.status).toBe(200);

    const keep = await desk().createNotification({ kind: "info", title: "保留未讀通知", body: "未讀", repairId: "", threadId: "" });
    const gone = await desk().createNotification({ kind: "info", title: "清除已讀通知", body: "已讀", repairId: "", threadId: "" });
    expect((await api(`/api/notifications/${gone.id}/read`, { method: "POST", token: adminToken, body: {} })).status).toBe(200);

    expect((await api("/api/notifications/clear-read", { method: "POST", token: staffToken, body: {} })).status).toBe(403);
    const cleared = await api("/api/notifications/clear-read", { method: "POST", token: adminToken, body: {} });
    expect(cleared.status).toBe(200);
    expect(cleared.data.deleted).toBeGreaterThanOrEqual(1);

    const after = await api("/api/notifications", { token: adminToken });
    expect(after.data.notifications.some((item) => item.id === gone.id)).toBe(false);
    expect(after.data.notifications.some((item) => item.id === keep.id)).toBe(true);
  });
});

describe("admin-only renewal delete", () => {
  it("lets an admin delete renewal rows but not calling rows", async () => {
    const pending = await api("/api/renewals", {
      method: "POST",
      token: adminToken,
      body: {
        caseId: "REN-DEL-1001",
        role: "房客",
        customerName: "測試刪除房客",
        phone: "0912000303",
        propertyAddress: "新北市刪除路 3 號",
        county: "新北市",
        leaseEndDate: "2027-04-01",
        specialistName: "測試專員"
      }
    });
    expect(pending.status).toBe(200);
    const pendingId = pending.data.renewal.id;

    const calling = await api("/api/renewals", {
      method: "POST",
      token: adminToken,
      body: {
        caseId: "REN-DEL-1002",
        role: "房東",
        customerName: "測試撥打中房東",
        phone: "0912000404",
        propertyAddress: "新北市刪除路 4 號",
        county: "新北市",
        leaseEndDate: "2027-04-02",
        specialistName: "測試專員"
      }
    });
    expect(calling.status).toBe(200);
    const callingId = calling.data.renewal.id;
    await runInDurableObject(desk(), async (instance) => {
      instance.ctx.storage.sql.exec("UPDATE renewal_calls SET status = 'calling' WHERE id = ?", callingId);
    });

    expect((await api(`/api/renewals/${pendingId}/delete`, { method: "POST", token: staffToken, body: {} })).status).toBe(403);
    expect((await api("/api/renewals/missing-renewal/delete", { method: "POST", token: adminToken, body: {} })).status).toBe(404);
    expect((await api(`/api/renewals/${callingId}/delete`, { method: "POST", token: adminToken, body: {} })).status).toBe(409);

    const deleted = await api(`/api/renewals/${pendingId}/delete`, { method: "POST", token: adminToken, body: {} });
    expect(deleted.status).toBe(200);

    const extra = await api("/api/renewals", {
      method: "POST",
      token: adminToken,
      body: {
        caseId: "REN-DEL-1003",
        role: "房客",
        customerName: "測試批次刪除",
        phone: "0912000505",
        propertyAddress: "新北市刪除路 5 號",
        county: "新北市",
        leaseEndDate: "2027-04-03",
        specialistName: "測試專員"
      }
    });
    expect((await api("/api/renewals/delete-bulk", {
      method: "POST", token: staffToken, body: { ids: [extra.data.renewal.id] }
    })).status).toBe(403);
    expect((await api("/api/renewals/delete-bulk", {
      method: "POST", token: adminToken, body: { ids: ["missing-bulk-renewal"] }
    })).status).toBe(404);

    const bulk = await api("/api/renewals/delete-bulk", {
      method: "POST", token: adminToken, body: { ids: [extra.data.renewal.id, callingId] }
    });
    expect(bulk.status).toBe(200);
    expect(bulk.data.skipped).toContain(callingId);

    const listed = await api("/api/renewals", { token: adminToken });
    expect(listed.data.renewals.some((item) => item.id === pendingId)).toBe(false);
    expect(listed.data.renewals.some((item) => item.id === extra.data.renewal.id)).toBe(false);
    expect(listed.data.renewals.some((item) => item.id === callingId)).toBe(true);
  });
});
