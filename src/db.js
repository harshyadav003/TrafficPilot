
import "dotenv/config";
import pg from "pg";

const { Pool } = pg;

const isCloud = Boolean(process.env.DATABASE_URL);

const databaseConfig = isCloud
    ? {
        connectionString: process.env.DATABASE_URL
    }
    : {
        host: process.env.DB_HOST || "127.0.0.1",
        port: Number(process.env.DB_PORT || 5432),
        database: process.env.DB_NAME || "nexusgate",
        user: process.env.DB_USER || "nexusgate",
        password: process.env.DB_PASSWORD
    };

const pool = new Pool({
    ...databaseConfig,

    max: isCloud ? 3 : 10,

    idleTimeoutMillis: 30000,

    connectionTimeoutMillis: isCloud ? 15000 : 3000,

    statement_timeout: isCloud ? 10000 : 2000
});

pool.on("error", (error) => {
    console.error("Database pool error:", error.message);
});

export async function checkDatabase() {
    const result = await pool.query("SELECT 1");

    return result.rowCount === 1;
}

export async function getProducts() {
    const result = await pool.query(`
        SELECT id, name, price, stock
        FROM products
        ORDER BY id
    `);

    return result.rows;
}

export default pool;
