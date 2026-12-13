
import express from "express";
import helmet from "helmet";
import session from "express-session";
import { RedisStore } from "connect-redis";
import bcrypt from "bcryptjs";
import { readFile } from "node:fs/promises";
import { randomUUID, createHmac } from "node:crypto";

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
    (req.session.username !== "admin")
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
      req.session.role = "admin";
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

app.get("/auth/session", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.session?.authenticated && req.session.username === "admin") {
    return res.json({ authenticated: true, role: "admin", username: "admin" });
  }
  if (req.session?.role === "demo") {
    if (Date.now() >= req.session.demoExpiresAt) {
      req.session.destroy(() => {});
      res.clearCookie(SESSION_NAME, { httpOnly: true, secure: config.sessionSecure,
        sameSite: "strict", path: "/" });
      return res.status(401).json({ error: "Demo session expired", code: "DEMO_EXPIRED" });
    }
    return res.json({ authenticated: true, role: "demo", username: "demo",
      expiresAt: req.session.demoExpiresAt,
      remainingMs: Math.max(0, req.session.demoExpiresAt - Date.now()),
      serverTime: Date.now() });
  }
  return res.status(401).json({ error: "Authentication required" });
});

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
// TIME-LIMITED, ISOLATED LIVE DEMO
// ========================================
// Requests reach real upstreams and PostgreSQL, but demo-specific
// Redis keys, counters and fault injection never alter admin resources.
// Redis enforces the 150-second absolute expiry and a best-effort
// 24-hour visitor cooldown. Anonymous repeat access cannot be made
// impossible without verified identity.

const DEMO_DURATION_MS = 150_000;
const DEMO_COOLDOWN_SEC = 86_400;
const DEMO_KEY_TTL = 300;
const DEMO_CACHE_TTL = 30;
const DEMO_IP_DAILY_LIMIT = 5;

const demoKey = (req, suffix) =>
  `trafficpilot:demo:${req.session.demoId}:${suffix}`;

const demoName = index => `Backend ${index + 1}`;

function visitorFingerprint(req) {
  // X-Real-IP is overwritten by the trusted Nginx proxy, not supplied
  // directly by the browser. Use a keyed digest instead of storing IPs.
  const ip = req.get("x-real-ip") || req.ip || "unknown";
  const ua = (req.get("user-agent") || "unknown").slice(0, 300);
  const hash = value => createHmac("sha256", config.sessionSecret)
    .update(value).digest("hex");
  return { visitor: hash(`${ip}|${ua}`), ip: hash(ip) };
}

function ensureDemoSession(req, res, next) {
  res.setHeader("Cache-Control", "no-store");
  if (req.session?.role !== "demo" || !req.session.demoId) {
    return res.status(401).json({ error: "Demo login required", code: "DEMO_AUTH_REQUIRED" });
  }
  if (!Number.isFinite(req.session.demoExpiresAt) ||
      Date.now() >= req.session.demoExpiresAt) {
    req.session.destroy(() => {});
    res.clearCookie(SESSION_NAME, {
      httpOnly: true, secure: config.sessionSecure,
      sameSite: "strict", path: "/"
    });
    return res.status(401).json({ error: "Demo session expired", code: "DEMO_EXPIRED" });
  }
  next();
}

async function reserveDemoSlot(req) {
  const fingerprint = visitorFingerprint(req);
  const keys = [
    `trafficpilot:demo:cooldown:${fingerprint.visitor}`,
    `trafficpilot:demo:ip-starts:${fingerprint.ip}`
  ];
  // Single Redis Lua operation prevents parallel-tabs cooldown bypass.
  const answer = await redis.eval(`
    local existing = redis.call('TTL', KEYS[1])
    if existing > 0 then return {0, existing} end
    local used = tonumber(redis.call('GET', KEYS[2]) or '0')
    if used >= tonumber(ARGV[2]) then
      return {0, math.max(redis.call('TTL', KEYS[2]), 1)}
    end
    redis.call('SET', KEYS[1], '1', 'EX', ARGV[1])
    local nextCount = redis.call('INCR', KEYS[2])
    if nextCount == 1 then redis.call('EXPIRE', KEYS[2], ARGV[1]) end
    return {1, 0}
  `, { keys, arguments: [String(DEMO_COOLDOWN_SEC), String(DEMO_IP_DAILY_LIMIT)] });
  return { ok: Number(answer[0]) === 1, retryAfter: Number(answer[1]) };
}

