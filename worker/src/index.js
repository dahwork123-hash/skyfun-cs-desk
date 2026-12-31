import { Desk } from "./desk.js";
import { CHUNK_BYTES, parseByteRange } from "./outbound.js";
import {
  RETELL_CREATE_CALL_URL,
  RENEWAL_BULK_MAX,
  buildRetellCallBody,
  retellEnvMissing,
  verifyRetellSignature
} from "./renewals.js";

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
      if (request.method === "POST" && url.pathname === "/retell/webhook") {
        return await retellWebhook(request, env);
      }
      if (request.method === "POST" && url.pathname === "/api/renewals/sync") {
        return await renewalSync(request, env);
      }
      if (request.method === "POST" && url.pathname === "/api/arrears/sync") {
        return await arrearsSync(request, env);
      }
      if (request.method === "GET" && url.pathname === "/api/health") {
        const health = await desk(env).health();
        return json({ ...health, webhookUrl: `${url.origin}/line/webhook` }, 200, request);
      }
      if (url.pathname === "/api/admin/backup-bookmark" || url.pathname === "/api/admin/restore") {
        return await adminBackupApi(request, env, url);
      }
      const publicMedia = url.pathname.match(/^\/public\/media\/([^/]+)(?:\/([^/]*))?$/);
      if (publicMedia && (request.method === "GET" || request.method === "HEAD")) {
        return await servePublicMedia(request, env, decodeURIComponent(publicMedia[1]));
      }
      const callback = callbackAuth(request, env);
      if (callback.ok) {
        const countyBound = await bindThreadCounty(request, env, url);
        if (countyBound) return countyBound;
        const internal = await internalRepairApi(request, env, url);
        if (internal) return internal;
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
      if (url.pathname === "/api/me/prefs") {
        if (request.method === "GET") {
          return json(await desk(env).getUserPrefs(me.username), 200, request);
        }
        if (request.method === "PUT") {
          const body = await readJson(request);
          return json(await desk(env).setUserPrefs(me.username, body), 200, request);
        }
        return json({ error: "找不到這個功能" }, 404, request);
      }
      if (request.method === "GET" && url.pathname === "/api/blocked-words") {
        return json({
          words: await desk(env).blockedWordList(),
          allowlist: await desk(env).allowlistPhrases()
        }, 200, request);
      }
      if (url.pathname === "/api/admin/blocked-words" || url.pathname.startsWith("/api/admin/blocked-words/")) {
        if (me.role !== "admin") return json({ error: "只有管理員可以設定敏感詞" }, 403, request);
        if (request.method === "GET" && url.pathname === "/api/admin/blocked-words") {
          return json(await desk(env).listBlockedWords(), 200, request);
        }
        if (request.method === "POST" && url.pathname === "/api/admin/blocked-words") {
          const body = await readJson(request);
          return json(await desk(env).addBlockedWords(body.words ?? body.word ?? body.text ?? "", me.username), 200, request);
        }
        const blockedMatch = url.pathname.match(/^\/api\/admin\/blocked-words\/([^/]+)$/);
        if (request.method === "DELETE" && (blockedMatch || url.pathname === "/api/admin/blocked-words")) {
          let body = {};
          if (!blockedMatch) {
            try { body = await readJson(request); } catch { body = {}; }
          }
          const id = blockedMatch ? decodeURIComponent(blockedMatch[1]) : (body.id || body.word || url.searchParams.get("id") || url.searchParams.get("word") || "");
          return json(await desk(env).deleteBlockedWord(id), 200, request);
        }
        return json({ error: "找不到這個功能" }, 404, request);
      }
      if (url.pathname === "/api/admin/blocked-allowlist" || url.pathname.startsWith("/api/admin/blocked-allowlist/")) {
        if (me.role !== "admin") return json({ error: "只有管理員可以設定放行詞" }, 403, request);
        if (request.method === "GET" && url.pathname === "/api/admin/blocked-allowlist") {
          return json(await desk(env).listAllowlist(), 200, request);
        }
        if (request.method === "POST" && url.pathname === "/api/admin/blocked-allowlist") {
          const body = await readJson(request);
          return json(await desk(env).addAllowlist(body.words ?? body.phrase ?? body.word ?? body.text ?? "", me.username), 200, request);
        }
        const allowMatch = url.pathname.match(/^\/api\/admin\/blocked-allowlist\/([^/]+)$/);
        if (request.method === "DELETE" && (allowMatch || url.pathname === "/api/admin/blocked-allowlist")) {
          let body = {};
          if (!allowMatch) {
            try { body = await readJson(request); } catch { body = {}; }
          }
          const id = allowMatch ? decodeURIComponent(allowMatch[1]) : (body.id || body.phrase || url.searchParams.get("id") || "");
          return json(await desk(env).deleteAllowlist(id), 200, request);
        }
        return json({ error: "找不到這個功能" }, 404, request);
      }
      if (url.pathname === "/api/admin/tone-settings") {
        if (me.role !== "admin") return json({ error: "只有管理員可以設定語氣檢查" }, 403, request);
        if (request.method === "GET") return json(await desk(env).toneSettings(), 200, request);
        if (request.method === "POST" || request.method === "PUT") {
          const body = await readJson(request);
          return json(await desk(env).setToneSettings(body), 200, request);
        }
        return json({ error: "找不到這個功能" }, 404, request);
      }
      if (url.pathname === "/api/users" || url.pathname.startsWith("/api/users/")) {
        if (me.role !== "admin") return json({ error: "只有管理員可以管理帳號" }, 403, request);
        if (request.method === "GET" && url.pathname === "/api/users") {
          return json({ users: await desk(env).listUsers() }, 200, request);
        }
        const userMatch = url.pathname.match(/^\/api\/users\/([^/]+)(?:\/(approve|disable|delete|roster|name|role|collection))?$/);
        if (userMatch && request.method === "POST") {
          const username = decodeURIComponent(userMatch[1]);
          const action = userMatch[2] || (await readJson(request)).action;
          if (action === "approve") return json(await desk(env).setUserStatus(username, "approved"), 200, request);
          if (action === "disable") return json(await desk(env).setUserStatus(username, "disabled"), 200, request);
          if (action === "delete") return json(await desk(env).deleteUser(username), 200, request);
          if (action === "roster") {
            const body = await readJson(request);
            return json(await desk(env).setStaffSpecialist(username, body.specialist ?? body.region ?? ""), 200, request);
          }
          if (action === "name") {
            const body = await readJson(request);
            return json(await desk(env).setUserDisplayName(username, body.name ?? body.displayName ?? ""), 200, request);
          }
          if (action === "role") {
            const body = await readJson(request);
            return json(await desk(env).setUserRole(username, body.role, body.supervisorCounties ?? body.counties ?? []), 200, request);
          }
          if (action === "collection") {
            const body = await readJson(request);
            return json(await desk(env).setUserCollection(username, body.enabled ?? body.collectionAccess ?? body.collection), 200, request);
          }
          return json({ error: "不支援的帳號操作" }, 400, request);
        }
        return json({ error: "找不到這個功能" }, 404, request);
      }

      if (url.pathname === "/api/renewals" || url.pathname.startsWith("/api/renewals/")) {
        return await renewalApi(request, env, url, me);
      }

      if (url.pathname === "/api/arrears" || url.pathname.startsWith("/api/arrears/")) {
        return await arrearsApi(request, env, url, me);
      }

      if (request.method === "GET" && url.pathname === "/api/repairs") {
        return json(await desk(env).listRepairs({
          status: url.searchParams.get("status") || "",
          caseKind: url.searchParams.get("caseKind") || "",
          scope: url.searchParams.get("scope") || "",
          threadId: url.searchParams.get("threadId") || "",
          user: me
        }), 200, request);
      }
      if (request.method === "POST" && url.pathname === "/api/repairs") {
        const body = await readJson(request);
        if (!body.threadId) return json({ error: "缺少 threadId" }, 400, request);
        await desk(env).assertThreadAccess(body.threadId, me);
        return json(await desk(env).createRepairFromCaller(body.threadId, body, "staff", actorName(me, body.by)), 200, request);
      }
      const repairMatch = url.pathname.match(/^\/api\/repairs\/([^/]+)(?:\/(attachments|delete))?$/);
      if (repairMatch) {
        const id = decodeURIComponent(repairMatch[1]);
        if (request.method === "POST" && repairMatch[2] === "delete") {
          if (me.role !== "admin") return json({ error: "只有管理員可以刪除修繕紀錄" }, 403, request);
          return json(await desk(env).deleteRepair(id), 200, request);
        }
        await desk(env).assertRepairAccess(id, me);
        if (request.method === "GET" && !repairMatch[2]) return json(await desk(env).getRepair(id), 200, request);
        if (request.method === "POST" && !repairMatch[2]) {
          const body = await readJson(request);
          return json(await desk(env).updateRepair(id, body, actorName(me, body.by)), 200, request);
        }
        if (request.method === "POST" && repairMatch[2] === "attachments") {
          const body = await readJson(request);
          return json(await desk(env).addRepairAttachment(id, body, "staff"), 200, request);
        }
      }

      if (request.method === "GET" && url.pathname === "/api/notifications") {
        return json(await desk(env).listNotifications(me.username, {
          unread: url.searchParams.get("unread") || "",
          user: me
        }), 200, request);
      }
      if (request.method === "POST" && url.pathname === "/api/notifications/read-all") {
        return json(await desk(env).markAllNotificationsRead(me.username, me), 200, request);
      }
      if (request.method === "POST" && url.pathname === "/api/notifications/clear-read") {
        if (me.role !== "admin") return json({ error: "只有管理員可以清除已讀通知" }, 403, request);
        return json(await desk(env).clearReadNotifications(me.username, me), 200, request);
      }
      const notificationDelete = url.pathname.match(/^\/api\/notifications\/([^/]+)\/delete$/);
      if (notificationDelete && request.method === "POST") {
        if (me.role !== "admin") return json({ error: "只有管理員可以刪除通知" }, 403, request);
        return json(await desk(env).deleteNotification(decodeURIComponent(notificationDelete[1])), 200, request);
      }
      const notificationMatch = url.pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
      if (notificationMatch && request.method === "POST") {
        return json(await desk(env).markNotificationRead(decodeURIComponent(notificationMatch[1]), me.username, me), 200, request);
      }

      if (request.method === "GET" && url.pathname === "/api/complaints") {
        return json(await desk(env).listComplaints({
          level: (url.searchParams.get("level") || "").toUpperCase(),
          status: url.searchParams.get("status") || "",
          scope: url.searchParams.get("scope") || "",
          threadId: url.searchParams.get("threadId") || "",
          user: me
        }), 200, request);
      }
      if (request.method === "POST" && url.pathname === "/api/complaints/delete-bulk") {
        if (me.role !== "admin") return json({ error: "只有管理員可以刪除客訴紀錄" }, 403, request);
        const body = await readJson(request);
        return json(await desk(env).deleteComplaints(body.ids || body.complaintIds || []), 200, request);
      }
      const complaintMatch = url.pathname.match(/^\/api\/complaints\/([^/]+)(?:\/(delete))?$/);
      if (complaintMatch && request.method === "POST") {
        const id = decodeURIComponent(complaintMatch[1]);
        if (complaintMatch[2] === "delete") {
          if (me.role !== "admin") return json({ error: "只有管理員可以刪除客訴紀錄" }, 403, request);
          return json(await desk(env).deleteComplaint(id), 200, request);
        }
        await desk(env).assertComplaintAccess(id, me);
        const body = await readJson(request);
        return json(await desk(env).updateComplaint(id, body, actorName(me, body.by)), 200, request);
      }

      const mediaMatch = url.pathname.match(/^\/api\/media\/([^/]+)$/);
      if (request.method === "GET" && mediaMatch) {
        await desk(env).assertMediaAccess(decodeURIComponent(mediaMatch[1]), me);
        const media = await desk(env).getMediaFile(decodeURIComponent(mediaMatch[1]), url.searchParams.get("filename") || "");
        if (!media) return json({ error: "找不到這張圖片" }, 404, request);
        const download = url.searchParams.get("download") === "1";
        const filename = media.filename || "download";
        return new Response(media.bytes, {
          status: 200,
          headers: {
            "Content-Type": media.contentType || "application/octet-stream",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename.replace(/"/g, "")}"`,
            "Content-Length": String(media.byteLength || media.bytes.byteLength || 0),
            ...cors(request)
          }
        });
      }

      if (request.method === "GET" && url.pathname === "/api/bootstrap") {
        const data = await desk(env).bootstrap(
          url.searchParams.get("scope") || "公司件",
          me,
          url.searchParams.get("view") || ""
        );
        data.webhookUrl = `${url.origin}/line/webhook`;
        data.user = me;
        data.notificationUnread = await desk(env).notificationUnread(me.username, me);
        return json(data, 200, request);
      }
      if (request.method === "GET" && url.pathname === "/api/roster") {
        return json(await desk(env).rosterInfo(me), 200, request);
      }
      if (request.method === "GET" && url.pathname === "/api/assignees") {
        if (me.role !== "admin" && me.role !== "supervisor") {
          return json({ error: "只有區域主管或管理員可以轉派案件" }, 403, request);
        }
        return json({ users: await desk(env).listAssignees() }, 200, request);
      }
      if (request.method === "POST" && url.pathname === "/api/demo/seed") {
        return json(await desk(env).seedDemo(), 200, request);
      }

      const uploadStart = url.pathname.match(/^\/api\/threads\/([^/]+)\/uploads$/);
      if (uploadStart && request.method === "POST") {
        const threadId = decodeURIComponent(uploadStart[1]);
        await desk(env).assertThreadAccess(threadId, me);
        const body = await readJson(request);
        return json(await desk(env).startOutboundUpload(threadId, body), 200, request);
      }
      const uploadChunk = url.pathname.match(/^\/api\/uploads\/([^/]+)\/chunks\/(\d+)$/);
      if (uploadChunk && request.method === "PUT") {
        await desk(env).assertOutboundAccess(decodeURIComponent(uploadChunk[1]), me);
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (bytes.byteLength > CHUNK_BYTES) return json({ error: "檔案分段超過大小限制" }, 400, request);
        return json(await desk(env).putOutboundChunk(decodeURIComponent(uploadChunk[1]), Number(uploadChunk[2]), bytes), 200, request);
      }
      const uploadDone = url.pathname.match(/^\/api\/uploads\/([^/]+)\/(complete|delete)$/);
      if (uploadDone && request.method === "POST") {
        const id = decodeURIComponent(uploadDone[1]);
        await desk(env).assertOutboundAccess(id, me);
        if (uploadDone[2] === "delete") return json(await desk(env).deleteOutboundUpload(id), 200, request);
        const body = await readJson(request);
        return json(await desk(env).completeOutboundUpload(id, body), 200, request);
      }

      const threadMatch = url.pathname.match(/^\/api\/threads\/([^/]+)(?:\/([a-z]+))?$/);
      if (threadMatch) {
        const id = decodeURIComponent(threadMatch[1]);
        const action = threadMatch[2] || "";
        await desk(env).assertThreadAccess(id, me);
        if (request.method === "GET" && !action) return json(await desk(env).getThread(id), 200, request);
        const body = request.method === "POST" ? await readJson(request) : {};
        if (request.method === "POST" && action === "read") return json(await desk(env).markRead(id), 200, request);
        if (request.method === "POST" && action === "reply") {
          return json(await desk(env).reply(id, body.text, actorName(me, body.assignee), {
            attachmentId: body.attachmentId || body.attachment_id || "",
            origin: url.origin,
            confirmTone: body.confirmTone === true || body.confirmTone === "true"
          }), 200, request);
        }
        if (request.method === "POST" && action === "takeover") return json(await desk(env).takeover(id, actorName(me, body.assignee)), 200, request);
        if (request.method === "POST" && action === "release") return json(await desk(env).release(id), 200, request);
        if (request.method === "POST" && action === "normal") return json(await desk(env).markNormal(id), 200, request);
        if (request.method === "POST" && action === "sensitive") return json(await desk(env).setThreadSensitive(id, body), 200, request);
        if (request.method === "POST" && action === "meta") return json(await desk(env).updateMeta(id, body), 200, request);
        if (request.method === "POST" && action === "county") return json(await desk(env).setThreadCounty(id, body), 200, request);
        if (request.method === "POST" && action === "reassign") {
          if (me.role !== "admin" && me.role !== "supervisor") {
            return json({ error: "只有區域主管或管理員可以轉派案件" }, 403, request);
          }
          return json(await desk(env).reassignThread(id, body.username || body.assignee, actorName(me, body.by)), 200, request);
        }
        if (request.method === "POST" && action === "suggestion") {
          return json(await desk(env).sendSuggestion(id, actorName(me, body.assignee), {
            confirmTone: body.confirmTone === true || body.confirmTone === "true"
          }), 200, request);
        }
        if (request.method === "POST" && action === "complaint") return json(await desk(env).setThreadComplaint(id, body, actorName(me, body.assignee)), 200, request);
        if (request.method === "POST" && action === "repair") return json(await desk(env).createRepairFromCaller(id, body, "staff", actorName(me, body.by || body.assignee)), 200, request);
        if (request.method === "POST" && action === "delete") {
          if (me.role !== "admin") return json({ error: "只有管理員可以刪除案件" }, 403, request);
          return json(await desk(env).deleteThread(id), 200, request);
        }
      }
      return json({ error: "找不到這個功能" }, 404, request);
    } catch (error) {
      const status = error.status || 500;
      if (error.payload) return json(error.payload, status, request);
      const message = status === 500 ? "客服平台暫時無法處理這次操作" : error.message;
      return json({ error: message }, status, request);
    }
  }
};

function desk(env) {
  return env.DESK.getByName("inbox");
}

async function renewalSync(request, env) {
  if (!env.GROK_CALLBACK_SECRET) return json({ error: "尚未設定 Grok callback secret" }, 503, request);
  const token = bearer(request);
  if (!token || !safeEqual(token, env.GROK_CALLBACK_SECRET)) return json({ error: "續約名單同步驗證失敗" }, 401, request);
  const contentType = request.headers.get("Content-Type") || "";
  const payload = contentType.includes("text/csv") || contentType.includes("text/plain")
    ? { csv: await request.text() }
    : await readJson(request);
  return json(await desk(env).syncRenewals(payload), 200, request);
}

async function arrearsSync(request, env) {
  if (!env.GROK_CALLBACK_SECRET) return json({ error: "尚未設定 Grok callback secret" }, 503, request);
  const token = bearer(request);
  if (!token || !safeEqual(token, env.GROK_CALLBACK_SECRET)) return json({ error: "催收資料同步驗證失敗" }, 401, request);
  const payload = await readJson(request);
  return json(await desk(env).syncArrears(payload), 200, request);
}

async function arrearsApi(request, env, url, me) {
  if (request.method === "GET" && url.pathname === "/api/arrears") {
    return json(await desk(env).listArrears(me), 200, request);
  }
  if (request.method === "POST" && url.pathname === "/api/arrears/import") {
    if (me.role !== "admin") return json({ error: "只有管理員可以匯入催收資料" }, 403, request);
    const contentType = request.headers.get("Content-Type") || "";
    let payload;
    if (contentType.includes("text/csv") || contentType.includes("text/plain")) {
      payload = { csv: await request.text(), asOf: url.searchParams.get("asOf") || "" };
    } else {
      payload = await readJson(request);
    }
    return json(await desk(env).importArrears(payload, me), 200, request);
  }
  if (request.method === "POST" && (url.pathname === "/api/arrears/delete" || url.pathname === "/api/arrears/delete-all")) {
    if (me.role !== "admin") return json({ error: "只有管理員可以刪除催收資料" }, 403, request);
    return json(await desk(env).deleteArrearsSnapshot(me), 200, request);
  }
  const revealMatch = url.pathname.match(/^\/api\/arrears\/([^/]+)\/reveal$/);
  if (revealMatch && request.method === "POST") {
    return json(await desk(env).revealArrearsPhone(decodeURIComponent(revealMatch[1]), me), 200, request);
  }
  return json({ error: "找不到這個功能" }, 404, request);
}

async function retellWebhook(request, env) {
  if (!env.RETELL_API_KEY) return json({ error: "尚未設定 RETELL_API_KEY，無法驗證 Retell webhook" }, 503, request);
  const raw = await request.text();
  const signature = request.headers.get("x-retell-signature") || "";
  const valid = await verifyRetellSignature(raw, signature, env.RETELL_API_KEY);
  if (!valid) return new Response("invalid signature", { status: 401 });
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("invalid json", { status: 400 });
  }
  await desk(env).applyRetellWebhook(payload);
  return new Response(null, { status: 204 });
}

async function renewalApi(request, env, url, me) {
  if (request.method === "GET" && url.pathname === "/api/renewals") {
    return json(await desk(env).listRenewals({
      status: url.searchParams.get("status") || "",
      month: url.searchParams.get("month") || "",
      county: url.searchParams.get("county") || "",
      user: me
    }), 200, request);
  }
  if (request.method === "POST" && url.pathname === "/api/renewals") {
    const body = await readJson(request);
    return json(await desk(env).addRenewal(body, me), 200, request);
  }
  if (request.method === "POST" && url.pathname === "/api/renewals/import") {
    const contentType = request.headers.get("Content-Type") || "";
    let csv = "";
    if (contentType.includes("application/json")) {
      const body = await readJson(request);
      csv = body.csv ?? body.text ?? "";
    } else {
      csv = await request.text();
    }
    return json(await desk(env).importRenewals(csv, me), 200, request);
  }
  if (request.method === "POST" && url.pathname === "/api/renewals/call-bulk") {
    const body = await readJson(request);
    return json(await placeRenewalCalls(env, me, body.ids || body.renewalIds || [], body), 200, request);
  }
  if (request.method === "POST" && url.pathname === "/api/renewals/delete-bulk") {
    if (me.role !== "admin") return json({ error: "只有管理員可以刪除續約名單" }, 403, request);
    const body = await readJson(request);
    return json(await desk(env).deleteRenewals(body.ids || body.renewalIds || []), 200, request);
  }
  const renewalDelete = url.pathname.match(/^\/api\/renewals\/([^/]+)\/delete$/);
  if (renewalDelete && request.method === "POST") {
    if (me.role !== "admin") return json({ error: "只有管理員可以刪除續約名單" }, 403, request);
    return json(await desk(env).deleteRenewal(decodeURIComponent(renewalDelete[1])), 200, request);
  }
  const callMatch = url.pathname.match(/^\/api\/renewals\/([^/]+)\/call$/);
  if (callMatch && request.method === "POST") {
    const body = await readJson(request);
    const result = await placeRenewalCalls(env, me, [decodeURIComponent(callMatch[1])], body);
    if (result.results[0] && !result.results[0].ok) {
      const failed = result.results[0];
      return json({ error: failed.error, renewal: failed.renewal }, failed.status || 400, request);
    }
    return json(result.results[0] || result, 200, request);
  }
  const itemMatch = url.pathname.match(/^\/api\/renewals\/([^/]+)$/);
  if (itemMatch && request.method === "PATCH") {
    const body = await readJson(request);
    return json(await desk(env).patchRenewal(decodeURIComponent(itemMatch[1]), body, me), 200, request);
  }
  return json({ error: "找不到這個功能" }, 404, request);
}

async function placeRenewalCalls(env, me, ids, body) {
  if (body?.confirm !== true) {
    throw Object.assign(new Error("請先確認後再撥打"), { status: 400 });
  }
  const missing = retellEnvMissing(env);
  if (missing.length) {
    throw Object.assign(new Error(`尚未設定 ${missing.join("、")}，無法撥打續約電話`), { status: 503 });
  }
  const unique = [...new Set((ids || []).map((id) => String(id || "").trim()).filter(Boolean))];
  if (!unique.length) throw Object.assign(new Error("請選擇要撥打的名單"), { status: 400 });
  if (unique.length > RENEWAL_BULK_MAX) {
    throw Object.assign(new Error(`一次最多撥打 ${RENEWAL_BULK_MAX} 通`), { status: 400 });
  }
  const results = [];
  for (const id of unique) {
    results.push(await placeOneRenewalCall(env, me, id));
  }
  return { ok: results.every((item) => item.ok), results };
}

async function placeOneRenewalCall(env, me, id) {
  let started;
  try {
    started = await desk(env).beginRenewalCall(id, me);
  } catch (error) {
    return { ok: false, id, status: error.status || 500, error: error.message };
  }
  const payload = buildRetellCallBody(started.renewal, env, started.attempt);
  let response;
  try {
    response = await fetch(RETELL_CREATE_CALL_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RETELL_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
  } catch {
    const failed = await desk(env).finishRenewalCall(id, { ok: false, error: "Retell 連線失敗" });
    return { ok: false, id, status: 502, error: "Retell 連線失敗", renewal: failed.renewal };
  }
  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }
  if (!response.ok || !data.call_id) {
    const message = data.message || data.error || `Retell 撥打失敗（${response.status}）`;
    const failed = await desk(env).finishRenewalCall(id, { ok: false, error: message });
    return { ok: false, id, status: 502, error: message, renewal: failed.renewal };
  }
  const done = await desk(env).finishRenewalCall(id, { ok: true, callId: data.call_id });
  return { ok: true, id, renewal: done.renewal };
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
      followup: wake.body.mode === "followup" ? true : data.followup,
      sensitive: data.sensitive,
      category: data.category || ""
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
    followup: body.followup,
    sensitive: body.sensitive,
    category: body.category || ""
  });
  if (body.repair !== undefined) {
    try {
      const created = await desk(env).createRepairFromCaller(String(body.threadId), body.repair, "grok");
      result.repair = { stored: true, id: created.repair.id, status: created.repair.status };
    } catch (error) {
      result.repair = { stored: false, reason: error instanceof Error ? error.message : "修繕紀錄寫入失敗" };
    }
  }
  if (body.notification !== undefined) {
    try {
      const created = await desk(env).createNotificationFromCaller(body.notification, String(body.threadId));
      result.notification = { stored: true, id: created.notification.id };
    } catch (error) {
      result.notification = { stored: false, reason: error instanceof Error ? error.message : "通知寫入失敗" };
    }
  }
  return json(result, 200, request);
}

async function adminBackupApi(request, env, url) {
  if (!env.GROK_CALLBACK_SECRET) return json({ error: "尚未設定 Grok callback secret" }, 503, request);
  const token = bearer(request);
  if (!token || !safeEqual(token, env.GROK_CALLBACK_SECRET)) return json({ error: "管理端驗證失敗" }, 401, request);
  if (request.method === "GET" && url.pathname === "/api/admin/backup-bookmark") {
    return json(await desk(env).currentBookmark(), 200, request);
  }
  if (request.method === "POST" && url.pathname === "/api/admin/restore") {
    const body = await readJson(request);
    const bookmark = body.bookmark ?? body.restoreBookmark ?? "";
    if (!String(bookmark).trim()) return json({ error: "請提供要還原的 bookmark" }, 400, request);
    return json(await desk(env).restoreBookmark(bookmark), 200, request);
  }
  return json({ error: "找不到這個功能" }, 404, request);
}

function callbackAuth(request, env) {
  const token = bearer(request);
  const configured = Boolean(env.GROK_CALLBACK_SECRET);
  if (!token) return { configured, attempted: false, ok: false };
  if (!configured) return { configured, attempted: true, ok: false };
  return { configured, attempted: true, ok: safeEqual(token, env.GROK_CALLBACK_SECRET) };
}

async function bindThreadCounty(request, env, url) {
  const countyMatch = url.pathname.match(/^\/api\/threads\/([^/]+)\/county$/);
  if (!countyMatch || request.method !== "POST") return null;
  const body = await readJson(request);
  return json(await desk(env).setThreadCounty(decodeURIComponent(countyMatch[1]), body), 200, request);
}

async function internalRepairApi(request, env, url) {
  if (request.method === "GET" && url.pathname === "/api/repairs") {
    return json(await desk(env).listRepairs({
      status: url.searchParams.get("status") || "",
      caseKind: url.searchParams.get("caseKind") || "",
      scope: url.searchParams.get("scope") || "",
      threadId: url.searchParams.get("threadId") || ""
    }), 200, request);
  }
  if (request.method === "POST" && url.pathname === "/api/repairs") {
    const body = await readJson(request);
    if (!body.threadId) return json({ error: "缺少 threadId" }, 400, request);
    return json(await desk(env).createRepairFromCaller(body.threadId, body.repair ?? body, "grok"), 200, request);
  }
  const repairMatch = url.pathname.match(/^\/api\/repairs\/([^/]+)(?:\/(attachments))?$/);
  if (repairMatch) {
    const id = decodeURIComponent(repairMatch[1]);
    if (request.method === "GET" && !repairMatch[2]) return json(await desk(env).getRepair(id), 200, request);
    if (request.method === "POST" && !repairMatch[2]) {
      const body = await readJson(request);
      return json(await desk(env).updateRepair(id, body, "AI"), 200, request);
    }
    if (request.method === "POST" && repairMatch[2] === "attachments") {
      const body = await readJson(request);
      return json(await desk(env).addRepairAttachment(id, body, "grok"), 200, request);
    }
  }
  if (request.method === "POST" && url.pathname === "/api/notifications") {
    const body = await readJson(request);
    return json(await desk(env).createNotificationFromCaller(body.notification ?? body, body.threadId || ""), 200, request);
  }
  return null;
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
      role = result.role || "staff";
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
    if (me.username === "admin") return label && label !== "客服" ? `${label}（admin）` : "admin";
    return me.displayName || me.username;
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

async function servePublicMedia(request, env, token) {
  const meta = await desk(env).getPublicMedia(token);
  if (!meta) return json({ error: "找不到這個檔案" }, 404, request);
  const range = parseByteRange(request.headers.get("Range"), meta.byteLength);
  if (range.unsatisfiable) {
    return new Response(null, {
      status: 416,
      headers: {
        "Content-Range": `bytes */${meta.byteLength}`,
        "Accept-Ranges": "bytes",
        ...cors(request)
      }
    });
  }
  const length = meta.byteLength ? range.end - range.start + 1 : 0;
  const download = meta.kind === "file";
  const filename = String(meta.filename || "download").replace(/"/g, "");
  const headers = {
    "Content-Type": meta.contentType || "application/octet-stream",
    "Content-Length": String(length),
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
    ...cors(request)
  };
  if (range.partial) headers["Content-Range"] = `bytes ${range.start}-${range.end}/${meta.byteLength}`;
  if (request.method === "HEAD" || !meta.byteLength) {
    return new Response(null, { status: range.partial ? 206 : 200, headers });
  }
  const stub = desk(env);
  const stream = new ReadableStream({
    async start(controller) {
      try {
        let offset = range.start;
        while (offset <= range.end) {
          const seq = Math.floor(offset / CHUNK_BYTES);
          const chunk = asBytes(await stub.readPublicChunk(token, seq));
          if (!chunk.byteLength) {
            controller.error(new Error("missing chunk"));
            return;
          }
          const chunkStart = seq * CHUNK_BYTES;
          const from = offset - chunkStart;
          const to = Math.min(chunk.byteLength, range.end - chunkStart + 1);
          controller.enqueue(chunk.slice(from, to));
          offset = chunkStart + to;
        }
        controller.close();
      } catch (error) {
        controller.error(error);
      }
    }
  });
  return new Response(stream, { status: range.partial ? 206 : 200, headers });
}

function asBytes(value) {
  if (!value) return new Uint8Array();
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (Array.isArray(value)) return Uint8Array.from(value);
  return new Uint8Array();
}

function cors(request) {
  const origin = request.headers.get("Origin");
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Range",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS",
    "Access-Control-Expose-Headers": "Accept-Ranges, Content-Range, Content-Length, Content-Disposition",
    Vary: "Origin"
  };
}
