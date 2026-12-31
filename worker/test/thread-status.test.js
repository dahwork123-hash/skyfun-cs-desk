import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../src/index.js";

function desk(name) {
  return env.DESK.getByName(name);
}

function textEvent(userId, text, eventId) {
  return {
    webhookEventId: eventId,
    type: "message",
    replyToken: `reply-${eventId}`,
    source: { type: "user", userId },
    message: { type: "text", id: `msg-${eventId}`, text }
  };
}

async function ingest(stub, userId, text, eventId) {
  return stub.ingestLine({ events: [textEvent(userId, text, eventId)] });
}

async function threadRow(stub, threadId) {
  return runInDurableObject(stub, async (instance) => {
    return instance.ctx.storage.sql.exec("SELECT * FROM threads WHERE id = ?", threadId).toArray()[0];
  });
}

async function insertNormalThread(stub, threadId) {
  await runInDurableObject(stub, async (instance) => {
    const now = Date.now();
    instance.ctx.storage.sql.exec(
      `INSERT INTO threads (
        id, display_name, scope, status, accepted, assignee, region, audience, last_text, last_role, last_at,
        unread, queued_at, ai_enabled, updated_at
      ) VALUES (?, ?, '公司件', 'normal', 1, '王小明', '未分區', '未綁定', '舊一般對話', 'user', ?, 2, NULL, 0, ?)`,
      threadId,
      "舊一般對話",
      now,
      now
    );
  });
}

async function login() {
  const response = await worker.fetch(new Request("https://desk.test/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password: "test-console-password" })
  }), env, {});
  expect(response.status).toBe(200);
  return (await response.json()).token;
}

describe("normal status retirement", () => {
  it("migrates existing normal threads to AI and stays idempotent", async () => {
    const stub = desk("migrate-normal");
    await insertNormalThread(stub, "Umigrate");

    const first = await stub.bootstrap("公司件");
    const migrated = first.threads.find((thread) => thread.id === "Umigrate");
    expect(migrated.status).toBe("ai");
    expect(migrated.accepted).toBe(false);
    expect(first.counts.normal).toBe(0);
    expect(first.counts.ai).toBe(1);
    expect(first.counts.human).toBe(0);
    expect(first.unread["公司件"]).toBe(2);

    const row = await threadRow(stub, "Umigrate");
    expect(row.status).toBe("ai");
    expect(row.ai_enabled).toBe(1);
    expect(row.accepted).toBe(0);
    expect(row.assignee).toBe("");
    expect(row.claimed_by).toBe("");
    expect(row.queued_at).toBeNull();

    await stub.bootstrap("公司件");
    await runInDurableObject(stub, async (instance) => instance.migrateNormalThreads());
    const again = await threadRow(stub, "Umigrate");
    expect(again.status).toBe("ai");
    expect(again.ai_enabled).toBe(1);
    expect(again.accepted).toBe(0);
    expect((await stub.getThread("Umigrate")).thread.status).toBe("ai");
  });

  it("does not create normal threads from ingest, takeover, reply, release, or the retired normal path", async () => {
    const stub = desk("no-normal-paths");
    const userId = "Upaths";

    await ingest(stub, userId, "租金可以在哪裡查？", "e1");
    expect((await threadRow(stub, userId)).status).toBe("ai");

    await ingest(stub, userId, "轉人工", "e2");
    expect((await threadRow(stub, userId)).status).toBe("human");

    await stub.takeover(userId, "王小明");
    expect((await threadRow(stub, userId)).status).toBe("human");

    await stub.reply(userId, "您好，我來協助您。", "王小明");
    expect((await threadRow(stub, userId)).status).toBe("human");

    await stub.release(userId);
    expect((await threadRow(stub, userId)).status).toBe("ai");
    expect((await threadRow(stub, userId)).ai_enabled).toBe(1);

    await ingest(stub, userId, "轉人工", "e3");
    await stub.markNormal(userId);
    const afterNormal = await threadRow(stub, userId);
    expect(afterNormal.status).toBe("ai");
    expect(afterNormal.status).not.toBe("normal");
    expect(afterNormal.ai_enabled).toBe(1);
    expect(afterNormal.accepted).toBe(0);

    const listed = await stub.bootstrap("公司件");
    expect(listed.threads.every((thread) => thread.status === "human" || thread.status === "ai")).toBe(true);
    expect(listed.counts.normal).toBe(0);
  });

  it("seeds demo conversations without a normal status", async () => {
    const stub = desk("seed-no-normal");
    await stub.seedDemo();
    const listed = await stub.bootstrap("公司件");
    expect(listed.threads.length).toBeGreaterThan(0);
    expect(listed.threads.every((thread) => thread.status === "human" || thread.status === "ai")).toBe(true);
    expect(listed.counts.normal).toBe(0);
    expect(listed.counts.human + listed.counts.ai).toBe(listed.threads.length);
    const lead = await threadRow(stub, "demo-lead");
    expect(lead.status).toBe("ai");
    expect(lead.ai_enabled).toBe(1);
  });

  it("keeps the HTTP normal endpoint from writing a normal status", async () => {
    const token = await login();
    const stub = desk("inbox");
    const userId = "Uhttpnormal";
    await ingest(stub, userId, "轉人工", "http-normal-1");

    const response = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}/normal`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ assignee: "王小明" })
    }), env, {});
    expect(response.status).toBe(200);

    const thread = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}`, {
      headers: { Authorization: `Bearer ${token}` }
    }), env, {});
    expect(thread.status).toBe(200);
    const body = await thread.json();
    expect(body.thread.status).toBe("ai");
    expect((await threadRow(stub, userId)).status).not.toBe("normal");

    const boot = await worker.fetch(new Request("https://desk.test/api/bootstrap?scope=公司件", {
      headers: { Authorization: `Bearer ${token}` }
    }), env, {});
    const data = await boot.json();
    expect(data.counts.normal).toBe(0);
    expect(data.threads.every((item) => item.status !== "normal")).toBe(true);
  });
});