app.post("/auth/demo/start", sameOriginOnly, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.session?.authenticated && req.session.username === "admin") {
      return res.status(409).json({ error: "Sign out of admin before starting demo" });
    }
    const slot = await reserveDemoSlot(req);
    if (!slot.ok) {
      res.setHeader("Retry-After", String(Math.max(1, slot.retryAfter)));
      return res.status(429).json({
        error: "Demo already used. Access is available again after the 24-hour cooldown.",
        code: "DEMO_COOLDOWN", retryAfterSeconds: Math.max(1, slot.retryAfter)
      });
    }
    await new Promise((resolve, reject) => req.session.regenerate(error =>
      error ? reject(error) : resolve()));
    const expiresAt = Date.now() + DEMO_DURATION_MS;
    req.session.authenticated = true;
    req.session.username = "demo";
    req.session.role = "demo";
    req.session.demoId = randomUUID();
    req.session.demoExpiresAt = expiresAt;
    req.session.cookie.maxAge = DEMO_DURATION_MS;
    await new Promise((resolve, reject) => req.session.save(error =>
      error ? reject(error) : resolve()));
    return res.status(201).json({
      authenticated: true, role: "demo", username: "demo", expiresAt,
      remainingMs: DEMO_DURATION_MS, serverTime: Date.now(),
      cooldownUntil: expiresAt + DEMO_COOLDOWN_SEC - DEMO_DURATION_MS
    });
  } catch (error) {
    console.error("Demo start error:", error.message);
    return res.status(503).json({ error: "Demo temporarily unavailable" });
  }
});

function demoRoute(handler) {
  return [sessionMiddleware, ensureDemoSession, async (req, res) => {
    try {
      // Per-session and global quotas also protect metrics polling and
      // fault-control routes, not just the product API token bucket.
      const quota = await redis.eval(`
        local sessionCount = redis.call('INCR', KEYS[1])
        if sessionCount == 1 then redis.call('EXPIRE', KEYS[1], 300) end
        local globalCount = redis.call('INCR', KEYS[2])
        if globalCount == 1 then redis.call('EXPIRE', KEYS[2], 60) end
        return {sessionCount, globalCount}
      `, { keys: [demoKey(req, "request-budget"), "trafficpilot:demo:global-minute"], arguments: [] });
      if (Number(quota[0]) > 300 || Number(quota[1]) > 1500) {
        res.setHeader("Retry-After", "60");
        return res.status(429).json({ error: "Demo request quota reached. Please try later." });
      }
      await handler(req, res);
    } catch (error) {
      console.error("Demo operation error:", error.message);
      if (!res.headersSent) res.status(503).json({ error: "Demo service temporarily unavailable" });
    }
  }];
}

const asNumber = value => Number(value || 0);

async function demoCounters(req) {
  return redis.hGetAll(demoKey(req, "stats"));
}

async function demoLog(req, { status, started, cache = null, upstream = null, attempts = 0 }) {
  const now = Date.now();
  const ms = Math.max(0, Math.round(performance.now() - started));
  const entry = {
    id: randomUUID(), timestamp: now, method: "GET", path: "/demo/api/products",
    status, ms, cache, upstream, attempts
  };
  const logsKey = demoKey(req, "logs");
  const statsKey = demoKey(req, "stats");
  const codesKey = demoKey(req, "codes");
  const latencyKey = demoKey(req, "latencies");
  const secondsKey = demoKey(req, "timestamps");
  await redis.multi()
    .hIncrBy(statsKey, "totalRequests", 1)
    .hIncrBy(statsKey, "totalLatency", ms)
    .hIncrBy(codesKey, String(status), 1)
    .lPush(logsKey, JSON.stringify(entry)).lTrim(logsKey, 0, 49)
    .lPush(latencyKey, String(ms)).lTrim(latencyKey, 0, 999)
    .zAdd(secondsKey, { score: now, value: entry.id })
    .zRemRangeByScore(secondsKey, "-inf", now - 60_001)
    .expire(statsKey, DEMO_KEY_TTL).expire(codesKey, DEMO_KEY_TTL)
    .expire(logsKey, DEMO_KEY_TTL).expire(latencyKey, DEMO_KEY_TTL)
    .expire(secondsKey, DEMO_KEY_TTL)
    .exec();
}

