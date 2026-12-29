import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../src/index.js";
import {
  parseCounty,
  specialistsForCounty,
  resolveStaffRegion,
  threadInView,
  filterThreadsForView
} from "../src/roster.js";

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

async function login(username = "admin", password = "test-console-password") {
  const response = await worker.fetch(new Request("https://desk.test/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password })
  }), env, {});
  expect(response.status).toBe(200);
  return (await response.json()).token;
}

const tang = { username: "tang", displayName: "唐郁琳", role: "user" };
const lu = { username: "lu", displayName: "呂佩臻", role: "user" };
const owner = { username: "admin", displayName: "管理員", role: "admin" };

describe("county parsing", () => {
  it("normalizes 台/臺 and short forms", () => {
    expect(parseCounty("台北市")).toBe("臺北市");
    expect(parseCounty("臺北市")).toBe("臺北市");
    expect(parseCounty("台中")).toBe("");
    expect(parseCounty("台中市")).toBe("臺中市");
    expect(parseCounty("竹縣")).toBe("新竹縣");
    expect(parseCounty("竹市")).toBe("新竹市");
    expect(parseCounty("新竹縣")).toBe("新竹縣");
    expect(parseCounty("新竹市")).toBe("新竹市");
  });

  it("parses a full property address into a county", () => {
    expect(parseCounty("台北市大安區和平東路二段 100 號 3 樓")).toBe("臺北市");
    expect(parseCounty("新北市板橋區文化路一段 1 號")).toBe("新北市");
    expect(parseCounty("竹縣竹北市光明六路 10 號")).toBe("新竹縣");
    expect(parseCounty("高雄市左營區博愛二路 50 號")).toBe("高雄市");
    expect(parseCounty("屏東縣屏東市自由路 1 號")).toBe("屏東縣");
  });
});

describe("county assignment", () => {
  it("maps roster counties to the responsible specialists", () => {
    expect(specialistsForCounty("新北市")).toEqual(["唐郁琳", "呂佩臻"]);
    expect(specialistsForCounty("臺北市")).toEqual(["呂佩臻"]);
    expect(specialistsForCounty("台北市")).toEqual(["呂佩臻"]);
    expect(specialistsForCounty("臺中市")).toEqual(["游舒涵", "蔡佳穎"]);
    expect(specialistsForCounty("高雄市")).toEqual(["陳怡均"]);
    expect(specialistsForCounty("竹市")).toEqual(["游舒涵"]);
  });

  it("sends unknown or off-roster counties to the public area", async () => {
    expect(specialistsForCounty("")).toEqual([]);
    expect(specialistsForCounty("屏東縣")).toEqual([]);
    const stub = desk("assign-public");
    await ingest(stub, "Upublic", "你好", "e-public");
    const before = await stub.getThread("Upublic");
    expect(before.thread.county).toBe("");
    expect(before.thread.publicArea).toBe(true);

    const outside = await stub.setThreadCounty("Upublic", { address: "屏東縣屏東市自由路 1 號" });
    expect(outside.county).toBe("屏東縣");
    expect(outside.publicArea).toBe(true);
    expect(outside.specialists).toEqual([]);
  });

  it("sets county from an address through the authenticated binding endpoint", async () => {
    const stub = desk("inbox");
    await ingest(stub, "Ubind", "想問合約", "e-bind");
    const token = await login();
    const staff = await worker.fetch(new Request("https://desk.test/api/threads/Ubind/county", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ address: "台中市西屯區台灣大道三段 88 號" })
    }), env, {});
    expect(staff.status).toBe(200);
    expect(await staff.json()).toMatchObject({ county: "臺中市", publicArea: false, specialists: ["游舒涵", "蔡佳穎"] });

    const binding = await worker.fetch(new Request("https://desk.test/api/threads/Ubind/county", {
      method: "POST",
      headers: { Authorization: "Bearer test-callback-secret", "Content-Type": "application/json" },
      body: JSON.stringify({ county: "竹縣" })
    }), env, {});
    expect(binding.status).toBe(200);
    expect((await binding.json()).county).toBe("新竹縣");

    const denied = await worker.fetch(new Request("https://desk.test/api/threads/Ubind/county", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ county: "高雄市" })
    }), env, {});
    expect(denied.status).toBe(401);
  });
});

