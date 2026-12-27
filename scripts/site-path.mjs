import { readFile, writeFile } from "node:fs/promises";

// Owlbear reads paths relative to the host root. Vite already uses relative
// asset links, so only the public manifest and optional header rule need a prefix.
const base = (process.env.TURNWATCH_BASE_PATH || "").trim().replace(/\/+$/, "");
if (base) {
  if (!/^\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*$/.test(base)
    || base.split("/").some(part => part === "." || part === "..")) {
    throw new Error("TURNWATCH_BASE_PATH must be a site path such as /turnwatch");
  }
  const manifest = JSON.parse(await readFile("public/manifest.json", "utf8"));
  manifest.icon = base + manifest.icon;
  manifest.background_url = base + manifest.background_url;
  manifest.action.icon = base + manifest.action.icon;
  manifest.action.popover = base + manifest.action.popover;
  await writeFile("dist/manifest.json", JSON.stringify(manifest, null, 2) + "\n");
  const headers = await readFile("public/_headers", "utf8");
  await writeFile("dist/_headers", headers.replace(/^\/manifest\.json/m, base + "/manifest.json"));
}
