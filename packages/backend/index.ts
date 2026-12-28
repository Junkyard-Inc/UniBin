// ########################################################
//
// ########################################################
import figlet from "figlet";
import { connection } from "./db";
import { serveConfig } from "./routes";

const server = Bun.serve({
  hostname: process.env.BACKEND_HOST ?? "127.0.0.1",
  port: Number(process.env.BACKEND_PORT ?? 3001),
  ...serveConfig,
});

console.log(`Listening on ${server.url}`);

const shutdown = async () => {
  await server.stop();
  await connection.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
