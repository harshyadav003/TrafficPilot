import "dotenv/config";

const requiredVariables = [
  "API_KEY",
  "ADMIN_API_KEY",
  "SESSION_SECRET"
];

for (const variable of requiredVariables) {
  if (!process.env[variable]?.trim()) {
    throw new Error(
      `Missing environment variable: ${variable}`
    );
  }
}

if (process.env.API_KEY === process.env.ADMIN_API_KEY) {
  throw new Error(
    "API_KEY and ADMIN_API_KEY must be different"
  );
}

if (!/^[a-f0-9]{64}$/i.test(process.env.SESSION_SECRET)) {
  throw new Error("Invalid SESSION_SECRET");
}

const sessionMaxAge = Number(
  process.env.SESSION_MAX_AGE || 28800000
);

if (!Number.isSafeInteger(sessionMaxAge) || sessionMaxAge <= 0) {
  throw new Error("Invalid SESSION_MAX_AGE");
}

export const config = Object.freeze({
  nodeEnv: process.env.NODE_ENV || "development",

  port: Number(process.env.PORT || 4000),

  apiKey: process.env.API_KEY,

  adminApiKey: process.env.ADMIN_API_KEY,

  sessionSecret: process.env.SESSION_SECRET,

  sessionMaxAge,

  sessionSecure: process.env.SESSION_SECURE === "true",

  authFile:
    process.env.AUTH_FILE || "dashboard/.htpasswd",

  enableSimulation:
    process.env.NODE_ENV === "development" &&
    process.env.ENABLE_SIMULATION === "true"
});