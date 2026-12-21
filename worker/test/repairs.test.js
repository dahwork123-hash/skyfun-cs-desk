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

async function saveOriginal(stub, threadId, bytes, contentType = "image/png") {
  return runInDurableObject(stub, async (instance) => instance.saveMedia(threadId, contentType, bytes));
}

async function mediaBytes(stub, mediaId) {
  return runInDurableObject(stub, async (instance) => {
    const media = instance.getMedia(mediaId);
    return media ? [...media.bytes] : null;
  });
}

const ORIGINAL_PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x11, 0x22, 0x33
]);

describe("repair records", () => {
  it("does not create a repair record just because a LINE image arrived", async () => {
    const stub = desk("repair-no-auto");
    const userId = "Uphoto";
    await stub.ingestLine({
      events: [{
        webhookEventId: "img-repair-1",
        type: "message",
        source: { type: "user", userId },
        message: { type: "image", id: "line-image-repair-1" }
      }]
    });
    const listed = await stub.listRepairs({});
    expect(listed.repairs).toHaveLength(0);
    const notes = await stub.listNotifications("admin");
    expect(notes.notifications.filter((item) => item.kind === "repair_new")).toHaveLength(0);
  });

  it("creates a repair and notification when the caller says it is a repair", async () => {
    const stub = desk("repair-create");
    const userId = "Urepair";
    await ingest(stub, userId, "廚房水龍頭一直漏水", "e1");
    const mediaId = await saveOriginal(stub, userId, ORIGINAL_PNG);
    const created = await stub.createRepairFromCaller(userId, {
      description: "廚房水龍頭漏水",
      customerText: "廚房水龍頭一直漏水",
      address: "台北市大安區和平東路二段 100 號",
      unit: "3 樓",
      caseKind: "代管",
      mediaIds: [mediaId]
    }, "grok");

    expect(created.repair.status).toBe("待處理");
    expect(created.repair.caseKind).toBe("代管");
    expect(created.repair.address).toContain("和平東路");
    expect(created.repair.unit).toBe("3 樓");
    expect(created.repair.mediaIds).toEqual([mediaId]);
    expect(created.repair.photos[0].mediaId).toBe(mediaId);

    const notes = await stub.listNotifications("admin");
    expect(notes.unread).toBeGreaterThan(0);
    expect(notes.notifications.some((item) => item.kind === "repair_new" && item.repairId === created.repair.id)).toBe(true);
  });

  it("lets staff change status, store a subsidy case number, and notify when filed", async () => {
    const stub = desk("repair-file");
    const userId = "Ufile";
    await ingest(stub, userId, "浴室天花板滲水", "e1");
    const created = await stub.createRepairFromCaller(userId, { description: "浴室天花板滲水", caseKind: "業務" }, "staff", "王小明");
    const updated = await stub.updateRepair(created.repair.id, {
      status: "已建檔",
      subsidyCaseNo: "SF-RP-2026-0142"
    }, "王小明");
    expect(updated.repair.status).toBe("已建檔");
    expect(updated.repair.subsidyCaseNo).toBe("SF-RP-2026-0142");
    expect(updated.repair.caseKind).toBe("業務");
    const notes = await stub.listNotifications("admin");
    expect(notes.notifications.some((item) => item.kind === "repair_filed" && item.repairId === created.repair.id)).toBe(true);
  });

  it("keeps original photo bytes and later attachments without re-encoding", async () => {
    const stub = desk("repair-bytes");
    const userId = "Ubytes";
    await ingest(stub, userId, "牆壁壁癌照片", "e1");
    const mediaId = await saveOriginal(stub, userId, ORIGINAL_PNG);
    const created = await stub.createRepairFromCaller(userId, {
      description: "牆壁壁癌",
      mediaIds: [mediaId]
    }, "staff", "王小明");

    expect(await mediaBytes(stub, mediaId)).toEqual([...ORIGINAL_PNG]);

    const invoice = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3]);
    const attached = await stub.addRepairAttachment(created.repair.id, {
      kind: "發票",
      filename: "invoice.pdf",
      contentType: "application/pdf",
      data: btoa(String.fromCharCode(...invoice))
    });
    expect(attached.attachment.kind).toBe("發票");
    expect(attached.attachment.filename).toBe("invoice.pdf");
    expect(await mediaBytes(stub, attached.attachment.mediaId)).toEqual([...invoice]);

    const afterPhoto = Uint8Array.from([...ORIGINAL_PNG, 0xaa, 0xbb]);
    const later = await stub.addRepairAttachment(created.repair.id, {
      kind: "修繕後",
      filename: "after.png",
      contentType: "image/png",
      data: btoa(String.fromCharCode(...afterPhoto))
    });
    expect(later.repair.attachments.some((item) => item.kind === "修繕後")).toBe(true);
    expect(await mediaBytes(stub, later.attachment.mediaId)).toEqual([...afterPhoto]);
  });

  it("marks notifications read per staff account", async () => {
    const stub = desk("repair-read");
    await stub.createNotification({
      kind: "failure",
      title: "修繕建檔失敗",
      body: "公司系統暫時無法寫入",
      repairId: "",
      threadId: "Uread"
    });
    const before = await stub.listNotifications("admin");
    expect(before.unread).toBe(1);
    await stub.markNotificationRead(before.notifications[0].id, "admin");
    expect((await stub.listNotifications("admin")).unread).toBe(0);
    expect((await stub.listNotifications("other")).unread).toBe(1);
  });
});

