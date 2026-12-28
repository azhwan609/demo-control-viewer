import mysql from "mysql2/promise";
import pg from "pg";
import { DEFAULT_CONTENT } from "./content.js";

const { Pool } = pg;

function readMysqlUrl(databaseUrl) {
  const url = new URL(databaseUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.replace(/^\//u, "")),
    waitForConnections: true,
    connectionLimit: 5,
    maxIdle: 2,
    idleTimeout: 240_000,
    enableKeepAlive: true,
    ssl: { minVersion: "TLSv1.2", rejectUnauthorized: true }
  };
}

export async function createRepository(databaseUrl = process.env.DATABASE_URL) {
  if (!databaseUrl) throw new Error("DATABASE_URL is not configured.");

  if (/^mysql(?:2)?:/iu.test(databaseUrl)) {
    const pool = mysql.createPool(readMysqlUrl(databaseUrl));
    await pool.execute(`CREATE TABLE IF NOT EXISTS demo_content (
      id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
      payload JSON NOT NULL,
      updated_at DATETIME(3) NOT NULL
    )`);

    return {
      async read() {
        const [rows] = await pool.execute("SELECT payload, updated_at FROM demo_content WHERE id = 1");
        if (!rows.length) return { ...DEFAULT_CONTENT };
        const payload = typeof rows[0].payload === "string" ? JSON.parse(rows[0].payload) : rows[0].payload;
        return { ...DEFAULT_CONTENT, ...payload, updatedAt: new Date(rows[0].updated_at).toISOString() };
      },
      async write(content) {
        await pool.execute(
          "INSERT INTO demo_content (id, payload, updated_at) VALUES (1, CAST(? AS JSON), ?) ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = VALUES(updated_at)",
          [JSON.stringify(content), new Date(content.updatedAt)]
        );
        return content;
      },
      async health() {
        await pool.query("SELECT 1");
        return true;
      },
      async close() { await pool.end(); }
    };
  }

  if (/^postgres(?:ql)?:/iu.test(databaseUrl)) {
    const parsed = new URL(databaseUrl);
    const sslMode = parsed.searchParams.get("sslmode");
    const pool = new Pool({
      connectionString: databaseUrl,
      max: 5,
      idleTimeoutMillis: 240_000,
      connectionTimeoutMillis: 8_000,
      ...(sslMode === "require" ? { ssl: { rejectUnauthorized: false } } : {})
    });
    await pool.query(`CREATE TABLE IF NOT EXISTS demo_content (
      id SMALLINT PRIMARY KEY CHECK (id = 1),
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    )`);

    return {
      async read() {
        const { rows } = await pool.query("SELECT payload, updated_at FROM demo_content WHERE id = 1");
        if (!rows.length) return { ...DEFAULT_CONTENT };
        return { ...DEFAULT_CONTENT, ...rows[0].payload, updatedAt: new Date(rows[0].updated_at).toISOString() };
      },
      async write(content) {
        await pool.query(
          "INSERT INTO demo_content (id, payload, updated_at) VALUES (1, $1::jsonb, $2) ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at",
          [JSON.stringify(content), content.updatedAt]
        );
        return content;
      },
      async health() {
        await pool.query("SELECT 1");
        return true;
      },
      async close() { await pool.end(); }
    };
  }

  throw new Error("DATABASE_URL must use the mysql:// or postgres:// scheme.");
}
