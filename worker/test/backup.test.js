import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../src/index.js";

describe("admin PITR backup endpoints", () => {
  it("rejects backup bookmark reads without the callback secret", async () => {
    const response = await worker.fetch(new Request("https://desk.test/api/admin/backup-bookmark"), env, {});
    expect(response.status).toBe(401);
  });

  it("returns a bookmark or a local-PITR error when the secret matches", async () => {
    const response = await worker.fetch(new Request("https://desk.test/api/admin/backup-bookmark", {
      headers: { Authorization: "Bearer test-callback-secret" }
    }), env, {});
    expect([200, 503]).toContain(response.status);
    const body = await response.json();
    if (response.status === 200) {
      expect(body.ok).toBe(true);
      expect(typeof body.bookmark).toBe("string");
      expect(body.bookmark.length).toBeGreaterThan(0);
    } else {
      expect(body.error).toMatch(/bookmark|PITR/);
    }
  });

  it("requires an explicit bookmark and confirm flag to restore", async () => {
    const missing = await worker.fetch(new Request("https://desk.test/api/admin/restore-bookmark", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-callback-secret",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ confirm: true })
    }), env, {});
    expect(missing.status).toBe(400);

    const unconfirmed = await worker.fetch(new Request("https://desk.test/api/admin/restore-bookmark", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-callback-secret",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ bookmark: "00000000-test-bookmark" })
    }), env, {});
    expect(unconfirmed.status).toBe(400);

    const unauthorized = await worker.fetch(new Request("https://desk.test/api/admin/restore-bookmark", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookmark: "00000000-test-bookmark", confirm: true })
    }), env, {});
    expect(unauthorized.status).toBe(401);
  });
});
