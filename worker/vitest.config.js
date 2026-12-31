import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      remoteBindings: false,
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          DEMO_MODE: "1",
          GROK_WEBHOOK_URL: "https://example.test/grok",
          GROK_WEBHOOK_AUTH: "test-grok-auth",
          GROK_CALLBACK_SECRET: "test-callback-secret",
          LINE_CHANNEL_SECRET: "test-line-secret",
          CONSOLE_PASSWORD: "test-console-password"
        }
      }
    })
  ]
});
