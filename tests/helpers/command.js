import { spawn } from "node:child_process";
import { getDatabaseUri } from "./api.js";

/**
 * Run a package.json script the way an operator does
 * @returns {Promise<{exitCode: number, output: string}>}
 */
export const runScript = async (script, args, uri = getDatabaseUri()) => {
  const child = spawn(process.execPath, ["--run", script, "--", ...args], {
    env: { ...process.env, MONGO_URI: uri },
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const exitCode = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  return { exitCode, output };
};
