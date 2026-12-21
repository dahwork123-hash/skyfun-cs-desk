import { Desk } from "./desk.js";

export { Desk };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(request) });

    try {
      if (request.method === "POST" && url.pathname === "/line/webhook") {
        return await lineWebhook(request, env, ctx);
      }
      if (request.method === "POST" && url.pathname === "/api/grok/reply") {
        return await grokCallback(request, env);
      }
      if (request.method === "POST" && url.pathname === "/api/login") {
        return await login(request, env);
      }
      if (request.method === "POST" && url.pathname === "/api/register") {
        return await register(request, env);
      }
      if (request.method === "POST" && url.pathname === "/api/logout") {
        const token = bearer(request);
        await desk(env).logout(token);
        return json({ ok: true }, 200, request);
      }

      const session = await requireSession(request, env);
      if (!session.ok) return session.response;
      const me = session.user;

      if (request.method === "GET" && url.pathname === "/api/me") {
        return json({ user: me }, 200, request);
      }
      if (url.pathname === "/api/users" || url.pathname.startsWith("/api/users/")) {
        if (me.role !== "admin") return json({ error: "只有管理員可以管理帳號" }, 403, request);
        if (request.method === "GET" && url.pathname === "/api/users") {
          return json({ users: await desk(env).listUsers() }, 200, request);
        }
        const userMatch = url.pathname.match(/^\/api\/users\/([^/]+)(?:\/(approve|disable|delete))?$/);
        if (userMatch && request.method === "POST") {
          const username = decodeURIComponent(userMatch[1]);
          const action = userMatch[2] || (await readJson(request)).action;
          if (action === "approve") return json(await desk(env).setUserStatus(username, "approved"), 200, request);
          if (action === "disable") return json(await desk(env).setUserStatus(username, "disabled"), 200, request);
          if (action === "delete") return json(await desk(env).deleteUser(username), 200, request);
          return json({ error: "不支援的帳號操作" }, 400, request);
        }
        return json({ error: "找不到這個功能" }, 404, request);
      }

      if (request.method === "GET" && url.pathname === "/api/complaints") {
        return json(await desk(env).listComplaints({
          level: (url.searchParams.get("level") || "").toUpperCase(),
          status: url.searchParams.get("status") || "",
          scope: url.searchParams.get("scope") || "",
          threadId: url.searchParams.get("threadId") || ""
        }), 200, request);
      }
      const complaintMatch = url.pathname.match(/^\/api\/complaints\/([^/]+)(?:\/(delete))?$/);
      if (complaintMatch && request.method === "POST") {
        const id = decodeURIComponent(complaintMatch[1]);
        if (complaintMatch[2] === "delete") {
          if (me.role !== "admin") return json({ error: "只有管理員可以刪除客訴紀錄" }, 403, request);
          return json(await desk(env).deleteComplaint(id), 200, request);
        }
        const body = await readJson(request);
        return json(await desk(env).updateComplaint(id, body, actorName(me, body.by)), 200, request);
      }

      const mediaMatch = url.pathname.match(/^\/api\/media\/([^/]+)$/);
      if (request.method === "GET" && mediaMatch) {
        const media = await desk(env).getMedia(decodeURIComponent(mediaMatch[1]));
        if (!media) return json({ error: "找不到這張圖片" }, 404, request);
        return new Response(media.bytes, {
          status: 200,
          headers: {
            "Content-Type": media.contentType || "application/octet-stream",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "inline",
            ...cors(request)
          }
        });
      }

      if (request.method === "GET" && url.pathname === "/api/bootstrap") {
        const data = await desk(env).bootstrap(url.searchParams.get("scope") || "公司件");
        data.webhookUrl = `${url.origin}/line/webhook`;
        data.user = me;
        return json(data, 200, request);
      }
      if (request.method === "GET" && url.pathname === "/api/health") {
        return json({ ...await desk(env).flags(), webhookUrl: `${url.origin}/line/webhook` }, 200, request);
      }
      if (request.method === "POST" && url.pathname === "/api/demo/seed") {
        return json(await desk(env).seedDemo(), 200, request);
      }

      const threadMatch = url.pathname.match(/^\/api\/threads\/([^/]+)(?:\/([a-z]+))?$/);
      if (threadMatch) {
        const id = decodeURIComponent(threadMatch[1]);
        const action = threadMatch[2] || "";
        if (request.method === "GET" && !action) return json(await desk(env).getThread(id), 200, request);
        const body = request.method === "POST" ? await readJson(request) : {};
        if (request.method === "POST" && action === "read") return json(await desk(env).markRead(id), 200, request);
        if (request.method === "POST" && action === "reply") return json(await desk(env).reply(id, body.text, actorName(me, body.assignee)), 200, request);
        if (request.method === "POST" && action === "takeover") return json(await desk(env).takeover(id, actorName(me, body.assignee)), 200, request);
        if (request.method === "POST" && action === "release") return json(await desk(env).release(id), 200, request);
        if (request.method === "POST" && action === "normal") return json(await desk(env).markNormal(id), 200, request);
        if (request.method === "POST" && action === "meta") return json(await desk(env).updateMeta(id, body), 200, request);
        if (request.method === "POST" && action === "suggestion") return json(await desk(env).sendSuggestion(id, actorName(me, body.assignee)), 200, request);
        if (request.method === "POST" && action === "complaint") return json(await desk(env).setThreadComplaint(id, body, actorName(me, body.assignee)), 200, request);
        if (request.method === "POST" && action === "delete") {
          if (me.role !== "admin") return json({ error: "只有管理員可以刪除案件" }, 403, request);
          return json(await desk(env).deleteThread(id), 200, request);
        }
      }
      return json({ error: "找不到這個功能" }, 404, request);
    } catch (error) {
      const status = error.status || 500;
      const message = status === 500 ? "客服平台暫時無法處理這次操作" : error.message;
      return json({ error: message }, status, request);
    }
  }
};

