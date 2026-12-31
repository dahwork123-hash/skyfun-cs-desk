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

async function expireHumanIdle(stub, threadId) {
  await runInDurableObject(stub, async (instance) => {
    instance.ctx.storage.sql.exec(
      "UPDATE threads SET human_deadline = ? WHERE id = ?",
      Date.now() - 1,
      threadId
    );
    await instance.scheduleAlarm();
    await instance.alarm();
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

function expectClearedOwner(row) {
  expect(row.status).toBe("ai");
  expect(row.accepted).toBe(0);
  expect(row.assignee).toBe("");
  expect(row.claimed_by).toBe("");
  expect(row.queued_at).toBeNull();
  expect(row.ai_enabled).toBe(1);
}

describe("assignee cleanup when human takeover ends", () => {
  it("clears assignee and claimed_by when staff presses 交回 AI", async () => {
    const stub = desk("cleanup-release");
    const userId = "Urelease";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.takeover(userId, "王小明");
    const taken = await threadRow(stub, userId);
    expect(taken.assignee).toBe("王小明");
    expect(taken.claimed_by).toBe("王小明");
    expect(taken.queued_at).toBeTruthy();

    await stub.release(userId);
    expectClearedOwner(await threadRow(stub, userId));
    const view = await stub.getThread(userId);
    expect(view.thread.assignee).toBe("");
    expect(view.thread.claimedBy).toBe("");
    expect(view.thread.accepted).toBe(false);
  });

  it("clears owner fields on the legacy /normal path", async () => {
    const stub = desk("cleanup-normal");
    const userId = "Unormal";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.takeover(userId, "王小明");
    await stub.markNormal(userId);
    expectClearedOwner(await threadRow(stub, userId));
  });

  it("clears owner fields after the 30-minute idle return", async () => {
    const stub = desk("cleanup-idle");
    const userId = "Uidle";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.takeover(userId, "王小明");
    await stub.reply(userId, "您好，我來協助您。", "王小明");
    await expireHumanIdle(stub, userId);
    expectClearedOwner(await threadRow(stub, userId));
  });

  it("clears leftover owner fields when migrating a normal thread back to AI", async () => {
    const stub = desk("cleanup-migrate");
    await runInDurableObject(stub, async (instance) => {
      const now = Date.now();
      instance.ctx.storage.sql.exec(
        `INSERT INTO threads (
          id, display_name, scope, status, accepted, assignee, claimed_by, region, audience, last_text, last_role, last_at,
          unread, queued_at, ai_enabled, updated_at
        ) VALUES (?, ?, '公司件', 'normal', 1, '王小明', '王小明', '未分區', '未綁定', '舊一般對話', 'user', ?, 0, ?, 0, ?)`,
        "Umigrateowner",
        "測試舊對話",
        now,
        now,
        now
      );
    });
    await stub.bootstrap("公司件");
    expectClearedOwner(await threadRow(stub, "Umigrateowner"));
  });

  it("clears owner fields through the HTTP release and normal routes", async () => {
    const token = await login();
    const stub = desk("inbox");
    await ingest(stub, "Uhttprelease", "轉人工", "http-rel-1");
    await stub.takeover("Uhttprelease", "王小明");

    const released = await worker.fetch(new Request("https://desk.test/api/threads/Uhttprelease/release", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: "{}"
    }), env, {});
    expect(released.status).toBe(200);
    expectClearedOwner(await threadRow(stub, "Uhttprelease"));

    await ingest(stub, "Uhttpnormal2", "轉人工", "http-nor-1");
    await stub.takeover("Uhttpnormal2", "王小明");
    const normal = await worker.fetch(new Request("https://desk.test/api/threads/Uhttpnormal2/normal", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: "{}"
    }), env, {});
    expect(normal.status).toBe(200);
    expectClearedOwner(await threadRow(stub, "Uhttpnormal2"));
  });
});
