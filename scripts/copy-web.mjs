import { cpSync, copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "src", "web", "public");
const to = join(root, "dist", "web", "public");
mkdirSync(to, { recursive: true });
cpSync(from, to, { recursive: true });
copyFileSync(join(root, "dist", "web", "html.js"), join(to, "html.js"));
