
import "dotenv/config";
import express from "express";
import helmet from "helmet";

import {
  checkDatabase,
  getProducts
} from "./db.js";

const app = express();

app.disable("x-powered-by");
app.use(helmet());

const PORT = Number(process.env.PORT || 4001);

const SERVER_ID =
  process.env.SERVER_ID || "Server-1";

const ENABLE_SIMULATION =
  process.env.NODE_ENV === "development" &&
  process.env.ENABLE_SIMULATION === "true";

let failureMode = false;

// Health check

app.get("/health", async (req, res) => {
  try {
    await checkDatabase();

    return res.json({
      status: "healthy",
      server: SERVER_ID,
      port: PORT,
      database: "connected"
    });

  } catch (error) {
    return res.status(503).json({
      status: "unhealthy",
      server: SERVER_ID,
      port: PORT,
      database: "unavailable"
    });
  }
});

// Products endpoint

app.get("/products", async (req, res) => {
  if (failureMode) {
    return res.status(500).json({
      error: "Simulated backend failure",
      server: SERVER_ID
    });
  }

  try {
    const products = await getProducts();

    return res.json({
      servedBy: SERVER_ID,
      port: PORT,
      products
    });

  } catch (error) {
    console.error(
      "Database query failed:",
      error.message
    );

    return res.status(503).json({
      error: "Database unavailable",
      server: SERVER_ID
    });
  }
});

// Development-only simulation endpoints

if (ENABLE_SIMULATION) {
  app.post("/simulate/fail", (req, res) => {
    failureMode = true;

    res.json({
      server: SERVER_ID,
      failureMode
    });
  });

  app.post("/simulate/recover", (req, res) => {
    failureMode = false;

    res.json({
      server: SERVER_ID,
      failureMode
    });
  });
}

// Unknown routes

app.use((req, res) => {
  res.status(404).json({
    error: "Not Found"
  });
});

// Start upstream server

app.listen(PORT, process.env.HOST || "127.0.0.1", () => {
  console.log(
    `${SERVER_ID} listening on port ${PORT}`
  );

  console.log(
    `Simulation endpoints: ${
      ENABLE_SIMULATION ? "ENABLED" : "DISABLED"
    }`
  );
});