describe("shared county first-taker claim", () => {
  it("lets every specialist see an unclaimed shared thread, then keeps the first taker", async () => {
    const stub = desk("claim-shared");
    await ingest(stub, "Ushared", "轉人工", "e-shared");
    await stub.setThreadCounty("Ushared", { county: "新北市" });

    const tangView = await stub.inboxView("公司件", tang, "mine");
    const luView = await stub.inboxView("公司件", lu, "mine");
    expect(tangView.threads.map((thread) => thread.id)).toContain("Ushared");
    expect(luView.threads.map((thread) => thread.id)).toContain("Ushared");

    const first = await stub.takeover("Ushared", "唐郁琳");
    expect(first.claimedBy).toBe("唐郁琳");
    const second = await stub.takeover("Ushared", "呂佩臻");
    expect(second.alreadyClaimed).toBe(true);
    expect(second.claimedBy).toBe("唐郁琳");

    const afterTang = await stub.inboxView("公司件", tang, "mine");
    const afterLu = await stub.inboxView("公司件", lu, "mine");
    const thread = (await stub.getThread("Ushared")).thread;
    expect(thread.claimedBy).toBe("唐郁琳");
    expect(thread.assignee).toBe("唐郁琳");
    expect(afterTang.threads.map((item) => item.id)).toContain("Ushared");
    expect(afterLu.threads.map((item) => item.id)).not.toContain("Ushared");
  });

  it("claims a shared thread on the first staff reply", async () => {
    const stub = desk("claim-reply");
    await ingest(stub, "Ureply", "轉人工", "e-reply");
    await stub.setThreadCounty("Ureply", { county: "臺中市" });
    await stub.reply("Ureply", "您好，我來協助。", "蔡佳穎", { origin: "https://desk.test" });
    const thread = (await stub.getThread("Ureply")).thread;
    expect(thread.claimedBy).toBe("蔡佳穎");
    const other = await stub.inboxView("公司件", { username: "you", displayName: "游舒涵", role: "user" }, "mine");
    expect(other.threads.map((item) => item.id)).not.toContain("Ureply");
  });
});

describe("default view filtering", () => {
  it("defaults roster staff to 我的區域 and everyone else to 全部", () => {
    expect(resolveStaffRegion(tang).defaultView).toBe("mine");
    expect(resolveStaffRegion(lu).defaultView).toBe("mine");
    expect(resolveStaffRegion(owner).defaultView).toBe("all");
    expect(resolveStaffRegion({ username: "boss", displayName: "簡為倢", role: "user" }).defaultView).toBe("all");
  });

  it("shows a specialist her counties, owned threads, and hides other regions by default", async () => {
    const stub = desk("view-default");
    await ingest(stub, "Uxinbei", "新北案件", "e1");
    await ingest(stub, "Utaipei", "臺北案件", "e2");
    await ingest(stub, "Upublic", "未綁定", "e3");
    await ingest(stub, "Ukaohsiung", "高雄案件", "e4");
    await stub.setThreadCounty("Uxinbei", { county: "新北市" });
    await stub.setThreadCounty("Utaipei", { county: "臺北市" });
    await stub.setThreadCounty("Ukaohsiung", { county: "高雄市" });
    await stub.takeover("Ukaohsiung", "唐郁琳");

    const mine = await stub.inboxView("公司件", tang, "");
    expect(mine.view).toBe("mine");
    expect(mine.threads.map((thread) => thread.id).sort()).toEqual(["Ukaohsiung", "Uxinbei"]);

    const all = await stub.inboxView("公司件", tang, "all");
    expect(all.threads.map((thread) => thread.id).sort()).toEqual(["Ukaohsiung", "Upublic", "Utaipei", "Uxinbei"]);

    const publicView = await stub.inboxView("公司件", tang, "public");
    expect(publicView.threads.map((thread) => thread.id)).toEqual(["Upublic"]);

    const admin = await stub.inboxView("公司件", owner, "");
    expect(admin.view).toBe("all");
    expect(admin.threads).toHaveLength(4);
  });

  it("filters with the same rules used by 訊息中心", () => {
    const staff = resolveStaffRegion(tang);
    const threads = [
      { id: "1", county: "新北市", claimedBy: "", assignee: "" },
      { id: "2", county: "臺北市", claimedBy: "", assignee: "" },
      { id: "3", county: "", claimedBy: "", assignee: "" },
      { id: "4", county: "新北市", claimedBy: "呂佩臻", assignee: "呂佩臻" }
    ];
    expect(filterThreadsForView(threads, "mine", staff, tang).map((thread) => thread.id)).toEqual(["1"]);
    expect(threadInView(threads[2], "public", staff, tang)).toBe(true);
    expect(threadInView(threads[1], "county:臺北市", staff, tang)).toBe(true);
  });
});
