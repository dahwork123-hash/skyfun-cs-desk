import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../src/index.js";
import { NAV_IDS, NAV_ORDER_MAX, normalizeMessageListCollapsed, normalizeNavOrder, parseStoredPrefs } from "../src/prefs.js";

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

async function prefs(token, method = "GET", body) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return worker.fetch(new Request("https://desk.test/api/me/prefs", {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  }), env, {});
}

describe("nav order prefs", () => {
  it("rejects unauthenticated reads and writes", async () => {
    const read = await prefs("");
    expect(read.status).toBe(401);
    const write = await prefs("", "PUT", { navOrder: ["messages"] });
    expect(write.status).toBe(401);
  });

  it("stores order per account and keeps users isolated", async () => {
    const admin = await adminToken();
    await registerApprove(admin, "demo.nav.a", "測試客服甲");
    await registerApprove(admin, "demo.nav.b", "測試客服乙");
    const staffA = await login("demo.nav.a", "password1");
    const staffB = await login("demo.nav.b", "password1");
    expect(staffA.status).toBe(200);
    expect(staffB.status).toBe(200);

    const empty = await prefs(staffA.data.token);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toMatchObject({ navOrder: [], messageListCollapsed: false });

    const savedA = await prefs(staffA.data.token, "PUT", {
      navOrder: ["messages", "dashboard", "repairs"],
      username: "demo.nav.b"
    });
    expect(savedA.status).toBe(200);
    expect(await savedA.json()).toMatchObject({
      navOrder: ["messages", "dashboard", "repairs"]
    });

    const savedB = await prefs(staffB.data.token, "PUT", {
      navOrder: ["knowledge", "collection"]
    });
    expect(savedB.status).toBe(200);

    const readA = await prefs(staffA.data.token);
    expect(await readA.json()).toMatchObject({
      navOrder: ["messages", "dashboard", "repairs"]
    });
    const readB = await prefs(staffB.data.token);
    expect(await readB.json()).toMatchObject({
      navOrder: ["knowledge", "collection"]
    });

    const adminSaved = await prefs(admin, "PUT", { navOrder: ["accounts", "dashboard"] });
    expect(adminSaved.status).toBe(200);
    const staffAAgain = await prefs(staffA.data.token);
    expect(await staffAAgain.json()).toMatchObject({
      navOrder: ["messages", "dashboard", "repairs"]
    });
    const adminRead = await prefs(admin);
    expect(await adminRead.json()).toMatchObject({ navOrder: ["accounts", "dashboard"] });
  });

  it("validates nav order arrays", async () => {
    const admin = await adminToken();
    await registerApprove(admin, "demo.nav.c", "測試客服丙");
    const staff = await login("demo.nav.c", "password1");
    const token = staff.data.token;

    const notArray = await prefs(token, "PUT", { navOrder: "messages" });
    expect(notArray.status).toBe(400);

    const unknown = await prefs(token, "PUT", { navOrder: ["messages", "not-a-page"] });
    expect(unknown.status).toBe(400);

    const duplicate = await prefs(token, "PUT", { navOrder: ["messages", "messages"] });
    expect(duplicate.status).toBe(400);

    const tooMany = await prefs(token, "PUT", {
      navOrder: Array.from({ length: NAV_ORDER_MAX + 1 }, (_, index) => NAV_IDS[index % NAV_IDS.length])
    });
    expect(tooMany.status).toBe(400);

    const ok = await prefs(token, "PUT", { navOrder: ["notifications", "messages"] });
    expect(ok.status).toBe(200);

    const still = await prefs(token);
    expect(await still.json()).toMatchObject({ navOrder: ["notifications", "messages"] });
  });

  it("accepts an empty array to restore the default order", async () => {
    const admin = await adminToken();
    const saved = await prefs(admin, "PUT", { navOrder: ["accounts", "dashboard"] });
    expect(saved.status).toBe(200);
    const reset = await prefs(admin, "PUT", { navOrder: [] });
    expect(reset.status).toBe(200);
    expect(await reset.json()).toMatchObject({ navOrder: [] });
  });
});

describe("nav order validation helpers", () => {
  it("keeps only known unique ids", () => {
    expect(normalizeNavOrder(["messages", "dashboard"])).toEqual(["messages", "dashboard"]);
    expect(() => normalizeNavOrder(["nope"])).toThrow(/未知/);
  });
});

describe("message list collapse prefs", () => {
  it("stores collapse per account without dropping nav order", async () => {
    const admin = await adminToken();
    await registerApprove(admin, "demo.list.a", "測試客服甲");
    await registerApprove(admin, "demo.list.b", "測試客服乙");
    const staffA = await login("demo.list.a", "password1");
    const staffB = await login("demo.list.b", "password1");
    expect(staffA.status).toBe(200);
    expect(staffB.status).toBe(200);

    const savedNav = await prefs(staffA.data.token, "PUT", {
      navOrder: ["messages", "dashboard"]
    });
    expect(savedNav.status).toBe(200);

    const collapsed = await prefs(staffA.data.token, "PUT", { messageListCollapsed: true });
    expect(collapsed.status).toBe(200);
    expect(await collapsed.json()).toMatchObject({
      navOrder: ["messages", "dashboard"],
      messageListCollapsed: true
    });

    const readA = await prefs(staffA.data.token);
    expect(await readA.json()).toMatchObject({
      navOrder: ["messages", "dashboard"],
      messageListCollapsed: true
    });
    const readB = await prefs(staffB.data.token);
    expect(await readB.json()).toMatchObject({
      navOrder: [],
      messageListCollapsed: false
    });

    const navAgain = await prefs(staffA.data.token, "PUT", { navOrder: ["repairs"] });
    expect(navAgain.status).toBe(200);
    expect(await navAgain.json()).toMatchObject({
      navOrder: ["repairs"],
      messageListCollapsed: true
    });

    const expanded = await prefs(staffA.data.token, "PUT", { messageListCollapsed: false });
    expect(expanded.status).toBe(200);
    expect(await expanded.json()).toMatchObject({
      navOrder: ["repairs"],
      messageListCollapsed: false
    });
  });

  it("rejects a non-boolean collapse value and empty updates", async () => {
    const admin = await adminToken();
    const bad = await prefs(admin, "PUT", { messageListCollapsed: "yes" });
    expect(bad.status).toBe(400);
    const empty = await prefs(admin, "PUT", {});
    expect(empty.status).toBe(400);
  });
});

describe("prefs parse helpers", () => {
  it("reads stored collapse and ignores invalid nav ids", () => {
    expect(parseStoredPrefs(JSON.stringify({
      navOrder: ["messages", "nope", "messages"],
      messageListCollapsed: true
    }))).toEqual({
      navOrder: ["messages"],
      messageListCollapsed: true
    });
    expect(parseStoredPrefs("{")).toEqual({ navOrder: [], messageListCollapsed: false });
    expect(normalizeMessageListCollapsed(false)).toBe(false);
    expect(() => normalizeMessageListCollapsed(1)).toThrow(/布林/);
  });
});
