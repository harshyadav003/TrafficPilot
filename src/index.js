
import express from "express";
import helmet from "helmet";
import session from "express-session";
import { RedisStore } from "connect-redis";
import bcrypt from "bcryptjs";
import { readFile } from "node:fs/promises";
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

import redis, { connectRedis } from "./redis.js";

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

const SESSION_NAME = "trafficpilot.sid";

connectRedis();
startHealthChecks();

// ========================================
// REQUEST LOGGING AND METRICS
// ========================================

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

// ========================================
// SESSION CONFIGURATION
// ========================================

if (config.sessionSecure) {
  app.set("trust proxy", 1);
}

const sessionStore = new RedisStore({
  client: redis,
  prefix: "trafficpilot:session:"
});

const sessionMiddleware = session({
  store: sessionStore,
  name: SESSION_NAME,
  secret: config.sessionSecret,
  resave: false,
  saveUninitialized: false,

  cookie: {
    httpOnly: true,
    secure: config.sessionSecure,
    sameSite: "strict",
    maxAge: config.sessionMaxAge,
    path: "/"
  }
});

app.use(
  "/auth",
  express.json({ limit: "10kb" }),
  sessionMiddleware
);

// ========================================
// LOGIN RATE LIMITING
// ========================================

const LOGIN_LIMIT = 5;
const LOGIN_WINDOW = 900;

async function loginRateLimiter(req, res, next) {
  try {
    const key = "trafficpilot:login:global";

    const attempts = await redis.eval(
      `
      local count = redis.call("INCR", KEYS[1])

      if count == 1 then
        redis.call("EXPIRE", KEYS[1], ARGV[1])
      end

      return count
      `,
      {
        keys: [key],
        arguments: [String(LOGIN_WINDOW)]
      }
    );

    if (attempts > LOGIN_LIMIT) {
      const ttl = await redis.ttl(key);

      res.setHeader(
        "Retry-After",
        Math.max(1, ttl)
      );

      return res.status(429).json({
        error: "Too many login attempts",
        message: "Please try again later."
      });
    }

    next();

  } catch (error) {
    return res.status(503).json({
      error: "Authentication temporarily unavailable"
    });
  }
}

// ========================================
// AUTHENTICATION HELPERS
// ========================================

async function verifyCredentials(username, password) {
  if (username !== "admin") {
    return false;
  }

  // Cloud authentication
  const cloudHash = process.env.ADMIN_PASSWORD_HASH;

  if (cloudHash) {
    return bcrypt.compare(password, cloudHash);
  }

  // Local authentication
  const contents = await readFile(
    config.authFile,
    "utf8"
  );

  const entries = contents
    .split(/\r?\n/)
    .filter(Boolean);

  const adminEntry = entries.find(
    line => line.startsWith("admin:")
  );

  if (!adminEntry) {
    throw new Error("Admin account not configured");
  }

  const hash = adminEntry
    .slice(adminEntry.indexOf(":") + 1)
    .trim()
    .replace(/^\$2y\$/, "$2b$");

  return bcrypt.compare(password, hash);
}

function requireSession(req, res, next) {
  res.setHeader("Cache-Control", "no-store");

  if (
    !req.session?.authenticated ||
    req.session.username !== "admin"
  ) {
    return res.status(401).json({
      error: "Authentication required"
    });
  }

  next();
}

// Reject cross-site browser requests.

function sameOriginOnly(req, res, next) {
  const origin = req.get("origin");
  const fetchSite = req.get("sec-fetch-site");

  if (fetchSite === "cross-site") {
    return res.status(403).json({
      error: "Cross-site request rejected"
    });
  }

  if (origin) {
    try {
      const parsed = new URL(origin);

      if (
        parsed.host !== req.get("host") ||
        !["http:", "https:"].includes(parsed.protocol)
      ) {
        return res.status(403).json({
          error: "Invalid request origin"
        });
      }
    } catch {
      return res.status(403).json({
        error: "Invalid request origin"
      });
    }
  }

  next();
}

// ========================================
// LOGIN ENDPOINT
// ========================================

app.post(
  "/auth/login",
  sameOriginOnly,
  loginRateLimiter,
  async (req, res) => {
    res.setHeader("Cache-Control", "no-store");

    const { username, password } = req.body || {};

    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      !username.trim() ||
      !password ||
      username.length > 100 ||
      Buffer.byteLength(password, "utf8") > 72
    ) {
      return res.status(400).json({
        error: "Invalid username or password"
      });
    }

    try {
      const valid = await verifyCredentials(
        username.trim(),
        password
      );

      if (!valid) {
        return res.status(401).json({
          error: "Invalid username or password"
        });
      }

      // Prevent session fixation.

      await new Promise((resolve, reject) => {
        req.session.regenerate(error => {
          if (error) reject(error);
          else resolve();
        });
      });

      req.session.authenticated = true;
      req.session.username = "admin";
      req.session.loginTime = Date.now();

      await new Promise((resolve, reject) => {
        req.session.save(error => {
          if (error) reject(error);
          else resolve();
        });
      });

      return res.json({
        success: true,
        username: "admin",
        message: "Login successful"
      });

    } catch (error) {
      console.error(
        "Authentication error:",
        error.message
      );

      return res.status(503).json({
        error: "Authentication temporarily unavailable"
      });
    }
  }
);

// ========================================
// SESSION VERIFICATION
// ========================================

app.get(
  "/auth/session",
  requireSession,
  (req, res) => {
    res.json({
      authenticated: true,
      username: req.session.username
    });
  }
);

// Used by Nginx auth_request.

app.get(
  "/auth/verify",
  requireSession,
  (req, res) => {
    res.sendStatus(204);
  }
);

// ========================================
// LOGOUT ENDPOINT
// ========================================

app.post(
  "/auth/logout",
  sameOriginOnly,
  (req, res) => {
    res.setHeader("Cache-Control", "no-store");

    req.session.destroy(error => {
      if (error) {
        return res.status(503).json({
          error: "Logout failed"
        });
      }

      res.clearCookie(SESSION_NAME, {
        httpOnly: true,
        secure: config.sessionSecure,
        sameSite: "strict",
        path: "/"
      });

      return res.json({
        success: true,
        message: "Logged out successfully"
      });
    });
  }
);

// ========================================
// PUBLIC HEALTH ENDPOINT
// ========================================

app.get("/health", (req, res) => {
  res.json({
    service: "TrafficPilot",
    status: "ok",
    version: "0.9.0"
  });
});

// ========================================
// PROTECTED ADMINISTRATIVE ENDPOINTS
// ========================================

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

// ========================================
// API AUTHENTICATION AND RATE LIMITING
// ========================================

app.use("/api", authenticate, rateLimiter);

// ========================================
// PRODUCTS ENDPOINT
// ========================================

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

// ========================================
// UNKNOWN ROUTES
// ========================================

app.use((req, res) => {
  res.status(404).json({
    error: "Not Found"
  });
});

// ========================================
// ERROR HANDLING
// ========================================

app.use((error, req, res, next) => {
  console.error("Gateway error:", error.message);

  if (res.headersSent) {
    return next(error);
  }

  if (error.status === 400 || error.status === 413) {
    return res.status(error.status).json({
      error: "Invalid request body"
    });
  }

  return res.status(503).json({
    error: "Service temporarily unavailable"
  });
});

// ========================================
// START GATEWAY
// ========================================

app.listen(
  PORT,
  process.env.HOST || "127.0.0.1",
  () => {
    console.log(
      `TrafficPilot v0.9.0 listening on port ${PORT}`
    );

    console.log(
      `Environment: ${config.nodeEnv}`
    );
  }
);
