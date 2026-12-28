import { createServer } from "node:http";
import { createRepository } from "./server/db.js";
import { createApp } from "./server/app.js";

const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("PORT must be an integer between 1024 and 65535.");

const repository = await createRepository(process.env.DATABASE_URL);
const auth = {
  passwordHash: process.env.ADMIN_PASSWORD_HASH || "",
  passwordSalt: process.env.ADMIN_PASSWORD_SALT || "",
  sessionSecret: process.env.SESSION_SECRET || ""
};

const server = createServer(createApp({ repository, auth }));
server.listen(port, "0.0.0.0", () => console.log(`demo viewer listening on ${port}`));

async function shutdown(signal) {
  console.log(`received ${signal}; shutting down`);
  server.close(async () => {
    try { await repository.close(); } finally { process.exit(0); }
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
