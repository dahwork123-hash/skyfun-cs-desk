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

describe("assignee cleanup", () => {
  it("clears claimed_by and assignee on 交回 AI", async () => {
    const stub = desk("cleanup-release");
    const userId = "Urelease";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.takeover(userId, "王小明");
    await stub.release(userId);
    const row = await threadRow(stub, userId);
    expect(row.status).toBe("ai");
    expect(row.accepted).toBe(0);
    expect(row.assignee).toBe("");
    expect(row.claimed_by).toBe("");
    expect(row.queued_at).toBeNull();
  });

  it("clears claimed_by and assignee on the legacy normal route", async () => {
    const stub = desk("cleanup-normal");
    const userId = "Unormal";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.takeover(userId, "王小明");
    await stub.markNormal(userId);
    const row = await threadRow(stub, userId);
    expect(row.status).toBe("ai");
    expect(row.assignee).toBe("");
    expect(row.claimed_by).toBe("");
    expect(row.accepted).toBe(0);
  });

  it("clears claimed_by and assignee on idle return", async () => {
    const stub = desk("cleanup-idle");
    const userId = "Uidle";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.takeover(userId, "王小明");
    await expireHumanIdle(stub, userId);
    const row = await threadRow(stub, userId);
    expect(row.status).toBe("ai");
    expect(row.assignee).toBe("");
    expect(row.claimed_by).toBe("");
    expect(row.accepted).toBe(0);
    expect(row.queued_at).toBeNull();
  });

  it("clears leftover claim fields when a customer message revives AI", async () => {
    const stub = desk("cleanup-revive");
    const userId = "Urevive";
    await ingest(stub, userId, "租金可以在哪裡查？", "e1");
    await stub.grokReply({ threadId: userId, handoff: true, reason: "需要人工" });
    await stub.takeover(userId, "王小明");
    await runInDurableObject(stub, async (instance) => {
      instance.ctx.storage.sql.exec(
        "UPDATE threads SET status = 'ai', ai_enabled = 1, accepted = 0, claimed_by = '王小明', assignee = '王小明' WHERE id = ?",
        userId
      );
    });
    await ingest(stub, userId, "還在嗎", "e2");
    const row = await threadRow(stub, userId);
    expect(row.status).toBe("ai");
    expect(row.claimed_by).toBe("");
    expect(row.assignee).toBe("");
  });

  it("does not treat a stale claimed_by as a successful takeover", async () => {
    const stub = desk("stale-claim");
    const userId = "Ustale";
    await ingest(stub, userId, "租金可以在哪裡查？", "e1");
    await runInDurableObject(stub, async (instance) => {
      instance.ctx.storage.sql.exec(
        "UPDATE threads SET claimed_by = '王小明', assignee = '王小明', status = 'ai', ai_enabled = 1, accepted = 0 WHERE id = ?",
        userId
      );
    });
    const result = await stub.takeover(userId, "呂佩臻");
    expect(result.alreadyClaimed).toBeFalsy();
    expect(result.stoppedAi).toBe(true);
    expect(result.claimedBy).toBe("呂佩臻");
    const row = await threadRow(stub, userId);
    expect(row.status).toBe("human");
    expect(row.ai_enabled).toBe(0);
    expect(row.accepted).toBe(1);
    expect(row.claimed_by).toBe("呂佩臻");
    expect(row.assignee).toBe("呂佩臻");
  });

  it("returns the real already-claimed result while a human still holds the thread", async () => {
    const stub = desk("held-claim");
    const userId = "Uheld";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.takeover(userId, "王小明");
    const second = await stub.takeover(userId, "呂佩臻");
    expect(second.alreadyClaimed).toBe(true);
    expect(second.claimedBy).toBe("王小明");
    expect(second.message).toBe("已由王小明接手");
    const row = await threadRow(stub, userId);
    expect(row.claimed_by).toBe("王小明");
    expect(row.ai_enabled).toBe(0);
  });
});

