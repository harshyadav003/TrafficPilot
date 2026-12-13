
const buckets = new Map();

const CAPACITY = 5;
const REFILL_RATE = 1; // Token per second

export function rateLimiter(req, res, next) {
    const clientId = req.get("x-api-key");
    const now = performance.now();

    if (!buckets.has(clientId)) {
        buckets.set(clientId, {
            tokens: CAPACITY,
            lastRefill: now
        });
    }

    const bucket = buckets.get(clientId);

    const elapsed = (now - bucket.lastRefill) / 1000;

    bucket.tokens = Math.min(
        CAPACITY,
        bucket.tokens + elapsed * REFILL_RATE
    );

    bucket.lastRefill = now;

    if (bucket.tokens < 1) {
        res.set("Retry-After", "1");
        res.set("X-RateLimit-Remaining", "0");

        return res.status(429).json({
            error: "Too many requests",
            message: "Please try again later"
        });
    }

    bucket.tokens -= 1;

    res.set("X-RateLimit-Limit", String(CAPACITY));
    res.set(
        "X-RateLimit-Remaining",
        String(Math.floor(bucket.tokens))
    );

    next();
}
