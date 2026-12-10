// Copies ../deployments/<network>.json into public/deployment.json if present.
// Degrades gracefully when no deployment file exists yet.
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const network = (process.env.VITE_CARDANO_NETWORK ?? process.env.CARDANO_NETWORK ?? "preprod").trim();
const src = resolve(here, "..", "..", "deployments", `${network}.json`);
const dst = resolve(here, "..", "public", "deployment.json");

mkdirSync(dirname(dst), { recursive: true });
if (existsSync(src)) {
  copyFileSync(src, dst);
  console.log(`Synced deployment manifest from deployments/${network}.json.`);
} else {
  writeFileSync(dst, "null\n", "utf-8");
  console.log(`No deployments/${network}.json yet; wrote null placeholder.`);
}
