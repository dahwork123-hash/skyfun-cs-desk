# 社宅客服後台（skyfun-cs-desk）

訊息中心前端在 `docs/`（GitHub Pages）。API 是 Cloudflare Worker + SQLite Durable Object（`getByName('inbox')`），程式在 `worker/`。

測試：

```sh
cd worker && npm test
```

## 部署

正式環境（GitHub Pages 前端仍使用既有 Worker）：

```sh
cd worker
npx wrangler deploy
```

預覽環境（獨立 Worker `skyfun-cs-desk-preview`、獨立 Durable Object、示範資料、不設定 LINE token）：

```sh
cd worker
npx wrangler deploy --env preview
```

預覽 Worker 會把 `docs/` 當成 Workers static assets 提供。前端若從非正式環境的 `*.workers.dev` 開啟，會改打自己的 origin；GitHub Pages 正式站仍使用 `https://skyfun-cs-desk.jeff54317.workers.dev`。沒有 query-param API 覆寫。

預覽環境密鑰請用 Worker secrets 設定，不要寫進程式或設定檔：

```sh
npx wrangler secret put CONSOLE_PASSWORD --env preview
npx wrangler secret put GROK_CALLBACK_SECRET --env preview
npx wrangler secret put GROK_WEBHOOK_AUTH --env preview
```

預覽環境不要設定 `LINE_CHANNEL_ACCESS_TOKEN` 或 `LINE_CHANNEL_SECRET`，避免對真實客人送訊。

## Grok callback 敏感欄位

`POST /api/grok/reply` 在既有 `threadId` / `reply` / `handoff` / `reason` / `complaint` / `followup` 之外，可選：

- `sensitive`: `true` 時，轉人工後標成敏感案件
- `category`: 例如 `合約糾紛`、`欠租`、`個資`

客訴等級 S/A/B/C、轉人工當下的關鍵字（解約、違約、押金、欠租、租金沒有入帳、匯款、合約、身分證、個資、存證信函、律師、提告等），以及客服在「標籤與推播控制」手動勾選，也會標成敏感。敏感案件不會因 30 分鐘未回覆自動交回 AI；只有客服按下「交回 AI」才會回到 AI，並清除敏感標記。

## 部署前備份（PITR bookmark）

Durable Object SQLite 支援過去 30 天的 point-in-time recovery。部署前先取得 bookmark：

```sh
curl -sS https://skyfun-cs-desk.jeff54317.workers.dev/api/admin/backup-bookmark \
  -H "Authorization: Bearer $GROK_CALLBACK_SECRET"
```

回應含 `bookmark`。請把該值保存在部署紀錄，不要寫進程式庫。

若要還原，必須明確帶上 bookmark 與 `confirm: true`。還原會在 Durable Object 下次啟動時覆寫目前資料：

```sh
curl -sS https://skyfun-cs-desk.jeff54317.workers.dev/api/admin/restore-bookmark \
  -H "Authorization: Bearer $GROK_CALLBACK_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"bookmark":"<先前取得的 bookmark>","confirm":true}'
```

這兩個端點只接受 `GROK_CALLBACK_SECRET`，屬於管理員操作。本機或測試環境可能無法使用 PITR。還原請求可能因 Durable Object `abort()` 而中斷，之後再呼叫一次 `GET /api/admin/backup-bookmark` 確認狀態。
