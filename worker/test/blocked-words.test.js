import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import worker from "../src/index.js";
import { findBlockedWords, normalizeForMatch } from "../src/blocked-words.js";

const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9
]);

function desk(name) {
  return env.DESK.getByName(name);
}

async function login(username = "admin", password = "test-console-password") {
  const response = await worker.fetch(new Request("https://desk.test/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password })
  }), env, {});
  return { status: response.status, data: await response.json() };
}

async function adminToken() {
  const result = await login();
  expect(result.status).toBe(200);
  return result.data.token;
}

async function registerApprove(admin, username, displayName) {
  const registered = await worker.fetch(new Request("https://desk.test/api/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: "password1", displayName })
  }), env, {});
  expect(registered.status).toBe(200);
  const approved = await worker.fetch(new Request(`https://desk.test/api/users/${username}/approve`, {
    method: "POST",
    headers: { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" },
    body: "{}"
  }), env, {});
  expect(approved.status).toBe(200);
}

async function ingest(stub, userId, text, eventId) {
  return stub.ingestLine({
    events: [{
      webhookEventId: eventId,
      type: "message",
      replyToken: `reply-${eventId}`,
      source: { type: "user", userId },
      message: { type: "text", id: `msg-${eventId}`, text }
    }]
  });
}

async function staffReply(token, threadId, body) {
  return worker.fetch(new Request(`https://desk.test/api/threads/${threadId}/reply`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  }), env, {});
}

describe("blocked word matching", () => {
  it("normalizes full-width, case, spaces, and punctuation before substring matching", () => {
    expect(normalizeForMatch("ＦＵＣＫ")).toBe("fuck");
    expect(normalizeForMatch("幹 你 娘")).toBe("幹你娘");
    expect(normalizeForMatch("幹-你-娘")).toBe("幹你娘");
    const words = ["幹你娘", "自己去查", "fuck"];
    expect(findBlockedWords("請不要回 幹、你、娘", words)).toEqual(["幹你娘"]);
    expect(findBlockedWords("Ｆｕｃｋ this", words)).toEqual(["fuck"]);
    expect(findBlockedWords("這個請自己 去 查", words)).toEqual(["自己去查"]);
    expect(findBlockedWords("您好，我來協助您查詢。", words)).toEqual([]);
    expect(findBlockedWords("請到管理室找幹部", ["幹"])).toEqual([]);
  });

  it("matches variants, zhuyin, punctuation, and sexual slang", () => {
    const words = ["傻逼", "傻B", "你媽", "低能兒", "色情", "約炮", "fuck"];
    expect(findBlockedWords("你是傻B", words).length).toBeGreaterThan(0);
    expect(findBlockedWords("這根本是煞筆", words).length).toBeGreaterThan(0);
    expect(findBlockedWords("你 S B 喔", words).length).toBeGreaterThan(0);
    expect(findBlockedWords("你ㄇㄨ", words).length).toBeGreaterThan(0);
    expect(findBlockedWords("低.能.兒", words).length).toBeGreaterThan(0);
    expect(findBlockedWords("要約炮嗎", words).length).toBeGreaterThan(0);
    expect(findBlockedWords("f*ck you", words)).toEqual(["fuck"]);
  });

  it("lets allowlisted phrases through", () => {
    const words = ["幹", "你媽", "滾", "色情", "雞掰"];
    expect(findBlockedWords("請找幹部協助", words)).toEqual([]);
    expect(findBlockedWords("請轉告你媽媽", words)).toEqual([]);
    expect(findBlockedWords("這位同仁很幹練", words)).toEqual([]);
    expect(findBlockedWords("他做事很能幹", words)).toEqual([]);
    expect(findBlockedWords("垃圾分類請配合", words)).toEqual([]);
    expect(findBlockedWords("垃圾車幾點來", words)).toEqual([]);
    expect(findBlockedWords("滾筒洗衣機在一樓", words)).toEqual([]);
    expect(findBlockedWords("雞肉飯還有嗎", words)).toEqual([]);
    expect(findBlockedWords("雞蛋一盒", words)).toEqual([]);
    expect(findBlockedWords("色彩可以再調整", words)).toEqual([]);
  });
});

