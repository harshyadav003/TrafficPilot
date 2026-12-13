
import "dotenv/config";

const requiredVariables = [
  "API_KEY",
  "ADMIN_API_KEY"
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

export const config = Object.freeze({
  nodeEnv: process.env.NODE_ENV || "development",

  port: Number(process.env.PORT || 4000),

  apiKey: process.env.API_KEY,

  adminApiKey: process.env.ADMIN_API_KEY,

  enableSimulation:
    process.env.NODE_ENV === "development" &&
    process.env.ENABLE_SIMULATION === "true"
});