function desk(env) {
  return env.DESK.getByName("inbox");
}

async function lineWebhook(request, env, ctx) {
  if (!env.LINE_CHANNEL_SECRET) return new Response("LINE channel secret is not configured", { status: 503 });
  const raw = await request.text();
  const signature = request.headers.get("x-line-signature") || "";
  const valid = await verifyLineSignature(raw, signature, env.LINE_CHANNEL_SECRET);
  if (!valid) return new Response("invalid signature", { status: 401 });
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("invalid json", { status: 400 });
  }
  const origin = new URL(request.url).origin;
  ctx.waitUntil(acceptLine(env, payload, origin).catch((error) => {
    console.log(JSON.stringify({ event: "line_ingest_failed", message: error instanceof Error ? error.message : "unknown" }));
  }));
  return new Response("OK");
}

async function acceptLine(env, payload, origin) {
  const plan = await desk(env).ingestLine(payload);
  await Promise.all((plan.wakes || []).map((wake) => wakeGrok(env, wake, origin)));
}

async function wakeGrok(env, wake, origin) {
  if (!env.GROK_WEBHOOK_URL || !env.GROK_WEBHOOK_AUTH) return;
  const body = {
    ...wake.body,
    callback: { ...wake.body.callback, url: `${origin}/api/grok/reply` }
  };
  let response;
  try {
    response = await fetch(env.GROK_WEBHOOK_URL, {
      method: "POST",
      headers: {
        Authorization: env.GROK_WEBHOOK_AUTH.startsWith("Bearer ") ? env.GROK_WEBHOOK_AUTH : `Bearer ${env.GROK_WEBHOOK_AUTH}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });
  } catch {
    return;
  }
  if (!response.ok) return;
  try {
    const data = await response.json();
    if (!data || (!data.reply && !data.handoff && data.complaint === undefined && !data.followup)) return;
    await desk(env).grokReply({
      threadId: wake.threadId,
      reply: data.reply || "",
      handoff: Boolean(data.handoff),
      reason: data.reason || "",
      complaint: data.complaint,
      followup: wake.body.mode === "followup" ? true : data.followup
    });
  } catch {
    // An empty acknowledgement means Grok Bot will call the callback later.
  }
}

async function grokCallback(request, env) {
  if (!env.GROK_CALLBACK_SECRET) return json({ error: "尚未設定 Grok callback secret" }, 503, request);
  const token = bearer(request);
  if (!token || !safeEqual(token, env.GROK_CALLBACK_SECRET)) return json({ error: "Grok callback 驗證失敗" }, 401, request);
  const body = await readJson(request);
  if (!body.threadId) return json({ error: "缺少 threadId" }, 400, request);
  const result = await desk(env).grokReply({
    threadId: String(body.threadId),
    reply: body.reply || "",
    handoff: Boolean(body.handoff),
    reason: body.reason || "",
    complaint: body.complaint,
    followup: body.followup
  });
  return json(result, 200, request);
}

async function login(request, env) {
  if (!env.CONSOLE_PASSWORD) return json({ error: "尚未設定客服平台密碼" }, 503, request);
  const body = await readJson(request);
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const stub = desk(env);
  await stub.assertLoginAllowed(ip);
  const username = String(body.username || "").trim() || "admin"; // old login screen sends no username
  const password = String(body.password || "");
  let role = "";
  let account = username;
  if (username.toLowerCase() === "admin") {
    if (safeEqual(password, env.CONSOLE_PASSWORD)) {
      role = "admin";
      account = "admin";
    }
  } else {
    const result = await stub.verifyUser(username, password);
    if (result.ok) {
      role = "user";
      account = result.username;
    } else if (result.reason === "pending" || result.reason === "disabled") {
      // Correct password, but the account is not allowed in yet.
      return json({ error: result.reason === "pending" ? "帳號待管理員核准" : "帳號已停用，請聯絡管理員" }, 403, request);
    }
  }
  if (!role) {
    await stub.recordLoginFailure(ip);
    return json({ error: "帳號或密碼不正確" }, 401, request);
  }
  await stub.clearLoginFailures(ip);
  const token = await stub.createSession(account, role);
  const user = await stub.checkSession(token);
  return json({ token, user }, 200, request);
}

async function register(request, env) {
  const body = await readJson(request);
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const stub = desk(env);
  await stub.assertLoginAllowed(`reg:${ip}`);
  // Count every registration attempt so one address cannot mass-register.
  await stub.recordLoginFailure(`reg:${ip}`);
  if (String(body.password || "") !== String(body.confirm ?? body.password ?? "")) {
    return json({ error: "兩次輸入的密碼不一致" }, 400, request);
  }
  const result = await stub.register({
    username: body.username,
    password: body.password,
    displayName: body.displayName ?? body.name ?? ""
  });
  return json(result, 200, request);
}

function actorName(me, fallback) {
  if (!me) return fallback;
  if (me.role === "admin") {
    const label = String(fallback || "").trim();
    return label && label !== "客服" ? `${label}（admin）` : "admin";
  }
  return me.displayName || me.username;
}

async function requireSession(request, env) {
  const token = bearer(request);
  const user = token ? await desk(env).checkSession(token) : null;
  if (!user) {
    return { ok: false, response: json({ error: "請先登入客服平台" }, 401, request) };
  }
  return { ok: true, user };
}

async function verifyLineSignature(raw, signature, secret) {
  if (!signature) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const expected = btoa(String.fromCharCode(...mac));
  return safeEqual(expected, signature);
}

function safeEqual(left, right) {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  if (a.byteLength !== b.byteLength) return false;
  return crypto.subtle.timingSafeEqual(a, b);
}

function bearer(request) {
  const header = request.headers.get("Authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw Object.assign(new Error("資料格式不正確"), { status: 400 });
  }
}

function json(data, status, request) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...cors(request)
    }
  });
}

function cors(request) {
  const origin = request.headers.get("Origin");
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    Vary: "Origin"
  };
}