describe("sensitive threads", () => {
  it("auto-flags keyword handoff and skips idle return", async () => {
    const stub = desk("sensitive-keyword");
    const userId = "Ukeyword";
    await ingest(stub, userId, "我想解約並拿回押金", "e1");
    await stub.grokReply({ threadId: userId, handoff: true, reason: "合約問題" });
    const flagged = await stub.getThread(userId);
    expect(flagged.thread.status).toBe("human");
    expect(flagged.thread.sensitive).toBe(true);

    await expireHumanIdle(stub, userId);
    const after = await stub.getThread(userId);
    expect(after.thread.status).toBe("human");
    expect(after.thread.sensitive).toBe(true);
    const notes = await stub.listNotifications("admin");
    expect(notes.notifications.filter((item) => item.kind === "overdue" && item.threadId === userId)).toHaveLength(1);
  });

  it("creates at most one overdue notification per idle window", async () => {
    const stub = desk("sensitive-once");
    const userId = "Uonce";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.setThreadSensitive(userId, { sensitive: true, reason: "人工標記" });
    await expireHumanIdle(stub, userId);
    await runInDurableObject(stub, async (instance) => {
      await instance.alarm();
    });
    const notes = await stub.listNotifications("admin");
    expect(notes.notifications.filter((item) => item.kind === "overdue" && item.threadId === userId)).toHaveLength(1);
  });

  it("accepts sensitive and category on the Grok callback handoff", async () => {
    const token = "test-callback-secret";
    const stub = desk("inbox");
    const userId = "Ugrokflag";
    await ingest(stub, userId, "想確認一件事", "e-grok-1");
    const response = await worker.fetch(new Request("https://desk.test/api/grok/reply", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        threadId: userId,
        handoff: true,
        reason: "需要人工",
        sensitive: true,
        category: "報價"
      })
    }), env, {});
    expect(response.status).toBe(200);
    const thread = await stub.getThread(userId);
    expect(thread.thread.sensitive).toBe(true);
    expect(thread.thread.sensitiveReason).toContain("報價");
  });

  it("lets staff toggle the sensitive flag", async () => {
    const stub = desk("sensitive-toggle");
    const userId = "Utoggle";
    await ingest(stub, userId, "轉人工", "e1");
    const on = await stub.setThreadSensitive(userId, { sensitive: true });
    expect(on.sensitive).toBe(true);
    expect((await stub.getThread(userId)).thread.sensitive).toBe(true);
    const off = await stub.setThreadSensitive(userId, { sensitive: false });
    expect(off.sensitive).toBe(false);
    expect((await stub.getThread(userId)).thread.sensitive).toBe(false);
  });

  it("persists the staff sensitive toggle over HTTP", async () => {
    const token = await login();
    const stub = desk("inbox");
    const userId = "Utogglehttp";
    await ingest(stub, userId, "轉人工", "http-toggle-1");
    const on = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}/sensitive`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ sensitive: true })
    }), env, {});
    expect(on.status).toBe(200);
    const onBody = await on.json();
    expect(onBody.sensitive).toBe(true);
    const thread = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}`, {
      headers: { Authorization: `Bearer ${token}` }
    }), env, {});
    expect((await thread.json()).thread.sensitive).toBe(true);
  });

  it("clears the sensitive flag on manual 交回 AI", async () => {
    const stub = desk("sensitive-release");
    const userId = "Urel";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.setThreadSensitive(userId, { sensitive: true, reason: "人工標記" });
    await stub.release(userId);
    const row = await threadRow(stub, userId);
    expect(row.status).toBe("ai");
    expect(row.sensitive).toBe(0);
    expect(row.sensitive_reason).toBe("");
    expect((await stub.getThread(userId)).thread.sensitive).toBe(false);
  });

  it("flags a thread when a complaint record is linked", async () => {
    const stub = desk("sensitive-complaint");
    const userId = "Ucomp";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.setThreadComplaint(userId, { level: "C", summary: "想確認進度" }, "王小明");
    expect((await stub.getThread(userId)).thread.sensitive).toBe(true);
    await expireHumanIdle(stub, userId);
    expect((await stub.getThread(userId)).thread.status).toBe("human");
  });
});

describe("health and backup endpoints", () => {
  it("returns a public build version from /api/health", async () => {
    const response = await worker.fetch(new Request("https://desk.test/api/health"), env, {});
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.ok).toBe(true);
    expect(body.version).toBeTruthy();
  });

  it("rejects backup bookmark requests without the callback secret", async () => {
    const denied = await worker.fetch(new Request("https://desk.test/api/admin/backup-bookmark"), env, {});
    expect(denied.status).toBe(401);
    const restore = await worker.fetch(new Request("https://desk.test/api/admin/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookmark: "abc" })
    }), env, {});
    expect(restore.status).toBe(401);
  });

  it("requires an explicit bookmark to restore", async () => {
    const response = await worker.fetch(new Request("https://desk.test/api/admin/restore", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-callback-secret",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({})
    }), env, {});
    expect(response.status).toBe(400);
  });

  it("returns the current bookmark when PITR is available", async () => {
    const response = await worker.fetch(new Request("https://desk.test/api/admin/backup-bookmark", {
      headers: { Authorization: "Bearer test-callback-secret" }
    }), env, {});
    if (response.status === 200) {
      const body = await response.json();
      expect(body.ok).toBe(true);
      expect(typeof body.bookmark).toBe("string");
    } else {
      expect(response.status).toBeGreaterThanOrEqual(500);
    }
  });
});

describe("http takeover result", () => {
  it("returns the real takeover message to the client", async () => {
    const token = await login();
    const stub = desk("inbox");
    const userId = "Utakehttp";
    await ingest(stub, userId, "轉人工", "http-take-1");
    const first = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}/takeover`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ assignee: "王小明" })
    }), env, {});
    expect(first.status).toBe(200);
    const firstBody = await first.json();
    expect(firstBody.stoppedAi).toBe(true);
    const second = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}/takeover`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ assignee: "呂佩臻" })
    }), env, {});
    const secondBody = await second.json();
    expect(secondBody.alreadyClaimed).toBe(true);
    expect(secondBody.message).toContain("已由");
  });
});
