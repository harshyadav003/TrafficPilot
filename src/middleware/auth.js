import { timingSafeEqual } from "node:crypto";
import { config } from "../config.js";

function safeCompare(received, expected) {
  if (
    typeof received !== "string" ||
    typeof expected !== "string"
  ) {
    return false;
  }

  const a = Buffer.from(received);
  const b = Buffer.from(expected);

  if (a.length !== b.length) {
    return false;
  }

  return timingSafeEqual(a, b);
}

export function authenticate(req, res, next) {
  const apiKey = req.get("x-api-key");

  if (!safeCompare(apiKey, config.apiKey)) {
    return res.status(401).json({
      error: "Unauthorized",
      message: "Invalid or missing API key"
    });
  }

  next();
}

export function authenticateAdmin(req, res, next) {
  const adminKey = req.get("x-admin-key");

  if (!safeCompare(adminKey, config.adminApiKey)) {
    return res.status(401).json({
      error: "Unauthorized",
      message: "Invalid or missing admin key"
    });
  }

  next();
}