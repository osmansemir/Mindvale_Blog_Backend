import { writeFile } from "node:fs/promises";
import { MongoMemoryServer } from "mongodb-memory-server-core";

// Run a temporary database until this process is stopped, and write its
// connection string to the given file once it is ready
const database = await MongoMemoryServer.create();
await writeFile(process.argv[2], database.getUri("curl-test"));

process.on("SIGTERM", async () => {
  await database.stop();
  process.exit(0);
});
setInterval(() => {}, 60_000); // Keep the process alive
