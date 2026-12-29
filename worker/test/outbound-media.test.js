import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import worker from "../src/index.js";
import { CHUNK_BYTES, FILE_MAX_BYTES, IMAGE_MAX_BYTES, VIDEO_MAX_BYTES } from "../src/outbound.js";

const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9
]);
const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde
]);
const MP4 = Uint8Array.from([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
  0x00, 0x00, 0x00, 0x00, 0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x31
]);

function desk(name) {
  return env.DESK.getByName(name);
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

async function uploadBytes(token, threadId, { filename, contentType, kind, bytes, previewBytes }) {
  const start = await worker.fetch(new Request(`https://desk.test/api/threads/${threadId}/uploads`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ filename, contentType, kind, byteLength: bytes.byteLength })
  }), env, {});
  const started = await start.json();
  expect(start.status).toBe(200);
  for (let seq = 0; seq < started.chunkCount; seq += 1) {
    const chunk = bytes.subarray(seq * CHUNK_BYTES, Math.min(bytes.byteLength, (seq + 1) * CHUNK_BYTES));
    const put = await worker.fetch(new Request(`https://desk.test/api/uploads/${started.id}/chunks/${seq}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
      body: chunk
    }), env, {});
    expect(put.status).toBe(200);
  }
  let previewId = "";
  if (previewBytes) {
    const preview = await uploadBytes(token, threadId, {
      filename: "preview.jpg",
      contentType: "image/jpeg",
      kind: "preview",
      bytes: previewBytes
    });
    previewId = preview.id;
  }
  const complete = await worker.fetch(new Request(`https://desk.test/api/uploads/${started.id}/complete`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ previewId })
  }), env, {});
  const done = await complete.json();
  expect(complete.status).toBe(200);
  return done;
}

