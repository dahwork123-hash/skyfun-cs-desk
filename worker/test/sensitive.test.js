import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../src/index.js";
import { detectSensitive, SENSITIVE_KEYWORDS } from "../src/sensitive.js";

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

describe("sensitive case config", () => {
  it("keeps the keyword list in one config", () => {
    expect(SENSITIVE_KEYWORDS).toEqual(expect.arrayContaining([
      "解約", "違約", "押金", "欠租", "租金沒有入帳", "匯款", "合約", "身分證", "個資", "存證信函", "律師", "提告"
    ]));
    expect(detectSensitive({ text: "我想解約並拿回押金" }).sensitive).toBe(true);
    expect(detectSensitive({ category: "合約糾紛" }).sensitive).toBe(true);
    expect(detectSensitive({ complaintLevel: "C" }).sensitive).toBe(true);
    expect(detectSensitive({ text: "想了解申請方式" }).sensitive).toBe(false);
  });
});

describe("sensitive threads stay with humans", () => {
  it("auto-flags keyword handoff and skips the idle return", async () => {
    const stub = desk("sensitive-keyword");
    const userId = "Ukeyword";
    await ingest(stub, userId, "轉人工，我要談欠租和匯款", "e1");
    const row = await threadRow(stub, userId);
    expect(row.status).toBe("human");
    expect(row.sensitive).toBe(1);
    expect(row.sensitive_reason).toMatch(/欠租|匯款/);

    await expireHumanIdle(stub, userId);
    const after = await threadRow(stub, userId);
    expect(after.status).toBe("human");
    expect(after.sensitive).toBe(1);
  });

  it("auto-flags a Grok handoff with sensitive true and category", async () => {
    const stub = desk("sensitive-callback");
    const userId = "Ucallback";
    await ingest(stub, userId, "想確認下一步", "e1");
    expect((await threadRow(stub, userId)).status).toBe("ai");

    await stub.grokReply({
      threadId: userId,
      handoff: true,
      reason: "需要人工確認",
      sensitive: true,
      category: "個資"
    });
    const row = await threadRow(stub, userId);
    expect(row.status).toBe("human");
    expect(row.sensitive).toBe(1);
    expect(row.sensitive_reason).toMatch(/個資/);

    await expireHumanIdle(stub, userId);
    expect((await threadRow(stub, userId)).status).toBe("human");
  });

  it("auto-flags a Grok handoff whose reason is a contract dispute", async () => {
    const stub = desk("sensitive-reason");
    const userId = "Ureason";
    await ingest(stub, userId, "合約內容我看不懂", "e1");
    await stub.grokReply({
      threadId: userId,
      handoff: true,
      reason: "合約糾紛需要人工"
    });
    const row = await threadRow(stub, userId);
    expect(row.status).toBe("human");
    expect(row.sensitive).toBe(1);
  });

  it("treats any complaint level as sensitive", async () => {
    const stub = desk("sensitive-complaint");
    const userId = "Ulevel";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.setThreadComplaint(userId, { level: "C", summary: "想再確認一次" }, "王小明");
    const view = await stub.getThread(userId);
    expect(view.thread.sensitive).toBe(true);
    await expireHumanIdle(stub, userId);
    expect((await threadRow(stub, userId)).status).toBe("human");
  });

  it("lets staff toggle the sensitive flag", async () => {
    const stub = desk("sensitive-toggle");
    const userId = "Utoggle";
    await ingest(stub, userId, "轉人工", "e1");
    expect((await threadRow(stub, userId)).sensitive).toBe(0);

    await stub.setSensitive(userId, { sensitive: true, reason: "客服手動標記" });
    expect((await threadRow(stub, userId)).sensitive).toBe(1);
    await expireHumanIdle(stub, userId);
    expect((await threadRow(stub, userId)).status).toBe("human");

    await stub.setSensitive(userId, { sensitive: false });
    expect((await threadRow(stub, userId)).sensitive).toBe(0);
  });

  it("clears the sensitive flag when staff presses 交回 AI", async () => {
    const stub = desk("sensitive-release");
    const userId = "Urelsens";
    await ingest(stub, userId, "轉人工，這是個資問題", "e1");
    expect((await threadRow(stub, userId)).sensitive).toBe(1);
    await stub.release(userId);
    const row = await threadRow(stub, userId);
    expect(row.status).toBe("ai");
    expect(row.sensitive).toBe(0);
    expect(row.sensitive_reason).toBe("");
    expect(row.assignee).toBe("");
    expect(row.claimed_by).toBe("");
  });

  it("exposes the toggle through the HTTP API", async () => {
    const token = await login();
    const stub = desk("inbox");
    await ingest(stub, "Uhttpsens", "轉人工", "http-sens-1");
    const marked = await worker.fetch(new Request("https://desk.test/api/threads/Uhttpsens/sensitive", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ sensitive: true })
    }), env, {});
    expect(marked.status).toBe(200);
    const body = await marked.json();
    expect(body.thread.sensitive).toBe(true);

    const detail = await worker.fetch(new Request("https://desk.test/api/threads/Uhttpsens", {
      headers: { Authorization: `Bearer ${token}` }
    }), env, {});
    expect((await detail.json()).thread.sensitive).toBe(true);
  });

  it("accepts sensitive and category on the Grok callback", async () => {
    const stub = desk("inbox");
    await ingest(stub, "Uhttpgrok", "想確認資料", "http-grok-1");
    const response = await worker.fetch(new Request("https://desk.test/api/grok/reply", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-callback-secret",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        threadId: "Uhttpgrok",
        handoff: true,
        reason: "需要人工",
        sensitive: true,
        category: "欠租"
      })
    }), env, {});
    expect(response.status).toBe(200);
    const row = await threadRow(stub, "Uhttpgrok");
    expect(row.status).toBe("human");
    expect(row.sensitive).toBe(1);
  });
});
