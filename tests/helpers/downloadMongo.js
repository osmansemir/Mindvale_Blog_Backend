import { MongoBinary } from "mongodb-memory-server-core";

// Test files run in parallel, and their downloads can clash on a machine that
// has no cached MongoDB binary yet. Downloading it once beforehand avoids that.
await MongoBinary.getPath();
