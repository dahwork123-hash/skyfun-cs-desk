import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const IDLE_NOTE = "人工超過 30 分鐘未回覆，已自動交回 AI 自動回覆。";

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

async function scheduledAlarm(stub) {
  return runInDurableObject(stub, async (_instance, state) => state.storage.getAlarm());
}

async function threadRow(stub, threadId) {
  return runInDurableObject(stub, async (instance) => {
    return instance.ctx.storage.sql.exec("SELECT * FROM threads WHERE id = ?", threadId).toArray()[0];
  });
}

describe("human idle hand-back", () => {
  it("hands a queued thread back to AI after 30 minutes without a staff reply", async () => {
    const stub = desk("idle-queued");
    const userId = "Uqueued";
    await ingest(stub, userId, "轉人工", "e1");
    const before = await stub.getThread(userId);
    expect(before.thread.status).toBe("human");
    expect(before.thread.accepted).toBe(false);
    expect(await scheduledAlarm(stub)).toBeGreaterThan(Date.now());

    await expireHumanIdle(stub, userId);

    const after = await stub.getThread(userId);
    expect(after.thread.status).toBe("ai");
    expect(after.thread.accepted).toBe(false);
    expect(after.thread.assignee).toBe("");
    expect(after.messages.some((message) => message.role === "system" && message.text === IDLE_NOTE)).toBe(true);
    const row = await threadRow(stub, userId);
    expect(row.ai_enabled).toBe(1);
    expect(row.human_deadline).toBeNull();
  });

  it("hands an accepted thread back and clears the assignee", async () => {
    const stub = desk("idle-accepted");
    const userId = "Uaccepted";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.takeover(userId, "王小明");
    await expireHumanIdle(stub, userId);

    const after = await stub.getThread(userId);
    expect(after.thread.status).toBe("ai");
    expect(after.thread.accepted).toBe(false);
    expect(after.thread.assignee).toBe("");
    expect(after.messages.some((message) => message.text === IDLE_NOTE)).toBe(true);
  });

  it("does not reset the idle clock when the customer sends more messages", async () => {
    const stub = desk("idle-customer");
    const userId = "Ucustomer";
    await ingest(stub, userId, "轉人工", "e1");
    const first = await threadRow(stub, userId);
    expect(first.human_deadline).toBeGreaterThan(Date.now());

    await ingest(stub, userId, "還在嗎？我想補充一下", "e2");
    const second = await threadRow(stub, userId);
    expect(second.status).toBe("human");
    expect(second.human_deadline).toBe(first.human_deadline);
  });

  it("resets the idle clock when staff replies", async () => {
    const stub = desk("idle-reply");
    const userId = "Ureply";
    await ingest(stub, userId, "轉人工", "e1");
    const first = await threadRow(stub, userId);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await stub.reply(userId, "您好，我來協助您。", "王小明");
    const after = await threadRow(stub, userId);
    expect(after.status).toBe("human");
    expect(after.accepted).toBe(1);
    expect(after.human_deadline).toBeGreaterThan(first.human_deadline);
  });

  it("lets the next customer message go to AI after the idle hand-back", async () => {
    const stub = desk("idle-next");
    const userId = "Unext";
    await ingest(stub, userId, "轉人工", "e1");
    await expireHumanIdle(stub, userId);

    const plan = await ingest(stub, userId, "租金可以在哪裡查？", "e2");
    expect(plan.wakes).toHaveLength(1);
    expect(plan.wakes[0].body.mode).toBeUndefined();
    expect(plan.wakes[0].body.text).toBe("租金可以在哪裡查？");

    const after = await stub.getThread(userId);
    expect(after.thread.status).toBe("ai");
    expect(after.messages.some((message) => message.text === IDLE_NOTE)).toBe(true);
  });

  it("does not change complaint records when a non-sensitive idle hand-back happens", async () => {
    const stub = desk("idle-complaint-keep");
    const userId = "Ucomplaintkeep";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.takeover(userId, "王小明");
    await expireHumanIdle(stub, userId);

    const after = await stub.getThread(userId);
    expect(after.thread.status).toBe("ai");
    expect(after.thread.assignee).toBe("");
  });

  it("keeps complaint threads in human mode after the idle window", async () => {
    const stub = desk("idle-complaint");
    const userId = "Ucomplaint";
    await ingest(stub, userId, "我要投訴", "e1");
    await stub.grokReply({
      threadId: userId,
      followup: true,
      complaint: { level: "B", category: "修繕", summary: "水管漏水" }
    });
    const before = await stub.getThread(userId);
    expect(before.complaints).toHaveLength(1);
    expect(before.complaints[0].level).toBe("B");
    expect(before.thread.sensitive).toBe(true);

    await expireHumanIdle(stub, userId);

    const after = await stub.getThread(userId);
    expect(after.thread.status).toBe("human");
    expect(after.complaints).toHaveLength(1);
    expect(after.complaints[0].level).toBe("B");
    expect(after.complaints[0].status).toBe(before.complaints[0].status);
    expect(after.complaints[0].summary).toBe("水管漏水");
    expect(after.messages.some((message) => message.text === IDLE_NOTE)).toBe(false);
  });

  it("returns a former normal-status path to AI instead of leaving a third state", async () => {
    const stub = desk("idle-normal");
    const userId = "Unormal";
    await ingest(stub, userId, "轉人工", "e1");
    await stub.markNormal(userId);
    const after = await stub.getThread(userId);
    expect(after.thread.status).toBe("ai");
    expect(after.thread.accepted).toBe(false);
    const row = await threadRow(stub, userId);
    expect(row.status).toBe("ai");
    expect(row.ai_enabled).toBe(1);
    expect(row.accepted).toBe(0);
  });
});

