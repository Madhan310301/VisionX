// Starts the API and the Python Braille reader together on Windows, macOS or Linux.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..", "..");

const envFile = path.join(root, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const python =
  [path.join(root, ".venv", "Scripts", "python.exe"), path.join(root, ".venv", "bin", "python")].find(existsSync) ??
  (process.platform === "win32" ? "python" : "python3");

const children = [
  spawn(process.execPath, ["--enable-source-maps", path.join(here, "dist", "index.mjs")], { cwd: here, stdio: "inherit" }),
  spawn(python, [path.join(here, "cv_server.py")], { cwd: here, stdio: "inherit" }),
];

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
children[1].on("error", () => {
  console.error("Python was not found. Create the .venv folder and install the Python packages first.");
  stop(1);
});
for (const child of children) child.on("exit", (code) => stop(code ?? 0));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
