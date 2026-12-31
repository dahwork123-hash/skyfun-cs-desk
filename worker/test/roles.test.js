import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import worker from "../src/index.js";
import { threadAllowed } from "../src/roster.js";

const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde
]);

function desk() {
  return env.DESK.getByName("inbox");
}

async function api(path, { method = "GET", token, body, headers } = {}) {
  const init = { method, headers: { ...(headers || {}) } };
  if (token) init.headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !(body instanceof Uint8Array) && !(body instanceof ArrayBuffer)) {
    init.headers["Content-Type"] = "application/json";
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

const ids = {
  north: "UroleNorth01",
  south: "UroleSouth01",
  taipei: "UroleTaipei01",
  open: "UrolePublic01"
};

let adminToken = "";
let northToken = "";
let southToken = "";
let noneToken = "";
let superToken = "";
let promotedToken = "";
let northMedia = "";
let southMedia = "";
let northRepair = "";
let southRepair = "";
let northComplaint = "";
let southComplaint = "";
let southUpload = "";
let southNote = "";

beforeAll(async () => {
  const admin = await login();
  adminToken = admin.token;
  expect(admin.user.role).toBe("admin");

  await registerApprove(adminToken, "demo.staff.north", "測試北區");
  await registerApprove(adminToken, "demo.staff.south", "測試南區");
  await registerApprove(adminToken, "demo.staff.none", "測試未對應");
  await registerApprove(adminToken, "demo.super.ns", "測試主管");
  await registerApprove(adminToken, "demo.admin.user", "測試管理員");

  expect((await api("/api/users/demo.staff.north/roster", {
    method: "POST", token: adminToken, body: { specialist: "唐郁琳" }
  })).status).toBe(200);
  expect((await api("/api/users/demo.staff.south/roster", {
    method: "POST", token: adminToken, body: { specialist: "陳怡均" }
  })).status).toBe(200);
  expect((await api("/api/users/demo.super.ns/role", {
    method: "POST", token: adminToken, body: { role: "supervisor", supervisorCounties: ["新北市", "高雄市"] }
  })).status).toBe(200);
  expect((await api("/api/users/demo.admin.user/role", {
    method: "POST", token: adminToken, body: { role: "admin" }
  })).status).toBe(200);

  northToken = (await login("demo.staff.north", "password1")).token;
  southToken = (await login("demo.staff.south", "password1")).token;
  noneToken = (await login("demo.staff.none", "password1")).token;
  superToken = (await login("demo.super.ns", "password1")).token;
  promotedToken = (await login("demo.admin.user", "password1")).token;

  await ingest(ids.north, "轉人工 北區測試", "role-e-north");
  await ingest(ids.south, "轉人工 南區測試", "role-e-south");
  await ingest(ids.taipei, "轉人工 臺北測試", "role-e-taipei");
  await ingest(ids.open, "轉人工 公共測試", "role-e-public");
  await desk().setThreadCounty(ids.north, { county: "新北市" });
  await desk().setThreadCounty(ids.south, { county: "高雄市" });
  await desk().setThreadCounty(ids.taipei, { county: "臺北市" });

  northMedia = await runInDurableObject(desk(), (instance) => instance.saveMedia(ids.north, "image/png", PNG));
  southMedia = await runInDurableObject(desk(), (instance) => instance.saveMedia(ids.south, "image/png", PNG));

  northRepair = (await api("/api/repairs", {
    method: "POST",
    token: adminToken,
    body: { threadId: ids.north, description: "測試北區修繕", mediaIds: [northMedia] }
  })).data.repair.id;
  southRepair = (await api("/api/repairs", {
    method: "POST",
    token: adminToken,
    body: { threadId: ids.south, description: "測試南區修繕", mediaIds: [southMedia] }
  })).data.repair.id;

  northComplaint = (await api(`/api/threads/${ids.north}/complaint`, {
    method: "POST", token: adminToken, body: { level: "B", summary: "測試北區客訴" }
  })).data.complaint.id;
  southComplaint = (await api(`/api/threads/${ids.south}/complaint`, {
    method: "POST", token: adminToken, body: { level: "A", summary: "測試南區客訴" }
  })).data.complaint.id;

  const started = await api(`/api/threads/${ids.south}/uploads`, {
    method: "POST",
    token: adminToken,
    body: { filename: "south.png", contentType: "image/png", kind: "image", byteLength: PNG.byteLength }
  });
  expect(started.status).toBe(200);
  southUpload = started.data.id;

  const notes = await api("/api/notifications", { token: adminToken });
  southNote = (notes.data.notifications || []).find((item) => item.threadId === ids.south)?.id || "";
});

describe("account roles and migration", () => {
  it("migrates existing approved users to staff and stores supervisor counties", async () => {
    const listed = await api("/api/users", { token: adminToken });
    const north = listed.data.users.find((user) => user.username === "demo.staff.north");
    const supervisor = listed.data.users.find((user) => user.username === "demo.super.ns");
    expect(north.role).toBe("staff");
    expect(supervisor.role).toBe("supervisor");
    expect(supervisor.supervisorCounties).toEqual(["新北市", "高雄市"]);

    await runInDurableObject(desk(), (instance) => {
      instance.ctx.storage.sql.exec("UPDATE users SET role = 'user' WHERE username = ?", "demo.staff.none");
      instance.migrateAccountRoles();
      const row = instance.ctx.storage.sql.exec("SELECT role, supervisor_counties FROM users WHERE username = ?", "demo.staff.none").toArray()[0];
      expect(row.role).toBe("staff");
      expect(row.supervisor_counties).toBe("[]");
    });
  });

  it("keeps the console admin login and lets a promoted admin manage roles", async () => {
    const me = await api("/api/me", { token: promotedToken });
    expect(me.data.user.role).toBe("admin");
    const listed = await api("/api/users", { token: promotedToken });
    expect(listed.status).toBe(200);
    const changed = await api("/api/users/demo.staff.none/role", {
      method: "POST",
      token: promotedToken,
      body: { role: "staff" }
    });
    expect(changed.status).toBe(200);
  });

  it("rejects role changes from staff and supervisors", async () => {
    const staff = await api("/api/users/demo.staff.south/role", {
      method: "POST", token: northToken, body: { role: "admin" }
    });
    const supervisor = await api("/api/users/demo.staff.south/role", {
      method: "POST", token: superToken, body: { role: "supervisor", supervisorCounties: ["臺北市"] }
    });
    expect(staff.status).toBe(403);
    expect(supervisor.status).toBe(403);
  });
});

describe("role matrix for lists and bootstrap", () => {
  it("filters bootstrap threads and counts to the staff member's allowed set", async () => {
    const north = await api("/api/bootstrap?scope=公司件&view=all", { token: northToken });
    const idsSeen = north.data.threads.map((thread) => thread.id);
    expect(idsSeen).toEqual(expect.arrayContaining([ids.north, ids.open]));
    expect(idsSeen).not.toContain(ids.south);
    expect(idsSeen).not.toContain(ids.taipei);
    expect(north.data.counts.human + north.data.counts.ai).toBe(north.data.threads.length);

    const allAdmin = await api("/api/bootstrap?scope=公司件&view=all", { token: adminToken });
    expect(allAdmin.data.threads.map((thread) => thread.id)).toEqual(expect.arrayContaining([
      ids.north, ids.south, ids.taipei, ids.open
    ]));
  });

  it("lets unmapped staff see only public threads plus threads they own", async () => {
    const before = await api("/api/bootstrap?scope=公司件&view=all", { token: noneToken });
    const seen = before.data.threads.map((thread) => thread.id);
    expect(seen).toContain(ids.open);
    expect(seen).not.toContain(ids.north);
    expect(seen).not.toContain(ids.south);
    expect(before.data.routing.unmapped).toBe(true);

    await desk().takeover(ids.south, "測試未對應");
    const after = await api("/api/bootstrap?scope=公司件&view=all", { token: noneToken });
    expect(after.data.threads.map((thread) => thread.id)).toContain(ids.south);
    await desk().release(ids.south);
  });

  it("lets a supervisor see assigned counties and public threads only", async () => {
    const data = await api("/api/bootstrap?scope=公司件&view=all", { token: superToken });
    const seen = data.data.threads.map((thread) => thread.id);
    expect(seen).toEqual(expect.arrayContaining([ids.north, ids.south, ids.open]));
    expect(seen).not.toContain(ids.taipei);
    expect(data.data.user.role).toBe("supervisor");
  });

  it("filters repairs, complaints and notifications on the server", async () => {
    const repairs = await api("/api/repairs", { token: northToken });
    const repairIds = repairs.data.repairs.map((item) => item.id);
    expect(repairIds).toContain(northRepair);
    expect(repairIds).not.toContain(southRepair);

    const complaints = await api("/api/complaints", { token: northToken });
    const complaintIds = complaints.data.complaints.map((item) => item.id);
    expect(complaintIds).toContain(northComplaint);
    expect(complaintIds).not.toContain(southComplaint);

    const notes = await api("/api/notifications", { token: northToken });
    expect(notes.data.notifications.some((item) => item.threadId === ids.south)).toBe(false);
    expect(notes.data.notifications.some((item) => item.threadId === ids.north)).toBe(true);
  });
});

describe("single-item 403 or 404 outside scope", () => {
  it("blocks staff from reading or changing another region's thread", async () => {
    const paths = [
      ["GET", `/api/threads/${ids.south}`],
      ["POST", `/api/threads/${ids.south}/read`, {}],
      ["POST", `/api/threads/${ids.south}/reply`, { text: "不該送出" }],
      ["POST", `/api/threads/${ids.south}/takeover`, {}],
      ["POST", `/api/threads/${ids.south}/release`, {}],
      ["POST", `/api/threads/${ids.south}/sensitive`, { sensitive: true }],
      ["POST", `/api/threads/${ids.south}/county`, { county: "新北市" }],
      ["POST", `/api/threads/${ids.south}/meta`, { audience: "房客" }]
    ];
    for (const [method, path, body] of paths) {
      const result = await api(path, { method, token: northToken, body });
      expect([403, 404]).toContain(result.status);
    }
    const allowed = await api(`/api/threads/${ids.north}`, { token: northToken });
    expect(allowed.status).toBe(200);
    const publicThread = await api(`/api/threads/${ids.open}`, { token: northToken });
    expect(publicThread.status).toBe(200);
  });

  it("blocks repairs, complaints, media, attachments and notification open", async () => {
    expect([403, 404]).toContain((await api(`/api/repairs/${southRepair}`, { token: northToken })).status);
    expect([403, 404]).toContain((await api(`/api/repairs/${southRepair}`, {
      method: "POST", token: northToken, body: { note: "越權" }
    })).status);
    expect([403, 404]).toContain((await api(`/api/repairs/${southRepair}/attachments`, {
      method: "POST", token: northToken, body: { kind: "其他", mediaId: southMedia }
    })).status);
    expect([403, 404]).toContain((await api(`/api/complaints/${southComplaint}`, {
      method: "POST", token: northToken, body: { note: "越權" }
    })).status);
    expect([403, 404]).toContain((await api(`/api/media/${southMedia}`, { token: northToken })).status);
    expect((await api(`/api/media/${northMedia}`, { token: northToken })).status).toBe(200);
    expect([403, 404]).toContain((await api(`/api/uploads/${southUpload}/chunks/0`, {
      method: "PUT",
      token: northToken,
      body: PNG,
      headers: { "Content-Type": "application/octet-stream" }
    })).status);
    if (southNote) {
      expect([403, 404]).toContain((await api(`/api/notifications/${southNote}/read`, {
        method: "POST", token: northToken, body: {}
      })).status);
    }
  });

  it("lets a supervisor open threads in assigned counties and blocks the rest", async () => {
    expect((await api(`/api/threads/${ids.north}`, { token: superToken })).status).toBe(200);
    expect((await api(`/api/threads/${ids.south}`, { token: superToken })).status).toBe(200);
    expect([403, 404]).toContain((await api(`/api/threads/${ids.taipei}`, { token: superToken })).status);
    expect((await api(`/api/repairs/${northRepair}`, { token: superToken })).status).toBe(200);
  });
});

describe("reassignment grants access", () => {
  it("lets a supervisor reassign within counties and gives the assignee access", async () => {
    const denied = await api(`/api/threads/${ids.taipei}/reassign`, {
      method: "POST", token: northToken, body: { username: "demo.staff.north" }
    });
    expect(denied.status).toBe(403);

    const moved = await api(`/api/threads/${ids.north}/reassign`, {
      method: "POST", token: superToken, body: { username: "demo.staff.south" }
    });
    expect(moved.status).toBe(200);
    expect((await api(`/api/threads/${ids.north}`, { token: southToken })).status).toBe(200);
    expect((await api(`/api/repairs/${northRepair}`, { token: southToken })).status).toBe(200);
    expect((await api(`/api/media/${northMedia}`, { token: southToken })).status).toBe(200);

    const cross = await api(`/api/threads/${ids.taipei}/reassign`, {
      method: "POST", token: adminToken, body: { username: "demo.staff.north" }
    });
    expect(cross.status).toBe(200);
    expect((await api(`/api/threads/${ids.taipei}`, { token: northToken })).status).toBe(200);
  });
});

describe("grok callback stays unrestricted", () => {
  it("still accepts county binding and replies with the callback secret", async () => {
    const county = await api(`/api/threads/${ids.open}/county`, {
      method: "POST",
      token: "test-callback-secret",
      body: { county: "新竹縣" }
    });
    expect(county.status).toBe(200);
    const reply = await api("/api/grok/reply", {
      method: "POST",
      token: "test-callback-secret",
      body: { threadId: ids.open, reply: "測試回覆", handoff: true }
    });
    expect(reply.status).toBe(200);
    await desk().setThreadCounty(ids.open, { county: "公共區" });
  });
});

describe("access helper", () => {
  it("treats owned threads as visible even outside the staff counties", () => {
    const staff = { username: "demo.staff.north", displayName: "測試北區", role: "staff" };
    const routing = { specialist: "唐郁琳", counties: ["新北市", "桃園市", "基隆市"] };
    expect(threadAllowed({ county: "高雄市", claimedBy: "測試北區" }, staff, routing)).toBe(true);
    expect(threadAllowed({ county: "高雄市", claimedBy: "" }, staff, routing)).toBe(false);
    expect(threadAllowed({ county: "", claimedBy: "" }, staff, routing)).toBe(true);
  });
});
