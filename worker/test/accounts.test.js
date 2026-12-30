import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../src/index.js";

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

async function rename(token, username, name) {
  return worker.fetch(new Request(`https://desk.test/api/users/${username}/name`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name })
  }), env, {});
}

describe("admin display name edits", () => {
  it("lets an admin rename an account and keeps the username unchanged", async () => {
    const admin = await adminToken();
    await registerApprove(admin, "demo.rename.a", "測試客服甲");
    const response = await rename(admin, "demo.rename.a", "  測試客服甲改名  ");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      username: "demo.rename.a",
      displayName: "測試客服甲改名"
    });

    const listed = await worker.fetch(new Request("https://desk.test/api/users", {
      headers: { Authorization: `Bearer ${admin}` }
    }), env, {});
    const users = (await listed.json()).users;
    const row = users.find((user) => user.username === "demo.rename.a");
    expect(row.displayName).toBe("測試客服甲改名");

    const staff = await login("demo.rename.a", "password1");
    expect(staff.status).toBe(200);
    expect(staff.data.user.username).toBe("demo.rename.a");
    expect(staff.data.user.displayName).toBe("測試客服甲改名");
  });

  it("rejects empty names and names longer than 30 characters", async () => {
    const admin = await adminToken();
    await registerApprove(admin, "demo.rename.b", "測試客服乙");

    const empty = await rename(admin, "demo.rename.b", "   ");
    expect(empty.status).toBe(400);

    const tooLong = await rename(admin, "demo.rename.b", "一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十多");
    expect(tooLong.status).toBe(400);

    const listed = await worker.fetch(new Request("https://desk.test/api/users", {
      headers: { Authorization: `Bearer ${admin}` }
    }), env, {});
    const row = (await listed.json()).users.find((user) => user.username === "demo.rename.b");
    expect(row.displayName).toBe("測試客服乙");
  });

  it("auto-matches the roster after rename only when 負責專員 is still 未指定", async () => {
    const admin = await adminToken();
    await registerApprove(admin, "demo.rename.c", "測試客服丙");
    await registerApprove(admin, "demo.rename.d", "測試客服丁");

    const auto = await rename(admin, "demo.rename.c", "唐郁琳");
    expect(auto.status).toBe(200);
    expect(await auto.json()).toMatchObject({
      specialist: "",
      resolvedSpecialist: "唐郁琳",
      counties: ["新北市", "桃園市", "基隆市"]
    });

    const assigned = await worker.fetch(new Request("https://desk.test/api/users/demo.rename.d/roster", {
      method: "POST",
      headers: { Authorization: `Bearer ${admin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ specialist: "呂佩臻" })
    }), env, {});
    expect(assigned.status).toBe(200);

    const kept = await rename(admin, "demo.rename.d", "唐郁琳");
    expect(kept.status).toBe(200);
    expect(await kept.json()).toMatchObject({
      displayName: "唐郁琳",
      specialist: "呂佩臻",
      resolvedSpecialist: "呂佩臻",
      counties: ["新北市", "臺北市", "宜蘭縣"]
    });
  });

  it("rejects a non-admin rename", async () => {
    const admin = await adminToken();
    await registerApprove(admin, "demo.rename.e", "測試客服戊");
    const staff = await login("demo.rename.e", "password1");
    const denied = await rename(staff.data.token, "demo.rename.e", "測試客服戊改名");
    expect(denied.status).toBe(403);
  });
});