// Limit demo API actions per session, independently of the real API key.
async function consumeDemoToken(req) {
  const key = demoKey(req, "bucket");
  const result = await redis.eval(`
    local previous = tonumber(redis.call('HGET', KEYS[1], 'at') or ARGV[1])
    local tokens = tonumber(redis.call('HGET', KEYS[1], 'tokens') or '5')
    local elapsed = math.max(0, tonumber(ARGV[1]) - previous)
    tokens = math.min(5, tokens + elapsed / 1000)
    local allowed = 0
    if tokens >= 1 then tokens = tokens - 1; allowed = 1 end
    redis.call('HSET', KEYS[1], 'at', ARGV[1], 'tokens', tostring(tokens))
    redis.call('EXPIRE', KEYS[1], 300)
    return {allowed, math.ceil((1 - tokens) * 1000)}
  `, { keys: [key], arguments: [String(Date.now())] });
  return { allowed: Number(result[0]) === 1, retryMs: Math.max(1, Number(result[1])) };
}

async function getFaultState(req) {
  const state = await redis.hGetAll(demoKey(req, "fault"));
  return {
    down: state.down === "1", failures: asNumber(state.failures),
    openUntil: asNumber(state.openUntil)
  };
}

async function demoServers(req) {
  const fault = await getFaultState(req);
  const now = Date.now();
  return getServerStatus().map((server, index) => {
    const injected = index === 1 && fault.down;
    const circuitState = index === 1 && fault.openUntil
      ? (fault.openUntil > now ? "OPEN" : "HALF-OPEN")
      : server.circuitBreaker.state;
    return {
      url: demoName(index), healthy: server.healthy && !injected,
      failures: index === 1 ? fault.failures : server.failures,
      demoFaultInjected: injected,
      circuitBreaker: {
        state: circuitState,
        failures: index === 1 ? fault.failures : server.circuitBreaker.failures,
        failureThreshold: 3, cooldown: 10000,
        retryAfterMs: index === 1 ? Math.max(0, fault.openUntil - now) : server.circuitBreaker.retryAfterMs
      }
    };
  });
}

app.get("/demo/health", ...demoRoute(async (req, res) => {
  res.json({ service: "TrafficPilot", status: "ok", version: "0.9.0", demo: true });
}));

app.get("/demo/servers", ...demoRoute(async (req, res) => {
  res.json(await demoServers(req));
}));

app.get("/demo/cache/stats", ...demoRoute(async (req, res) => {
  const stats = await demoCounters(req);
  const hits = asNumber(stats.hits);
  const misses = asNumber(stats.misses);
  res.json({ hits, misses, writes: asNumber(stats.writes), errors: asNumber(stats.errors),
    connected: redis.isReady, hitRate: `${(hits + misses ? hits / (hits + misses) * 100 : 0).toFixed(2)}%` });
}));

app.get("/demo/metrics", ...demoRoute(async (req, res) => {
  const [stats, codes, rawLogs, rawLatencies, lastMinute] = await Promise.all([
    demoCounters(req), redis.hGetAll(demoKey(req, "codes")),
    redis.lRange(demoKey(req, "logs"), 0, 49),
    redis.lRange(demoKey(req, "latencies"), 0, 999),
    redis.zCount(demoKey(req, "timestamps"), Date.now() - 60_000, "+inf")
  ]);
  const total = asNumber(stats.totalRequests);
  const ordered = rawLatencies.map(Number).sort((a, b) => a - b);
  const pct = p => ordered.length ? ordered[Math.max(0, Math.ceil(ordered.length * p) - 1)] : 0;
  const statusCodes = Object.fromEntries(Object.entries(codes).map(([code, count]) => [code, Number(count)]));
  res.json({ totalRequests: total,
    averageLatency: total ? Number((asNumber(stats.totalLatency) / total).toFixed(2)) : 0,
    p95: pct(.95), p99: pct(.99), requestsPerSecond: Number((lastMinute / 60).toFixed(2)),
    statusCodes, recentLogs: rawLogs.map(raw => JSON.parse(raw)) });
}));