describe("staff outbound media", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete env.LINE_CHANNEL_ACCESS_TOKEN;
  });

  it("uploads in chunks, serves publicly without login, and supports Range", async () => {
    const stub = desk("inbox");
    const userId = "Uupload";
    await ingest(stub, userId, "請傳檔案", "up-e1");
    const token = await login();
    const payload = new Uint8Array(CHUNK_BYTES + 40);
    payload.set(MP4, 0);
    for (let i = MP4.length; i < payload.length; i += 1) payload[i] = i % 251;
    const uploaded = await uploadBytes(token, userId, {
      filename: "clip.mp4",
      contentType: "video/mp4",
      kind: "video",
      bytes: payload,
      previewBytes: JPEG
    });
    expect(uploaded.publicPath).toContain("/public/media/");

    const denied = await worker.fetch(new Request(`https://desk.test${uploaded.publicPath}`), env, {});
    expect(denied.status).toBe(200);
    expect(denied.headers.get("Content-Type")).toBe("video/mp4");
    expect(denied.headers.get("Content-Length")).toBe(String(payload.byteLength));
    expect(denied.headers.get("Accept-Ranges")).toBe("bytes");
    expect(new Uint8Array(await denied.arrayBuffer())).toEqual(payload);

    const ranged = await worker.fetch(new Request(`https://desk.test${uploaded.publicPath}`, {
      headers: { Range: "bytes=1000000-1000009" }
    }), env, {});
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get("Content-Range")).toBe(`bytes 1000000-1000009/${payload.byteLength}`);
    expect(ranged.headers.get("Content-Length")).toBe("10");
    expect([...new Uint8Array(await ranged.arrayBuffer())]).toEqual([...payload.subarray(1000000, 1000010)]);

    const head = await worker.fetch(new Request(`https://desk.test${uploaded.publicPath}`, { method: "HEAD" }), env, {});
    expect(head.status).toBe(200);
    expect(head.headers.get("Content-Length")).toBe(String(payload.byteLength));
  });

  it("keeps customer media private and rejects oversized uploads with Chinese errors", async () => {
    const stub = desk("inbox");
    const userId = "Uprivate";
    await ingest(stub, userId, "照片", "priv-e1");
    const mediaId = await runInDurableObject(stub, async (instance) => instance.saveMedia(userId, "image/png", PNG));
    const publicGuess = await worker.fetch(new Request(`https://desk.test/public/media/${mediaId}/photo.png`), env, {});
    expect(publicGuess.status).toBe(404);
    const privateMedia = await worker.fetch(new Request(`https://desk.test/api/media/${mediaId}`), env, {});
    expect(privateMedia.status).toBe(401);

    const token = await login();
    const tooBigImage = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}/uploads`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ filename: "big.jpg", contentType: "image/jpeg", kind: "image", byteLength: IMAGE_MAX_BYTES + 1 })
    }), env, {});
    expect(tooBigImage.status).toBe(400);
    expect((await tooBigImage.json()).error).toContain("10 MB");

    const tooBigVideo = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}/uploads`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ filename: "big.mp4", contentType: "video/mp4", kind: "video", byteLength: VIDEO_MAX_BYTES + 1 })
    }), env, {});
    expect(tooBigVideo.status).toBe(400);
    expect((await tooBigVideo.json()).error).toContain("50 MB");

    const tooBigFile = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}/uploads`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ filename: "big.pdf", contentType: "application/pdf", kind: "file", byteLength: FILE_MAX_BYTES + 1 })
    }), env, {});
    expect(tooBigFile.status).toBe(400);
    expect((await tooBigFile.json()).error).toContain("20 MB");
  });

  it("records an attachment reply like a normal staff reply and sends LINE image, video, and file payloads", async () => {
    const stub = desk("inbox");
    const userId = "Uline-media";
    await ingest(stub, userId, "請提供資料", "line-e1");
    const token = await login();
    const image = await uploadBytes(token, userId, {
      filename: "room.jpg",
      contentType: "image/jpeg",
      kind: "image",
      bytes: JPEG,
      previewBytes: JPEG
    });

    const calls = [];
    env.LINE_CHANNEL_ACCESS_TOKEN = "test-line-token";
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
    };

    const reply = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}/reply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: "這是房間照片", assignee: "王小明", attachmentId: image.id })
    }), env, {});
    expect(reply.status).toBe(200);
    expect((await reply.json()).mode).toBe("reply");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.line.me/v2/bot/message/reply");
    expect(calls[0].body.messages).toHaveLength(2);
    expect(calls[0].body.messages[0]).toEqual({ type: "text", text: "這是房間照片" });
    expect(calls[0].body.messages[1].type).toBe("image");
    expect(calls[0].body.messages[1].originalContentUrl).toMatch(/^https:\/\/desk\.test\/public\/media\/[0-9a-f]{64}\/room\.jpg$/);
    expect(calls[0].body.messages[1].previewImageUrl).toMatch(/^https:\/\/desk\.test\/public\/media\/[0-9a-f]{64}\/preview\.jpg$/);

    const thread = await stub.getThread(userId);
    expect(thread.thread.accepted).toBe(true);
    expect(thread.thread.assignee).toContain("王小明");
    expect(thread.messages.some((message) => message.role === "agent" && message.kind === "image" && message.filename === "room.jpg")).toBe(true);

    await ingest(stub, userId, "再傳影片", "line-e2");
    const video = await uploadBytes(token, userId, {
      filename: "walk.mp4",
      contentType: "video/mp4",
      kind: "video",
      bytes: MP4,
      previewBytes: JPEG
    });
    const videoReply = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}/reply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: "", assignee: "王小明", attachmentId: video.id })
    }), env, {});
    expect(videoReply.status).toBe(200);
    const videoCall = calls.at(-1);
    expect(videoCall.body.messages).toHaveLength(1);
    expect(videoCall.body.messages[0].type).toBe("video");
    expect(videoCall.body.messages[0].originalContentUrl).toContain("/walk.mp4");
    expect(videoCall.body.messages[0].previewImageUrl).toContain("/preview.jpg");

    const fileBytes = new TextEncoder().encode("%PDF-1.4 test");
    const file = await uploadBytes(token, userId, {
      filename: "notice.pdf",
      contentType: "application/pdf",
      kind: "file",
      bytes: fileBytes
    });
    const fileReply = await worker.fetch(new Request(`https://desk.test/api/threads/${userId}/reply`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ assignee: "王小明", attachmentId: file.id })
    }), env, {});
    expect(fileReply.status).toBe(200);
    const fileCall = calls.at(-1);
    expect(fileCall.url).toBe("https://api.line.me/v2/bot/message/push");
    expect(fileCall.body.messages[0].type).toBe("text");
    expect(fileCall.body.messages[0].text).toContain("notice.pdf");
    expect(fileCall.body.messages[0].text).toContain("/public/media/");
    const after = await stub.getThread(userId);
    expect(after.messages.some((message) => message.kind === "file" && message.filename === "notice.pdf")).toBe(true);
  });

  it("still sends a plain text staff reply without an attachment", async () => {
    const stub = desk("inbox");
    const userId = "Utext-only";
    await ingest(stub, userId, "你好", "text-e1");
    const result = await stub.reply(userId, "您好，我來協助您。", "王小明");
    expect(result.ok).toBe(true);
    expect(result.mode).toBe("demo");
    const thread = await stub.getThread(userId);
    expect(thread.messages.some((message) => message.role === "agent" && message.text === "您好，我來協助您。")).toBe(true);
  });
});
