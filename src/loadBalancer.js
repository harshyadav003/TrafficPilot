
import "dotenv/config";
import { CircuitBreaker } from "./circuitBreaker.js";

const HEALTH_INTERVAL = Number(
  process.env.HEALTH_CHECK_INTERVAL || 5000
);

const HEALTH_TIMEOUT = Number(
  process.env.HEALTH_CHECK_TIMEOUT || 1500
);

const upstreamUrls = (
  process.env.UPSTREAM_URLS ||
  "http://127.0.0.1:4001,http://127.0.0.1:4002,http://127.0.0.1:4003"
)
  .split(",")
  .map(url => url.trim())
  .filter(Boolean);

if (upstreamUrls.length === 0) {
  throw new Error("No upstream servers configured");
}

const uniqueUrls = [...new Set(
  upstreamUrls.map(value => {
    const url = new URL(value);

    if (!["http:", "https:"].includes(url.protocol)) {
      throw new Error("Invalid upstream protocol");
    }

    return url.origin;
  })
)];

const servers = uniqueUrls.map(url => ({
  url,
  healthy: true,
  failures: 0,
  circuitBreaker: new CircuitBreaker()
}));

let currentIndex = 0;

// Round Robin Load Balancing

export function getNextServer(excluded = new Set()) {
  for (let i = 0; i < servers.length; i++) {
    const server = servers[currentIndex];

    currentIndex =
      (currentIndex + 1) % servers.length;

    if (
      server.healthy &&
      !excluded.has(server.url) &&
      server.circuitBreaker.canRequest()
    ) {
      return server.url;
    }
  }

  return null;
}

// Record request failure

export function markFailure(url) {
  const server = servers.find(s => s.url === url);

  if (server) {
    server.circuitBreaker.recordFailure();
  }
}

// Record request success

export function markSuccess(url) {
  const server = servers.find(s => s.url === url);

  if (server) {
    server.circuitBreaker.recordSuccess();
  }
}

// Server monitoring

export function getServerStatus() {
  return servers.map(server => ({
    url: server.url,
    healthy: server.healthy,
    failures: server.failures,
    circuitBreaker:
      server.circuitBreaker.getStatus()
  }));
}

// Active health checks

async function checkHealth() {
  await Promise.all(
    servers.map(async server => {
      try {
        const response = await fetch(
          `${server.url}/health`,
          {
            signal: AbortSignal.timeout(HEALTH_TIMEOUT)
          }
        );

        server.healthy = response.ok;

        if (response.ok) {
          server.failures = 0;
        } else {
          server.failures++;
        }

      } catch (error) {
        server.healthy = false;
        server.failures++;
      }
    })
  );
}

// Background health monitoring

export function startHealthChecks() {
  console.log(
    `Configured upstream servers: ${servers.length}`
  );

  console.log(
    `Health interval: ${HEALTH_INTERVAL}ms`
  );

  async function run() {
    try {
      await checkHealth();
    } finally {
      setTimeout(run, HEALTH_INTERVAL);
    }
  }

  void run();
}
