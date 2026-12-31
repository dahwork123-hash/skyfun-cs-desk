# 星鴻客服平台

前端在 `docs/`（正式環境走 GitHub Pages）。後端是 Cloudflare Worker `skyfun-cs-desk`，資料放在名為 `inbox` 的 SQLite Durable Object。

密鑰只放 Worker 環境變數，程式只引用名稱：`LINE_CHANNEL_SECRET`、`LINE_CHANNEL_ACCESS_TOKEN`、`GROK_WEBHOOK_URL`、`GROK_WEBHOOK_AUTH`、`GROK_CALLBACK_SECRET`、`CONSOLE_PASSWORD`、`RETELL_API_KEY`、`RETELL_FROM_NUMBER`、`RETELL_RENEWAL_AGENT_ID`。

## 測試

```bash
cd worker && npm test
```

## 部署

正式環境（GitHub Pages 前端 + 正式 Worker）：

```bash
cd worker
npx wrangler deploy
```

可選：部署時注入版本號，方便 `/api/health` 比對前後端。

```bash
npx wrangler deploy --var BUILD_VERSION:$(git rev-parse --short HEAD)
```

預覽環境（獨立 Worker `skyfun-cs-desk-preview`、獨立 Durable Object、不含 LINE token，因此不會傳訊給真實客戶）：

```bash
cd worker
npx wrangler deploy --env preview
```

預覽 Worker 會把 `docs/` 當成靜態資源提供。從 preview 的 `workers.dev` 開啟時，前端會改打自己的 origin。正式 GitHub Pages 仍使用正式 API。沒有 query-param API override。

Wrangler environments 不會繼承頂層 `migrations`。`env.preview` 必須自己帶上 `"migrations": [{ "tag": "v1", "new_sqlite_classes": ["Desk"] }]`，否則預覽 Worker 沒有 Durable Object class migration，所有 DO 呼叫都會 500。頂層 `migrations` 維持不變，只給正式環境使用。

預覽環境仍需另外設定 `CONSOLE_PASSWORD`、`GROK_CALLBACK_SECRET` 等密鑰；不要設定 LINE token。

## Grok callback 敏感欄位

`POST /api/grok/reply` 在 handoff 時可加：

- `sensitive`: `true` 時把該對話標成敏感案件
- `category`: 簡短類別，例如 `合約糾紛`、`欠租 / 租金未入帳 / 匯款`、`個資`、`報價`、`緊急修繕`

敏感案件不會在 30 分鐘無人回覆後自動交回 AI，需由客服按「交回 AI」。

## 部署前備份

部署前先取得 Durable Object 的 PITR bookmark（Bearer `GROK_CALLBACK_SECRET`）：

```bash
curl -sS https://skyfun-cs-desk.jeff54317.workers.dev/api/admin/backup-bookmark \
  -H "Authorization: Bearer $GROK_CALLBACK_SECRET"
```

若要還原，必須明確帶上 bookmark。還原會在下一次 Durable Object 啟動時覆寫目前資料：

```bash
curl -sS https://skyfun-cs-desk.jeff54317.workers.dev/api/admin/restore \
  -H "Authorization: Bearer $GROK_CALLBACK_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"bookmark":"<上一步拿到的 bookmark>"}'
```

`GET /api/health` 會回傳 `version`，可用來確認前端與後端是否同一版。

## 敏感詞與語氣檢查

客服送出的文字會先做變形比對（含諧音、注音、簡繁與分隔符號），再視設定呼叫 Workers AI 判斷語氣。AI 使用 `[ai]` binding，模型為 `@cf/zai-org/glm-4.7-flash`。AI 失敗或超過 3 秒時放行，但敏感詞規則仍會擋下。Grok callback 不走這兩層檢查。

## 續約名單

後台「續約名單」列出合約即將到期的房東與房客。電話只會在已登入客服對該列按下「確認撥打」後送出，系統不會自動外撥。

外撥前請在 Worker 設定：

- `RETELL_API_KEY`
- `RETELL_FROM_NUMBER`
- `RETELL_RENEWAL_AGENT_ID`

並在 Retell 續約詢問 agent 設定 webhook URL：

`https://skyfun-cs-desk.jeff54317.workers.dev/retell/webhook`

缺少上述任一變數時，撥打 API 會回 503。

### 公司系統同步 `POST /api/renewals/sync`

之後若公司系統要推送「合約剩兩個月」名單，用 Bearer `GROK_CALLBACK_SECRET` 呼叫此內部端點。可送 JSON `{ "rows": [ ... ] }`、`{ "csv": "..." }`，或 `Content-Type: text/csv` 的 CSV 本文。CSV 欄位與後台匯入相同：`case_id, 角色, 姓名, 電話, 地址, 縣市, 到期日, 負責專員`。同一 `case_id` + 角色會更新資料，不會另開一筆；通話進行中的列會略過。此端點只寫入名單，不會撥打電話。