app.delete("/demo/cache/products", sameOriginOnly, ...demoRoute(async (req, res) => {
  await redis.del(demoKey(req, "products"));
  res.json({ success: true, message: "Your demo cache cleared; production cache unchanged" });
}));

app.post("/demo/server2/toggle", sameOriginOnly, ...demoRoute(async (req, res) => {
  const key = demoKey(req, "fault");
  const old = await getFaultState(req);
  await redis.multi().hSet(key, { down: old.down ? "0" : "1",
    failures: "0", openUntil: "0" }).expire(key, DEMO_KEY_TTL).exec();
  res.json({ injected: !old.down,
    message: !old.down ? "Server 2 excluded in your demo only" : "Demo Server 2 restored" });
}));

app.get("/demo/api/products", ...demoRoute(async (req, res) => {
  const started = performance.now();
  const bucket = await consumeDemoToken(req);
  if (!bucket.allowed) {
    res.setHeader("Retry-After", String(Math.ceil(bucket.retryMs / 1000)));
    await demoLog(req, { status: 429, started });
    return res.status(429).json({ error: "Demo rate limit reached (5 tokens, 1 token/second)" });
  }
  const statsKey = demoKey(req, "stats");
  const key = demoKey(req, "products");
  const cached = await redis.get(key);
  if (cached) {
    await redis.hIncrBy(statsKey, "hits", 1);
    res.setHeader("X-Cache", "HIT");
    await demoLog(req, { status: 200, started, cache: "HIT", upstream: "Demo Redis cache" });
    return res.json({ ...JSON.parse(cached), source: "cache", servedBy: "Demo Redis cache" });
  }
  await redis.hIncrBy(statsKey, "misses", 1);
  res.setHeader("X-Cache", "MISS");
  const servers = getServerStatus();
  let attempts = 0;
  let selected = null;
  const faultKey = demoKey(req, "fault");
  const cycle = await redis.incr(demoKey(req, "roundrobin"));
  await redis.expire(demoKey(req, "roundrobin"), DEMO_KEY_TTL);
  for (let offset = 0; offset < servers.length; offset++) {
    const index = (cycle - 1 + offset) % servers.length;
    const server = servers[index];
    if (!server.healthy || server.circuitBreaker.state === "OPEN") continue;
    const fault = await getFaultState(req);
    if (index === 1) {
      if (fault.openUntil > Date.now()) continue;
      if (fault.down) {
        const failures = await redis.hIncrBy(faultKey, "failures", 1);
        if (failures >= 3) await redis.hSet(faultKey, "openUntil", String(Date.now() + 10_000));
        await redis.expire(faultKey, DEMO_KEY_TTL);
        attempts++;
        continue;  // Virtual fault only; never touch the real server's health.
      }
    }
    attempts++;
    try {
      const upstream = await forward("/products", server.url);
      if (upstream.status >= 500) throw new Error("Upstream unavailable");
      const data = await upstream.json();
      selected = demoName(index);
      if (index === 1 && (fault.failures || fault.openUntil)) {
        await redis.hSet(faultKey, { failures: "0", openUntil: "0" });
      }
      if (upstream.status === 200) {
        await redis.set(key, JSON.stringify(data), { EX: DEMO_CACHE_TTL });
        await redis.hIncrBy(statsKey, "writes", 1);
      }
      await demoLog(req, { status: upstream.status, started, cache: "MISS", upstream: selected, attempts });
      return res.status(upstream.status).json({ ...data, source: "upstream", servedBy: selected });
    } catch (error) {
      console.warn("Demo read-only upstream attempt failed:", demoName(index), error.message);
      // Do not modify production circuit breaker or health check counters.
    }
  }
  await demoLog(req, { status: 503, started, cache: "MISS", attempts });
  return res.status(503).json({ error: "No available upstream for this demo request" });
}));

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
