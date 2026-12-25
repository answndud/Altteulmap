import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { parseEnv } from "node:util";
import { defineConfig, loadEnv } from "vite";

const HYPERDRIVE_LOCAL_ENV =
  "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE";

// wrangler.jsonc의 localConnectionString은 DATABASE_URL보다 우선하므로, 로컬 dev·preview에서는
// DATABASE_URL(환경 변수, 없으면 .dev.vars)을 넘겨 준다. .env 파일은 운영 URL이 있을 수 있어 읽지 않는다.
function useLocalDatabaseUrl() {
  const devVars = existsSync(".dev.vars")
    ? parseEnv(readFileSync(".dev.vars", "utf8"))
    : {};
  const databaseUrl = process.env.DATABASE_URL || devVars.DATABASE_URL;

  if (databaseUrl) {
    process.env[HYPERDRIVE_LOCAL_ENV] ??= databaseUrl;
  }
}

export default defineConfig(({ mode }) => {
  useLocalDatabaseUrl();
  const env = loadEnv(mode, process.cwd(), "");

  return {
    define: {
      "process.env.NAVER_MAP_CLIENT_ID": JSON.stringify(
        env.NAVER_MAP_CLIENT_ID ?? "",
      ),
      "process.env.NAVER_MAP_KEY_ID": JSON.stringify(
        env.NAVER_MAP_KEY_ID ?? "",
      ),
    },
    plugins: [
      react(),
      cloudflare({
        configPath: "./wrangler.jsonc",
      }),
    ],
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    server: {
      port: 5173,
    },
  };
});
