
import { createClient } from "redis";

const redis = createClient({
    url: process.env.REDIS_URL || "redis://127.0.0.1:6379",

    disableOfflineQueue: true,

    socket: {
        connectTimeout: 2000,

        reconnectStrategy: (retries) => {
            return Math.min(retries * 200, 3000);
        }
    }
});

redis.on("error", (error) => {
    console.error("Redis error:", error.message);
});

redis.on("ready", () => {
    console.log("Redis connected successfully");
});

redis.on("reconnecting", () => {
    console.log("Redis reconnecting...");
});

export function connectRedis() {
    if (!redis.isOpen) {
        redis.connect().catch((error) => {
            console.error("Redis connection failed:", error.message);
        });
    }
}

export default redis;
