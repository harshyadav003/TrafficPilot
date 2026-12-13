
import redis from "./redis.js";

const DEFAULT_TTL = 30;

const metrics = {
    hits: 0,
    misses: 0,
    errors: 0,
    writes: 0
};

export async function getCache(key) {
    if (!redis.isReady) {
        metrics.errors++;
        return null;
    }

    try {
        const data = await redis.get(key);

        if (data === null) {
            metrics.misses++;
            return null;
        }

        const parsed = JSON.parse(data);

        metrics.hits++;

        return parsed;

    } catch (error) {
        metrics.errors++;
        console.error("Cache read error:", error.message);
        return null;
    }
}

export async function setCache(key, data, ttl = DEFAULT_TTL) {
    if (!redis.isReady) {
        metrics.errors++;
        return false;
    }

    try {
        await redis.set(key, JSON.stringify(data), {
            EX: ttl
        });

        metrics.writes++;

        return true;

    } catch (error) {
        metrics.errors++;
        console.error("Cache write error:", error.message);
        return false;
    }
}

export async function deleteCache(key) {
    if (!redis.isReady) {
        return false;
    }

    try {
        await redis.del(key);
        return true;

    } catch (error) {
        metrics.errors++;
        return false;
    }
}

export function getCacheMetrics() {
    const total = metrics.hits + metrics.misses;

    return {
        ...metrics,

        connected: redis.isReady,

        hitRate: total === 0
            ? "0.00%"
            : ((metrics.hits / total) * 100).toFixed(2) + "%"
    };
}
