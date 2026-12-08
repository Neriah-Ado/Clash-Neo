import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const lock = JSON.parse(readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"));
const versions = [
  ["package.json", pkg.version],
  ["package-lock.json", lock.version],
  ["package-lock.json packages['']", lock.packages?.[""]?.version],
];

for (const [source, version] of versions) {
  if (version !== pkg.version) {
    throw new Error(`Version mismatch: ${source}=${version ?? "missing"}, package.json=${pkg.version}`);
  }
}

console.log(`Version metadata is consistent: ${pkg.version}`);
