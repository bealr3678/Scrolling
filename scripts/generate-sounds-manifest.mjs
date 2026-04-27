import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const soundsDir = path.join(projectRoot, "assets", "sounds");
const manifestPath = path.join(soundsDir, "sounds.json");
const audioExtensions = new Set([".mp3", ".wav", ".m4a", ".ogg"]);

async function listSounds(dir, relative = "") {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const absolute = path.join(dir, entry.name);
    const rel = path.posix.join(relative, entry.name);

    if (entry.isDirectory()) {
      files.push(...await listSounds(absolute, rel));
      continue;
    }

    if (entry.isFile() && audioExtensions.has(path.extname(entry.name).toLowerCase())) {
      files.push(rel);
    }
  }

  return files;
}

const sounds = (await listSounds(soundsDir)).sort((a, b) => a.localeCompare(b));
const manifest = {
  generatedAt: new Date().toISOString(),
  count: sounds.length,
  sounds
};

await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`Wrote ${sounds.length} sound${sounds.length === 1 ? "" : "s"} to ${path.relative(projectRoot, manifestPath)}`);
