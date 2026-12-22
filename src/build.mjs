import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const plugin = join(root, "plugins", "followup-pinboard");

await mkdir(plugin, { recursive: true });

await build({
  entryPoints: [join(root, "src", "server.mjs")],
  outfile: join(plugin, "server.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node24",
  sourcemap: false,
  logLevel: "info",
});

const panelBuild = await build({
  entryPoints: [join(root, "src", "panel.mjs")],
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  target: ["chrome120", "safari17"],
  minify: true,
  legalComments: "none",
  logLevel: "info",
});

const template = await readFile(join(root, "src", "panel.html"), "utf8");
const css = await readFile(join(root, "src", "panel.css"), "utf8");
const js = panelBuild.outputFiles[0].text.replaceAll("</script", "<\\/script");
const html = template
  .replace("/*__PANEL_CSS__*/", () => css)
  .replace("/*__PANEL_JS__*/", () => js);

await writeFile(join(plugin, "panel.html"), html, "utf8");
console.log(`Built ${plugin}`);