describe("staff outbound blocked words", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete env.LINE_CHANNEL_ACCESS_TOKEN;
  });

  async function disableToneCheck() {
    const token = await adminToken();
    const response = await worker.fetch(new Request("https://desk.test/api/admin/tone-settings", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false, blockLevels: ["block"] })
    }), env, {});
    expect(response.status).toBe(200);
  }

  it("blocks a staff text reply and sends nothing", async () => {
    const stub = desk("inbox");
    const userId = "Ublock-text";
    await ingest(stub, userId, "請問進度", "bw-text-1");
    const token = await adminToken();
    await disableToneCheck();
    const calls = [];
    env.LINE_CHANNEL_ACCESS_TOKEN = "test-line-token";
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
    };

    const blocked = await staffReply(token, userId, { text: "你聽不懂嗎？自己看公告", assignee: "測試客服" });
    expect(blocked.status).toBe(422);
    expect(await blocked.json()).toEqual({ error: "blocked_words", words: ["你聽不懂嗎"] });
    expect(calls).toHaveLength(0);
    const thread = await stub.getThread(userId);
    expect(thread.messages.some((message) => message.role === "agent")).toBe(false);
    expect(thread.thread.accepted).toBe(false);
  });

  it("blocks a caption sent with media", async () => {
    const stub = desk("inbox");
    const userId = "Ublock-media";
    await ingest(stub, userId, "請傳照片", "bw-media-1");
    const token = await adminToken();
    await disableToneCheck();
    const start = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}/uploads`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ filename: "room.jpg", contentType: "image/jpeg", kind: "image", byteLength: JPEG.byteLength })
    }), env, {});
    const started = await start.json();
    expect(start.status).toBe(200);
    const put = await worker.fetch(new Request(`https://desk.test/api/uploads/${started.id}/chunks/0`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
      body: JPEG
    }), env, {});
    expect(put.status).toBe(200);
    const complete = await worker.fetch(new Request(`https://desk.test/api/uploads/${started.id}/complete`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ previewId: started.id })
    }), env, {});
    const uploaded = await complete.json();
    expect(complete.status).toBe(200);

    const calls = [];
    env.LINE_CHANNEL_ACCESS_TOKEN = "test-line-token";
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const blocked = await staffReply(token, userId, {
      text: "煩不煩，照片在這",
      assignee: "測試客服",
      attachmentId: uploaded.id
    });
    expect(blocked.status).toBe(422);
    expect(await blocked.json()).toMatchObject({ error: "blocked_words", words: ["煩不煩"] });
    expect(calls).toHaveLength(0);
    const thread = await stub.getThread(userId);
    expect(thread.messages.some((message) => message.role === "agent")).toBe(false);
  });

  it("blocks sending an AI draft from the console", async () => {
    const stub = desk("inbox");
    const userId = "Ublock-draft";
    await ingest(stub, userId, "轉人工", "bw-draft-1");
    await stub.takeover(userId, "測試客服");
    await stub.grokReply({ threadId: userId, reply: "關我什麼事，請洽其他單位" });
    const token = await adminToken();
    await disableToneCheck();
    const blocked = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}/suggestion`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ assignee: "測試客服" })
    }), env, {});
    expect(blocked.status).toBe(422);
    expect(await blocked.json()).toMatchObject({ error: "blocked_words", words: ["關我什麼事"] });
    const thread = await stub.getThread(userId);
    expect(thread.messages.some((message) => message.role === "agent")).toBe(false);
  });

  it("still sends a clean staff reply", async () => {
    const stub = desk("inbox");
    const userId = "Ublock-clean";
    await ingest(stub, userId, "你好", "bw-clean-1");
    const token = await adminToken();
    await disableToneCheck();
    const sent = await staffReply(token, userId, { text: "您好，我來協助您。", assignee: "測試客服" });
    expect(sent.status).toBe(200);
    const thread = await stub.getThread(userId);
    expect(thread.messages.some((message) => message.role === "agent" && message.text === "您好，我來協助您。")).toBe(true);
  });

  it("does not block AI callback replies", async () => {
    const stub = desk("inbox");
    const userId = "Ublock-ai";
    await ingest(stub, userId, "想確認一件事", "bw-ai-1");
    const response = await worker.fetch(new Request("https://desk.test/api/grok/reply", {
      method: "POST",
      headers: { Authorization: "Bearer test-callback-secret", "Content-Type": "application/json" },
      body: JSON.stringify({ threadId: userId, reply: "你聽不懂嗎這句不該由客服說，但 AI 測試仍應送出。" })
    }), env, {});
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.sent).toBe(true);
    const thread = await stub.getThread(userId);
    expect(thread.messages.some((message) => message.role === "ai" && message.text.includes("你聽不懂嗎"))).toBe(true);
  });
});

describe("admin blocked words API", () => {
  it("lets an admin list, add, dedupe, and delete words", async () => {
    const admin = await adminToken();
    const listed = await worker.fetch(new Request("https://desk.test/api/admin/blocked-words", {
      headers: { Authorization: `Bearer ${admin}` }
    }), env, {});
    expect(listed.status).toBe(200);
    const initial = await listed.json();
    expect(initial.count).toBeGreaterThan(10);
    expect(initial.words).toContain("自己去查");
    expect(initial.words).toContain("fuck");
    expect(initial.words).toContain("傻B");
    expect(initial.words).toContain("你媽");
    expect(initial.words).toContain("低能兒");

    const added = await worker.fetch(new Request("https://desk.test/api/admin/blocked-words", {
      method: "POST",
      headers: { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: "  測試禁語甲  , 測試禁語甲\n測試禁語乙，自己去查 " })
    }), env, {});
    expect(added.status).toBe(200);
    const addedBody = await added.json();
    expect(addedBody.added.map((item) => item.word)).toEqual(["測試禁語甲", "測試禁語乙"]);
    expect(addedBody.skipped).toContain("自己去查");
    expect(addedBody.words).toContain("測試禁語甲");

    const tooLong = await worker.fetch(new Request("https://desk.test/api/admin/blocked-words", {
      method: "POST",
      headers: { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ word: "一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十多" })
    }), env, {});
    expect(tooLong.status).toBe(400);

    const target = addedBody.items.find((item) => item.word === "測試禁語甲");
    const removed = await worker.fetch(new Request(`https://desk.test/api/admin/blocked-words/${target.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${admin}` }
    }), env, {});
    expect(removed.status).toBe(200);
    expect((await removed.json()).words).not.toContain("測試禁語甲");
  });

  it("returns 403 for non-admin blocked word management", async () => {
    const admin = await adminToken();
    await registerApprove(admin, "demo.blocked.staff", "測試客服己");
    const staff = await login("demo.blocked.staff", "password1");
    expect(staff.status).toBe(200);
    const token = staff.data.token;

    const listed = await worker.fetch(new Request("https://desk.test/api/admin/blocked-words", {
      headers: { Authorization: `Bearer ${token}` }
    }), env, {});
    expect(listed.status).toBe(403);

    const added = await worker.fetch(new Request("https://desk.test/api/admin/blocked-words", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ word: "測試禁語丙" })
    }), env, {});
    expect(added.status).toBe(403);

    const removed = await worker.fetch(new Request("https://desk.test/api/admin/blocked-words/missing", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` }
    }), env, {});
    expect(removed.status).toBe(403);

    const staffList = await worker.fetch(new Request("https://desk.test/api/blocked-words", {
      headers: { Authorization: `Bearer ${token}` }
    }), env, {});
    expect(staffList.status).toBe(200);
    expect((await staffList.json()).words).toContain("煩不煩");
  });
});

describe("allowlist, seed migration, and tone check", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete env.AI;
    delete env.TONE_CHECK_TIMEOUT_MS;
    delete env.LINE_CHANNEL_ACCESS_TOKEN;
  });

  it("blocks staff replies that use variant spellings", async () => {
    const stub = desk("inbox");
    const userId = "Ublock-variant";
    await ingest(stub, userId, "請問進度", "bw-variant-1");
    const token = await adminToken();
    await worker.fetch(new Request("https://desk.test/api/admin/tone-settings", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false })
    }), env, {});
    const blocked = await staffReply(token, userId, { text: "你是傻B", assignee: "測試客服" });
    expect(blocked.status).toBe(422);
    expect((await blocked.json()).error).toBe("blocked_words");
  });

  it("lets allowlisted staff text through the variant layer", async () => {
    const stub = desk("inbox");
    const userId = "Ublock-allow";
    await ingest(stub, userId, "請問找誰", "bw-allow-1");
    const token = await adminToken();
    await worker.fetch(new Request("https://desk.test/api/admin/tone-settings", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false })
    }), env, {});
    const sent = await staffReply(token, userId, { text: "請到管理室找幹部", assignee: "測試客服" });
    expect(sent.status).toBe(200);
  });

  it("does not re-add deleted seeds and keeps manual words", async () => {
    const stub = desk("inbox");
    const admin = await adminToken();
    const listed = await worker.fetch(new Request("https://desk.test/api/admin/blocked-words", {
      headers: { Authorization: `Bearer ${admin}` }
    }), env, {});
    const body = await listed.json();
    const seed = body.items.find((item) => item.word === "傻B");
    expect(seed).toBeTruthy();
    const removed = await worker.fetch(new Request(`https://desk.test/api/admin/blocked-words/${seed.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${admin}` }
    }), env, {});
    expect(removed.status).toBe(200);
    const added = await worker.fetch(new Request("https://desk.test/api/admin/blocked-words", {
      method: "POST",
      headers: { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ word: "手動禁語甲" })
    }), env, {});
    expect(added.status).toBe(200);
    await stub.migrateBlockedWords();
    await stub.migrateBlockedWords();
    const again = await worker.fetch(new Request("https://desk.test/api/admin/blocked-words", {
      headers: { Authorization: `Bearer ${admin}` }
    }), env, {});
    const after = await again.json();
    expect(after.words).not.toContain("傻B");
    expect(after.words).toContain("手動禁語甲");
    expect(after.words).toContain("你媽");
  });

  it("lets an admin manage the allowlist", async () => {
    const admin = await adminToken();
    const added = await worker.fetch(new Request("https://desk.test/api/admin/blocked-allowlist", {
      method: "POST",
      headers: { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: "測試放行甲" })
    }), env, {});
    expect(added.status).toBe(200);
    const addedBody = await added.json();
    expect(addedBody.phrases).toContain("測試放行甲");
    const target = addedBody.items.find((item) => item.phrase === "測試放行甲");
    const removed = await worker.fetch(new Request(`https://desk.test/api/admin/blocked-allowlist/${target.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${admin}` }
    }), env, {});
    expect(removed.status).toBe(200);
    expect((await removed.json()).phrases).not.toContain("測試放行甲");
  });

  it("blocks, warns, and fail-opens with a mocked AI binding", async () => {
    const stub = desk("inbox");
    const token = await adminToken();
    await worker.fetch(new Request("https://desk.test/api/admin/tone-settings", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: true, blockLevels: ["block"] })
    }), env, {});

    env.AI = {
      run: async () => ({ response: JSON.stringify({ verdict: "block", reason: "這句帶有嘲諷語氣" }) })
    };
    await ingest(stub, "Utone-block", "請問", "tone-block-1");
    const blocked = await staffReply(token, "Utone-block", { text: "你自己看就好", assignee: "測試客服" });
    expect(blocked.status).toBe(422);
    expect(await blocked.json()).toEqual({ error: "tone_blocked", reason: "這句帶有嘲諷語氣" });

    env.AI = {
      run: async () => ({ response: JSON.stringify({ verdict: "warn", reason: "語氣偏簡短" }) })
    };
    await ingest(stub, "Utone-warn", "請問", "tone-warn-1");
    const warned = await staffReply(token, "Utone-warn", { text: "知道了", assignee: "測試客服" });
    expect(warned.status).toBe(409);
    expect(await warned.json()).toEqual({ error: "tone_warn", reason: "語氣偏簡短" });
    const confirmed = await staffReply(token, "Utone-warn", { text: "知道了", assignee: "測試客服", confirmTone: true });
    expect(confirmed.status).toBe(200);

    env.TONE_CHECK_TIMEOUT_MS = 40;
    env.AI = { run: () => new Promise(() => {}) };
    await ingest(stub, "Utone-timeout", "請問", "tone-timeout-1");
    const timed = await staffReply(token, "Utone-timeout", { text: "我來幫您確認。", assignee: "測試客服" });
    expect(timed.status).toBe(200);
  });
});
