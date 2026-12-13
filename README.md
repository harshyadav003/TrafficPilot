# NexusGate — Phase 1
Local API gateway prototype. Node.js 20+ required.

Run `npm install`, then `npm run upstream` in terminal 1 and `npm run dev` in terminal 2. Open http://localhost:4000/health and http://localhost:4000/api/products. Stop the upstream to observe HTTP 502. Run `npm test` for unit tests.

The gateway forwards a fixed GET route, attaches request IDs, logs latency and status, and handles upstream errors and timeouts. No database, authentication, distributed rate limiting, or production deployment yet. The demo binds to loopback only. Do not expose publicly as-is.
