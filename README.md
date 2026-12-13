# TrafficPilot

**An intelligent API gateway and infrastructure monitoring console.**

*Take control of your traffic.*

![Node.js](https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white) ![React](https://img.shields.io/badge/React-Frontend-61DAFB?logo=react&logoColor=black) ![Redis](https://img.shields.io/badge/Redis-Cache%20%26%20Sessions-DC382D?logo=redis&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Database-4169E1?logo=postgresql&logoColor=white) ![Docker](https://img.shields.io/badge/Docker-Containerized-2496ED?logo=docker&logoColor=white)

[Live application](https://trafficpilot-iqff.onrender.com) · [Source repository](https://github.com/harshyadav003/TrafficPilot)

TrafficPilot is a full-stack infrastructure engineering project that implements an application-level API gateway, resilient upstream routing, caching, traffic protection, and an authenticated monitoring dashboard. It demonstrates how individual backend reliability mechanisms can work together in a deployable system rather than merely implementing a CRUD application.

> The public homepage is accessible without authentication. The monitoring console is restricted to authorized administrators. The hosted demo uses free-tier infrastructure and may experience cold starts.

## Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Request lifecycle](#request-lifecycle)
- [Core engineering mechanisms](#core-engineering-mechanisms)
- [Technology stack](#technology-stack)
- [Repository structure](#repository-structure)
- [API reference](#api-reference)
- [Monitoring dashboard](#monitoring-dashboard)
- [Security model](#security-model)
- [Performance and validation](#performance-and-validation)
- [Local setup](#local-setup)
- [Cloud deployment](#cloud-deployment)
- [Trade-offs and limitations](#trade-offs-and-limitations)
- [Troubleshooting](#troubleshooting)
- [Roadmap](#roadmap)

## Overview

A client that communicates directly with backend services must handle service discovery, failures, traffic bursts and repeated requests. TrafficPilot centralizes these concerns behind a gateway. Three interchangeable product-service processes access a shared PostgreSQL database, while Redis provides short-lived response caching and administrator session storage.

| Capability | Implementation |
|---|---|
| Traffic entry point | Express API gateway and Nginx reverse proxy |
| Access control | API keys, separate administrator key and session authentication |
| Traffic shaping | In-memory token bucket |
| Request distribution | Health-aware round robin |
| Resilience | Bounded retries, health checks and per-upstream circuit breakers |
| Data access | PostgreSQL connection pools |
| Response acceleration | Redis cache-aside with TTL |
| Observability | Request logs, latency percentiles, status distribution and React dashboard |
| Packaging | Docker Compose locally; single multi-process Docker container in the cloud |

## Architecture

```mermaid
flowchart TD
    B[Browser] --> N[Nginx]
    N --> F[React static frontend]
    N -->|Authentication and monitoring| G[Express API Gateway]
    G --> A[Authentication and rate limiting]
    A --> C{Cache hit?}
    C <-->|Cache and sessions| R[(Redis)]
    C -->|Miss| L[Health-aware load balancer]
    L --> S1[Server 1]
    L --> S2[Server 2]
    L --> S3[Server 3]
    S1 --> P[(PostgreSQL)]
    S2 --> P
    S3 --> P
    G --> M[Metrics and request logs]
    M --> N
```

### Deployment topology

| Component | Local Docker Compose | Hosted demo |
|---|---|---|
| Frontend and reverse proxy | Dashboard container | Nginx in Render container |
| Gateway | Separate container | Node.js process in Render |
| Upstreams | Three separate containers | Three Node.js processes in Render |
| Redis | Redis 7 container | Upstash Redis over TLS |
| PostgreSQL | PostgreSQL 17 container | Neon PostgreSQL |
| Process management | Docker Compose | Supervisor |

The cloud deployment deliberately consolidates application processes into one container to fit the free-tier budget. This is process-level redundancy, not independent-host high availability. A container or host failure affects every application process.

## Request lifecycle

```mermaid
sequenceDiagram
    participant U as Authenticated browser
    participant N as Nginx
    participant G as Gateway
    participant R as Redis
    participant S as Selected upstream
    participant D as PostgreSQL
    U->>N: GET /monitor/api/products
    N->>G: Verify administrator session
    G->>R: Read session
    G-->>N: Authorized
    N->>G: GET /api/products + API key
    G->>G: Authenticate and consume token
    G->>R: Read products cache
    alt Cache hit
        R-->>G: Cached response
    else Cache miss
        G->>S: GET /products
        S->>D: SELECT products
        D-->>S: Product rows
        S-->>G: JSON response
        G->>R: Cache response with TTL
    end
    G-->>N: Response and X-Cache header
    N-->>U: JSON response
```

Authentication and rate limiting run before cache lookup. Consequently, a cached response does not bypass access control or the traffic policy. The gateway records completed API requests, including rejected requests, and attaches a request identifier for correlation.

## Core engineering mechanisms

### 1. API gateway and reverse proxy

Nginx serves the compiled React application and forwards explicitly permitted authentication and monitoring routes. The Express gateway owns application-level traffic policy and forwards product requests to configured upstream origins. Clients cannot supply arbitrary upstream destinations. Forwarding uses a bounded timeout and does not automatically follow redirects.

### 2. Token bucket rate limiting

The limiter maintains a bucket per API key in process memory. Capacity is five tokens and the refill rate is one token per second. Tokens are replenished lazily when a request arrives using elapsed monotonic time.

```text
available = min(capacity, previous_tokens + elapsed_seconds × refill_rate)
if available < 1: return HTTP 429
otherwise: consume one token and continue
```

This permits short bursts while controlling sustained traffic. Rate-limit headers expose capacity and remaining tokens; rejected requests include Retry-After. Bucket lookup and update are O(1) on average. The policy is local to a gateway process, not a distributed global quota.

### 3. Health-aware round robin

A rotating index distributes cache misses among eligible upstreams. The selector excludes unhealthy servers, already-attempted destinations and circuit breakers that cannot accept requests. Selection may scan up to N upstreams, giving O(N) worst-case selection time and O(N) server state.

Unlike ordinary round robin, this approach avoids repeatedly selecting known unhealthy destinations. It does not measure queue length or dynamically weight servers by capacity.

### 4. Health checks and automatic failover

Periodic health probes inspect each upstream's readiness endpoint, which checks database connectivity. A failed forwarding attempt can trigger another eligible upstream for the read-only products request. An attempted-server set prevents revisiting the same server within one request. When no eligible server remains, the gateway returns HTTP 503.

Local defaults are a five-second probe interval and 1.5-second probe timeout. The hosted configuration uses a longer interval and timeout to accommodate managed infrastructure and free-tier resource constraints. This increases detection and recovery delay. Retrying non-idempotent operations would require a different policy.

### 5. Circuit breaker

Each upstream has an independent circuit breaker with a failure threshold of three and a ten-second cooldown.

```mermaid
stateDiagram-v2
    [*] --> CLOSED
    CLOSED --> OPEN: Failure threshold reached
    OPEN --> HALF_OPEN: Cooldown elapsed and request arrives
    HALF_OPEN --> CLOSED: Trial succeeds
    HALF_OPEN --> OPEN: Trial fails
```

- **CLOSED:** Normal traffic is permitted; successful calls reset the failure counter.
- **OPEN:** Calls are rejected by the breaker during cooldown.
- **HALF_OPEN:** One trial request is permitted to evaluate recovery.

Health checks detect readiness; circuit breakers react to actual forwarding failures. These are complementary mechanisms. Breaker state is process-local and concurrent in-flight outcomes are a known area for improvement.

### 6. Redis cache-aside

The product response uses the key `nexusgate:products` with a 30-second TTL. On a cache hit, the gateway returns the stored response. On a miss, it obtains data from an upstream and caches successful results. An administrator can invalidate the cache explicitly.

Redis unavailability is handled by falling back to upstream data access for product requests. Administrator sessions, however, depend on Redis and authentication fails closed when the session store is unavailable. Cache hit rate is calculated from recorded hits and misses; cache errors are tracked separately.

The cached response includes the original serving backend, which is not a new routing decision on a cache hit. There is no request coalescing or cache-stampede protection yet.

### 7. PostgreSQL persistence

All upstreams share the same products table. A connection pool reuses database connections instead of creating a new connection for every request. The local pool maximum is ten connections per upstream; cloud mode reduces it to three. Connection and statement timeouts bound database work.

```sql
CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
    stock INTEGER NOT NULL CHECK (stock >= 0),
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
```

The demo seeds eight products. The query returns `id`, `name`, `price` and `stock`, ordered by ID. PostgreSQL numeric values may be serialized as strings by the Node.js driver to preserve precision.

### 8. Observability

The gateway maintains lifetime request counts and average latency, HTTP status counts, a rolling history of up to 1,000 requests, and up to 50 recent logs. P95 and P99 use the nearest-rank method over the rolling latency history. The requests-per-second metric estimates traffic using the number of retained requests in the last minute divided by 60.

Percentile calculation sorts the retained latency values, requiring O(H log H) time for H samples. Metrics are held in memory and reset when the gateway restarts. At high traffic, the bounded history can undercount the last-minute request rate.

## Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React, Vite, Tailwind CSS, Recharts, Lucide React |
| Backend | Node.js, Express, native Fetch API |
| Persistence | PostgreSQL, node-postgres (`pg`) |
| Cache and sessions | Redis, node-redis, express-session, connect-redis |
| Security | Helmet, bcryptjs, Node.js crypto, HTTP-only cookies |
| Infrastructure | Docker, Docker Compose, Nginx, Supervisor |
| Cloud | Render, Neon, Upstash |
| Validation | curl, PowerShell, Autocannon, browser testing |

## Repository structure

```text
TrafficPilot/
├── src/
│   ├── index.js                 # Gateway routes, sessions and orchestration
│   ├── upstream.js              # Product service and readiness endpoints
│   ├── gateway.js               # Bounded HTTP forwarding
│   ├── config.js                # Environment configuration
│   ├── loadBalancer.js          # Upstream selection and health probes
│   ├── circuitBreaker.js        # Circuit breaker state machine
│   ├── redis.js                 # Redis connection lifecycle
│   ├── cache.js                 # Cache operations and counters
│   ├── db.js                    # PostgreSQL connection pool
│   ├── metrics.js               # Traffic statistics and recent logs
│   └── middleware/
│       ├── auth.js              # API and administrator key validation
│       └── rateLimiter.js       # Token bucket
├── dashboard/
│   ├── public/logo.png
│   ├── src/
│   │   ├── App.jsx              # Homepage, login and monitoring console
│   │   ├── api.js               # Same-origin HTTP client
│   │   ├── App.css
│   │   └── index.css
│   ├── vite.config.js
│   ├── Dockerfile
│   └── nginx.conf.template
├── docker/
│   ├── init.sql                 # Local database initialization
│   ├── render-start.sh          # Cloud startup and Nginx configuration
│   └── render-supervisord.conf  # Cloud process supervision
├── Dockerfile                   # Backend image
├── Dockerfile.render            # Complete cloud image
├── compose.yaml
├── .env.example
├── .dockerignore
├── .gitignore
└── README.md
```

## API reference

### Gateway endpoints

These routes are available on the gateway's internal port. The public cloud service exposes only selected routes through Nginx.

| Method | Route | Authorization | Purpose |
|---|---|---|---|
| GET | `/health` | None | Gateway liveness |
| GET | `/api/products` | `x-api-key` | Product response through cache and load balancer |
| GET | `/servers` | `x-admin-key` | Upstream and breaker status |
| GET | `/metrics` | `x-admin-key` | Traffic metrics and recent logs |
| GET | `/cache/stats` | `x-admin-key` | Cache counters |
| DELETE | `/cache/products` | `x-admin-key` | Invalidate product cache |
| POST | `/auth/login` | Credentials | Create administrator session |
| GET | `/auth/session` | Session cookie | Check session |
| GET | `/auth/verify` | Session cookie | Internal Nginx authorization check |
| POST | `/auth/logout` | Session cookie | Destroy session |

### Public reverse proxy

The browser uses `/auth/login`, `/auth/session`, `/auth/logout` and the session-protected `/monitor/health`, `/monitor/servers`, `/monitor/metrics`, `/monitor/cache/stats`, `/monitor/cache/products` and `/monitor/api/products` routes. Nginx injects the required gateway keys server-side. Keys must never be embedded in frontend JavaScript.

### Local API examples (PowerShell)

```powershell
curl.exe -i http://localhost:4000/health
curl.exe -i -H "x-api-key: $env:API_KEY" http://localhost:4000/api/products
curl.exe -i -H "x-admin-key: $env:ADMIN_API_KEY" http://localhost:4000/servers
```

Set the shell variables to your own local configuration before running authenticated examples. Do not publish their values.

| Status | Meaning |
|---|---|
| 200 | Successful response |
| 204 | Successful internal session verification |
| 401 | Missing or invalid credentials/session |
| 403 | Disallowed proxy route, method or origin |
| 404 | Unknown gateway route |
| 429 | Rate limit exceeded |
| 503 | No eligible upstream or required dependency unavailable |

Product responses expose `X-Cache: HIT` or `MISS`. A Redis outage can also appear as a MISS in the current implementation. `X-Request-Id` identifies gateway requests.

## Monitoring dashboard

The authenticated React console provides infrastructure status, circuit breaker state, cache hit rate, request counts, average latency, P95/P99, status-code distribution, recent latency history, and a recent-request table. It includes controls to send a product request and clear the products cache. The dashboard refreshes approximately every five seconds while open and displays a historical local cache benchmark separately from live metrics.

## Security model

- Separate application and administrator API keys, compared using timing-safe comparison for equal-length values.
- bcrypt password verification; the cloud administrator password is stored as a hash, not plaintext.
- Redis-backed sessions with session regeneration after login and destruction on logout.
- HTTP-only, SameSite=Strict cookies; Secure enabled for hosted HTTPS.
- Redis-backed login attempt limit: five attempts per 15-minute global window.
- Same-origin checks on login/logout, Nginx route allowlisting, and server-side key injection.
- Helmet response headers, bounded authentication request bodies, and production simulation endpoints disabled.
- Secrets supplied through environment variables or a local password file excluded from version control and image build context.

These controls are a practical baseline, not a security audit. The global login limiter can temporarily block legitimate administrators. A public demo should not expose administrator credentials or grant unrestricted cache invalidation privileges.

## Performance and validation

### Local cache benchmark

Twenty sequential pairs of requests were measured against the local PostgreSQL-backed gateway. The cache was cleared before each pair; both HTTP status and cache headers were checked.

| Metric | Result |
|---|---:|
| Valid MISS/HIT pairs | 20 / 20 |
| Mean cache MISS latency | 23.40 ms |
| Mean cache HIT latency | 10.40 ms |
| Mean latency reduction | 55.55% |
| Pairs with faster HIT | 19 / 20 |

Reduction = `(mean_miss - mean_hit) / mean_miss × 100`.

### Local liveness throughput

Autocannon, 10 concurrent connections, approximately 10 seconds, gateway `/health` endpoint:

| Metric | Result |
|---|---:|
| Average requests/sec | 1,874 |
| Mean latency | 4.83 ms |
| P99 latency | 19 ms |
| Total requests | Approximately 19,000 |

This is a lightweight liveness endpoint benchmark, not database-backed API throughput or hosted production capacity.

### Rate limiting and resilience

| Scenario | Observed result |
|---|---|
| Burst of 100 authenticated product requests | 5 successful, 95 rate-limited; metrics matched |
| One upstream stopped | Requests routed to the remaining two healthy upstreams |
| Upstream restored | Rejoined round-robin rotation |
| Repeated simulated upstream failures | Breaker opened and later recovered |
| Redis stopped locally | Product requests continued through upstreams |
| Shared database stopped, cache cleared | HTTP 503; upstream readiness failed |
| Database restored | Upstreams recovered without Node.js restart |
| Cloud-style local container, 512 MiB cap | Approximately 113 MiB observed idle memory |

The hosted demo was functionally checked, including administrator login, caching and database access. Neon contained eight products and Upstash reported read/write activity. No production-scale load test, independent security audit, or formal availability guarantee is claimed.

## Local setup

### Prerequisites

Node.js 24, npm, Git, Docker Engine with Docker Compose, and an `htpasswd` utility for local administrator credentials. Windows users can use PowerShell for Node/Git and WSL Ubuntu for Docker commands.

```bash
git clone https://github.com/harshyadav003/TrafficPilot.git
cd TrafficPilot
cp .env.example .env
```

Repository access is required if it is private. Populate `.env` with your own local values. Generate a 64-character hexadecimal session secret locally:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep the generated value private. Use distinct application and administrator keys. For local file-based login, create a bcrypt password file interactively:

```bash
htpasswd -cB dashboard/.htpasswd admin
```

### Environment variables

| Variable | Local example / purpose |
|---|---|
| `NODE_ENV` | `development` |
| `HOST` | `127.0.0.1` for direct local execution |
| `PORT` | `4000` for gateway |
| `API_KEY` | Your application key |
| `ADMIN_API_KEY` | Your distinct administrator key |
| `SESSION_SECRET` | 64 hexadecimal characters |
| `SESSION_MAX_AGE` | `28800000` (8 hours) |
| `SESSION_SECURE` | `false` locally; `true` on HTTPS hosting |
| `AUTH_FILE` | `dashboard/.htpasswd` |
| `ADMIN_PASSWORD_HASH` | Blank for local password-file mode; bcrypt hash for cloud |
| `REDIS_URL` | `redis://127.0.0.1:6379` |
| `DB_HOST` | `127.0.0.1` |
| `DB_PORT` | `5432` |
| `DB_NAME` | `nexusgate` |
| `DB_USER` | `nexusgate` |
| `DB_PASSWORD` | Your local database password |
| `DATABASE_URL` | Blank locally; managed PostgreSQL URL in cloud |
| `UPSTREAM_URLS` | `http://127.0.0.1:4001,http://127.0.0.1:4002,http://127.0.0.1:4003` |
| `HEALTH_CHECK_INTERVAL` | `5000` milliseconds |
| `HEALTH_CHECK_TIMEOUT` | `1500` milliseconds |
| `FORWARD_TIMEOUT` | `5000` milliseconds |
| `ENABLE_SIMULATION` | `false` by default |

### Recommended: Docker Compose

From the project root in a Docker-enabled terminal (WSL Ubuntu if using the original Windows setup):

```bash
docker compose up -d --build
docker compose ps
docker compose logs --tail=50 gateway
```

Use `sudo docker` if your local Docker installation requires it. Open `http://localhost:8080` and sign in with username `admin` and the password you created. The gateway is available locally on port 4000. Compose overrides internal hosts and ports for container networking and initializes PostgreSQL on a new data volume.

Stop the stack without deleting database data:

```bash
docker compose down
```

### Direct development mode

Install dependencies in the root and dashboard directories. Start Redis and PostgreSQL separately, initialize the database with `docker/init.sql`, and ensure the environment points to those services. Do not run direct Node services on ports already occupied by Compose.

```powershell
# PowerShell terminal 7 — project root
npm ci
Set-Location dashboard
npm ci
Set-Location ..
```

Run each following block in a separate PowerShell terminal from the project root:

```powershell
# Terminal 1
$env:PORT='4001'; $env:SERVER_ID='Server-1'; npm run upstream
```
```powershell
# Terminal 2
$env:PORT='4002'; $env:SERVER_ID='Server-2'; npm run upstream
```
```powershell
# Terminal 3
$env:PORT='4003'; $env:SERVER_ID='Server-3'; npm run upstream
```
```powershell
# Terminal 4
$env:PORT='4000'; npm run dev
```
```powershell
# Terminal 5
Set-Location dashboard
npm run dev
```

The Vite development proxy is intended for local development only. Use the Docker/Nginx setup to validate production-style session authorization. Depending on the current Vite proxy configuration, full login functionality may require the Compose setup.

## Cloud deployment

The hosted demo uses Render for application compute, Neon for persistent PostgreSQL, and Upstash for Redis caching and sessions. No separate Vercel deployment is required because Nginx serves the frontend and proxies backend requests on the same origin.

1. Create a Neon database and initialize the products schema and seed data using `docker/init.sql` or the equivalent SQL in the Neon editor.
2. Create an Upstash Redis database and obtain its TLS TCP connection URL (`rediss://`).
3. Configure a Render Docker web service connected to the repository's `main` branch.
4. Set build context to `.`, Dockerfile path to `./Dockerfile.render`, health check path to `/health`, and leave Docker Command blank.
5. Supply the cloud environment variables below through the hosting dashboard. Use your own generated secrets and bcrypt administrator hash.
6. Deploy and verify login, all upstreams, cache MISS/HIT, product count, refresh persistence and logout.

| Cloud setting | Value / purpose |
|---|---|
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` (startup configuration; Node processes bind internally) |
| `SESSION_SECURE` | `true` |
| `ENABLE_SIMULATION` | `false` |
| `DATABASE_URL` | Neon PostgreSQL connection URL with TLS |
| `REDIS_URL` | Upstash TLS TCP URL |
| `API_KEY`, `ADMIN_API_KEY` | Distinct private keys |
| `SESSION_SECRET` | Private 64-character hexadecimal secret |
| `ADMIN_PASSWORD_HASH` | bcrypt hash of administrator password |
| `HEALTH_CHECK_INTERVAL` | `300000` |
| `HEALTH_CHECK_TIMEOUT` | `30000` |
| `FORWARD_TIMEOUT` | `30000` |

The multi-stage Docker build compiles the frontend and installs backend runtime dependencies. The startup script generates Nginx configuration from selected environment variables and starts Supervisor. Supervisor manages the gateway, three upstream processes and Nginx. Render supplies the public listening port; the gateway and upstream ports remain internal.

The hosted `/health` endpoint is Nginx liveness, not a complete dependency readiness check. Monitor upstream and Redis status separately. Free-tier quotas and availability policies can change; the dashboard's polling and session operations consume Redis commands. Avoid leaving the monitoring console open continuously when not needed.

## Trade-offs and limitations

| Current decision | Benefit | Limitation / alternative |
|---|---|---|
| Single gateway | Simple centralized policy | Single point of failure; replicated gateways with shared policy state |
| In-memory rate limiter | Fast and easy to understand | Resets on restart; atomic Redis-based limiter for multiple replicas |
| Round robin | Predictable, inexpensive selection | No load awareness; least-connections or weighted routing |
| Circuit breaker per process | Isolates failing upstreams | Concurrent outcome races and no shared state |
| Shared PostgreSQL | Consistent product data | Shared dependency failure affects all upstreams |
| TTL cache | Simple invalidation and lower latency | Temporary staleness and cache stampedes |
| In-memory metrics | No additional monitoring service | No durable history; Prometheus/OpenTelemetry alternatives |
| Polling dashboard | Simple client architecture | Repeated requests; adaptive polling or server-sent events |
| Single cloud container | Low-cost deployment | No independent-host redundancy |
| Global login limiter | Simple protection | Shared lockout; more granular policy needed |

Additional improvements include explicit cache-operation deadlines, stronger readiness reporting, absolute session expiry policy, automated concurrency tests, validation of timeout configuration, frontend bundle splitting, and explicit database TLS verification configuration. These are future work rather than implemented features.

## Troubleshooting

| Symptom | Check |
|---|---|
| HTTP 401 | Correct API key or administrator session; do not share secrets |
| HTTP 429 | Wait for token refill or login limiter window |
| HTTP 503 | Upstream readiness, PostgreSQL connectivity, Redis session availability |
| Cache always MISS | Redis connection, TTL expiry and cache errors |
| All upstreams unhealthy | Shared database connectivity and probe timeout |
| Local port conflict | Stop the conflicting local process or Compose stack |
| Hosted login fails | Password hash, session secret, Redis connectivity, HTTPS cookie configuration |
| Slow first hosted request | Free-tier cold start or managed database wake-up |
| Frontend changes not visible | Verify latest deployment commit and refresh browser cache |

Use `docker compose logs --tail=100 gateway` locally and the Render service logs for hosted diagnostics. Never paste credentials, connection URLs containing passwords, session cookies or private keys into issue reports.

## Roadmap

- Automated unit and integration tests for rate limiting, breaker transitions and failover.
- Distributed traffic policy and replicated gateway deployment.
- Request coalescing, cache deadlines and improved cache error reporting.
- Durable metrics, structured tracing and improved readiness probes.
- Adaptive dashboard polling and frontend bundle optimization.
- Granular administrator roles and a read-only public demonstration mode.
- Repeatable benchmark scripts and CI-based regression checks.

## Author

**Harsh Yadav** — Developer of TrafficPilot.

[GitHub](https://github.com/harshyadav003) · [Live application](https://trafficpilot-iqff.onrender.com)

## License

No open-source license is asserted by this README. Consult the repository's license file, if present, for applicable permissions. Public visibility alone does not grant permission to redistribute or modify the source.

© 2026 TrafficPilot. Developed by Harsh Yadav.
