import "dotenv/config";
import { prisma } from "../lib/db";
import { runWorker } from "../lib/ingestion/worker";

const controller = new AbortController();
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.info(`Crawl worker received ${signal}; stopping after the active job`);
  controller.abort();
}
process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
process.once("SIGINT", () => { void shutdown("SIGINT"); });

runWorker(controller.signal).catch((error) => {
  console.error("Crawl worker stopped unexpectedly", error instanceof Error ? error.name : "UnknownError");
  process.exitCode = 1;
}).finally(async () => {
  await prisma.$disconnect();
});
