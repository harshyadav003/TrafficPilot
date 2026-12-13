
import express from "express";
import helmet from "helmet";
import { randomUUID } from "node:crypto";

import { config } from "./config.js";
import { forward } from "./gateway.js";

import {
  authenticate,
  authenticateAdmin
} from "./middleware/auth.js";

import { rateLimiter } from "./middleware/rateLimiter.js";

import {
  getNextServer,
  markFailure,
  markSuccess,
  getServerStatus,
  startHealthChecks
} from "./loadBalancer.js";

import { connectRedis } from "./redis.js";

import {
  getCache,
  setCache,
  deleteCache,
  getCacheMetrics
} from "./cache.js";

import {
  recordRequest,
  getMetrics
} from "./metrics.js";

const app = express();

app.disable("x-powered-by");

app.use(helmet());

const PORT = config.port;

const CACHE_KEY = "nexusgate:products";
const CACHE_TTL = 30;

connectRedis();
startHealthChecks();

// Request logging and metrics

app.use((req, res, next) => {
  const id = randomUUID();
  const start = performance.now();

  res.setHeader("X-Request-Id", id);

  res.on("finish", () => {
    const log = {
      id,
      method: req.method,
      path: req.originalUrl.split("?")[0],
      upstream: res.locals.upstream || null,
      attempts: res.locals.attempts || 0,
      cache: res.getHeader("X-Cache") || null,
      status: res.statusCode,
      ms: Math.round(performance.now() - start)
    };

    console.log(JSON.stringify(log));

    if (log.path.startsWith("/api/")) {
      recordRequest(log);
    }
  });

  next();
});

// Public health endpoint

app.get("/health", (req, res) => {
  res.json({
    service: "NexusGate",
    status: "ok",
    version: "0.9.0"
  });
});

// Protected administrative endpoints

app.get("/servers", authenticateAdmin, (req, res) => {
  res.json(getServerStatus());
});

app.get("/cache/stats", authenticateAdmin, (req, res) => {
  res.json(getCacheMetrics());
});

app.get("/metrics", authenticateAdmin, (req, res) => {
  res.json(getMetrics());
});

app.delete(
  "/cache/products",
  authenticateAdmin,
  async (req, res) => {
    const success = await deleteCache(CACHE_KEY);

    return res.status(success ? 200 : 503).json({
      success,
      message: success
        ? "Products cache cleared"
        : "Cache unavailable"
    });
  }
);

// API authentication and rate limiting

app.use("/api", authenticate, rateLimiter);

// Products endpoint

app.get("/api/products", async (req, res) => {
  const cached = await getCache(CACHE_KEY);

  if (cached !== null) {
    res.setHeader("X-Cache", "HIT");

    return res.status(200).json({
      ...cached,
      source: "cache"
    });
  }

  res.setHeader("X-Cache", "MISS");

  const attempted = new Set();
  const maxAttempts = getServerStatus().length;

  for (let i = 0; i < maxAttempts; i++) {
    const upstream = getNextServer(attempted);

    if (!upstream) {
      break;
    }

    attempted.add(upstream);

    res.locals.upstream = upstream;
    res.locals.attempts = attempted.size;

    try {
      const response = await forward(
        "/products",
        upstream
      );

      if (response.status >= 500) {
        throw new Error("Upstream failure");
      }

      const data = await response.json();

      markSuccess(upstream);

      if (response.status === 200) {
        await setCache(
          CACHE_KEY,
          data,
          CACHE_TTL
        );
      }

      return res.status(response.status).json({
        ...data,
        source: "upstream"
      });

    } catch (error) {
      markFailure(upstream);

      console.error(
        `Failover: ${upstream} failed`,
        error.message
      );
    }
  }

  return res.status(503).json({
    error: "Service unavailable",
    message: "No available upstream server"
  });
});

// Unknown routes

app.use((req, res) => {
  res.status(404).json({
    error: "Not Found"
  });
});

// Start gateway

app.listen(PORT, process.env.HOST || "127.0.0.1", () => {
  console.log(
    `NexusGate v0.9.0 listening on port ${PORT}`
  );

  console.log(
    `Environment: ${config.nodeEnv}`
  );
});