describe("existing desk behaviour", () => {
  it("still moves an AI thread to human after the 45 second timeout", async () => {
    const stub = desk("ai-timeout");
    const userId = "Uai";
    const plan = await ingest(stub, userId, "租金可以在哪裡查？", "e1");
    expect(plan.wakes).toHaveLength(1);
    expect((await stub.getThread(userId)).thread.status).toBe("ai");

    await runInDurableObject(stub, async (instance) => {
      instance.ctx.storage.sql.exec(
        "UPDATE threads SET ai_deadline = ? WHERE id = ?",
        Date.now() - 1,
        userId
      );
      await instance.scheduleAlarm();
      await instance.alarm();
    });

    const after = await stub.getThread(userId);
    expect(after.thread.status).toBe("human");
    expect(after.messages.some((message) => message.text.includes("超過 45 秒"))).toBe(true);
    const row = await threadRow(stub, userId);
    expect(row.human_deadline).toBeGreaterThan(Date.now());
  });

  it("still regrades follow-up messages while a thread waits for a human", async () => {
    const stub = desk("followup");
    const userId = "Ufollow";
    await ingest(stub, userId, "轉人工", "e1");
    const plan = await ingest(stub, userId, "水管還是在漏", "e2");
    expect(plan.wakes).toHaveLength(1);
    expect(plan.wakes[0].body.mode).toBe("followup");
    expect((await stub.getThread(userId)).thread.status).toBe("human");
  });

  it("still restores line breaks in AI replies", async () => {
    const stub = desk("linebreak");
    const userId = "Uline";
    await ingest(stub, userId, "加入條件是什麼？", "e1");
    await stub.grokReply({
      threadId: userId,
      reply: "第一行\\n第二行"
    });
    const after = await stub.getThread(userId);
    const ai = after.messages.find((message) => message.role === "ai");
    expect(ai.text).toBe("第一行\n第二行");
  });

  it("still stores an incoming image placeholder and keeps complaint pages available", async () => {
    const stub = desk("image-complaint");
    const userId = "Uimage";
    await stub.ingestLine({
      events: [{
        webhookEventId: "img1",
        type: "message",
        source: { type: "user", userId },
        message: { type: "image", id: "line-image-1" }
      }]
    });
    const thread = await stub.getThread(userId);
    expect(thread.messages.some((message) => message.kind === "image" && message.text === "[圖片]")).toBe(true);

    await stub.setThreadComplaint(userId, { level: "C", summary: "想確認照片" }, "王小明");
    const listed = await stub.listComplaints({});
    expect(listed.complaints.some((row) => row.threadId === userId && row.level === "C")).toBe(true);
  });
});
