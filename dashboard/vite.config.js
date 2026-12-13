
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config({
  path: fileURLToPath(
    new URL("../.env", import.meta.url)
  )
});

const API_KEY = process.env.API_KEY;
const ADMIN_API_KEY = process.env.ADMIN_API_KEY;

const GATEWAY_URL =
  process.env.GATEWAY_URL || "http://127.0.0.1:4000";

if (
  process.argv.includes("dev") &&
  (!API_KEY || !ADMIN_API_KEY)
) {
  throw new Error("Missing gateway credentials");
}

const allowedRoutes = new Map([
  ["GET /health", "public"],
  ["GET /servers", "admin"],
  ["GET /metrics", "admin"],
  ["GET /cache/stats", "admin"],
  ["DELETE /cache/products", "admin"],
  ["GET /api/products", "api"]
]);

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "nexusgate-proxy-guard",

      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const path = req.url.split("?")[0];

          if (!path.startsWith("/monitor")) {
            return next();
          }

          const endpoint = path.replace(/^\/monitor/, "");
          const route = `${req.method} ${endpoint}`;

          if (!allowedRoutes.has(route)) {
            res.statusCode = 403;

            res.setHeader(
              "Content-Type",
              "application/json"
            );

            return res.end(JSON.stringify({
              error: "Forbidden proxy route"
            }));
          }

          next();
        });
      }
    }
  ],

  server: {
    host: process.env.DASHBOARD_HOST || "127.0.0.1",
    port: 5173,
    strictPort: true,

    proxy: {
      "/monitor": {
        target: GATEWAY_URL,
        changeOrigin: true,

        rewrite: path =>
          path.replace(/^\/monitor/, ""),

        configure: proxy => {
          proxy.on("proxyReq", proxyReq => {
            const path = proxyReq.path.split("?")[0];
            const route = `${proxyReq.method} ${path}`;
            const access = allowedRoutes.get(route);

            proxyReq.removeHeader("x-api-key");
            proxyReq.removeHeader("x-admin-key");

            if (access === "api") {
              proxyReq.setHeader("x-api-key", API_KEY);
            }

            if (access === "admin") {
              proxyReq.setHeader(
                "x-admin-key",
                ADMIN_API_KEY
              );
            }
          });
        }
      }
    }
  }
});