describe("repair HTTP API", () => {
  it("lets the callback secret create a repair without changing a normal AI reply", async () => {
    const stub = desk("inbox");
    const userId = "Ucallback";
    await ingest(stub, userId, "加入條件是什麼？", "e1");
    const reply = await worker.fetch(new Request("https://desk.test/api/grok/reply", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-callback-secret",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        threadId: userId,
        reply: "第一行\\n第二行"
      })
    }), env, {});
    expect(reply.status).toBe(200);
    const replyBody = await reply.json();
    expect(replyBody.sent).toBe(true);
    expect(replyBody.repair).toBeUndefined();
    const thread = await stub.getThread(userId);
    expect(thread.messages.find((message) => message.role === "ai").text).toBe("第一行\n第二行");
    expect((await stub.listRepairs({ threadId: userId })).repairs).toHaveLength(0);

    await ingest(stub, userId, "水龍頭漏水照片", "e2");
    const created = await worker.fetch(new Request("https://desk.test/api/repairs", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-callback-secret",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        threadId: userId,
        description: "水龍頭漏水",
        address: "台中市西屯區台灣大道三段 88 號",
        unit: "12 樓之 2",
        caseKind: "業務"
      })
    }), env, {});
    expect(created.status).toBe(200);
    const createdBody = await created.json();
    expect(createdBody.repair.status).toBe("待處理");
    expect(createdBody.repair.caseKind).toBe("業務");

    const listed = await worker.fetch(new Request("https://desk.test/api/repairs?threadId=" + userId, {
      headers: { Authorization: "Bearer test-callback-secret" }
    }), env, {});
    expect(listed.status).toBe(200);
    const listedBody = await listed.json();
    expect(listedBody.repairs.some((item) => item.id === createdBody.repair.id)).toBe(true);
  });

  it("accepts optional repair and notification fields on /api/grok/reply", async () => {
    const stub = desk("inbox");
    const userId = "Ufields";
    await ingest(stub, userId, "冷氣不冷", "fields-e1");
    const response = await worker.fetch(new Request("https://desk.test/api/grok/reply", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-callback-secret",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        threadId: userId,
        reply: "已收到，我們會請同仁協助。",
        repair: {
          description: "冷氣不冷",
          caseKind: "代管",
          address: "高雄市左營區博愛二路 50 號",
          unit: "8 樓"
        },
        notification: {
          kind: "missing_document",
          title: "修繕缺件",
          body: "請補上修繕前照片"
        }
      })
    }), env, {});
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.sent).toBe(true);
    expect(body.repair.stored).toBe(true);
    expect(body.notification.stored).toBe(true);
    const repairs = await stub.listRepairs({ threadId: userId });
    expect(repairs.repairs[0].description).toBe("冷氣不冷");
    expect(repairs.repairs[0].unit).toBe("8 樓");
  });

  it("serves stored media bytes for download after login", async () => {
    const stub = desk("inbox");
    const userId = "Udownload";
    await ingest(stub, userId, "照片", "download-e1");
    const mediaId = await saveOriginal(stub, userId, ORIGINAL_PNG);
    const login = await worker.fetch(new Request("https://desk.test/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "test-console-password" })
    }), env, {});
    expect(login.status).toBe(200);
    const { token } = await login.json();
    const download = await worker.fetch(new Request(`https://desk.test/api/media/${mediaId}?download=1&filename=before.png`, {
      headers: { Authorization: `Bearer ${token}` }
    }), env, {});
    expect(download.status).toBe(200);
    expect(download.headers.get("Content-Disposition")).toContain("attachment");
    expect(download.headers.get("Content-Type")).toBe("image/png");
    const bytes = new Uint8Array(await download.arrayBuffer());
    expect([...bytes]).toEqual([...ORIGINAL_PNG]);
  });
});
