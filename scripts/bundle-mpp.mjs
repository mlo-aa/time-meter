// @stellar/mpp on npm (0.7.1) does not work with stellar-sdk 17, so the build in vendor/ travels
// inside @maria-protocol/server. See vendor/README.md.
import { copyFileSync, cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const source = "node_modules/@stellar/mpp";
const server = "packages/server/dist";
const target = join(server, "mpp");
const { exports } = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));

rmSync(target, { recursive: true, force: true });
cpSync(join(source, "dist"), target, { recursive: true, filter: (path) => !path.endsWith(".map") });
copyFileSync("vendor/LICENSE-stellar-mpp.txt", join(target, "LICENSE"));

for (const name of readdirSync(server, { recursive: true })) {
  if (!name.endsWith(".js") && !name.endsWith(".d.ts")) continue;
  const file = join(server, name);
  const code = readFileSync(file, "utf8");
  const next = code
    .replace(/((?:\bfrom\s+|\bimport\(\s*|^import\s+)["'])@stellar\/mpp([^"']*)(["'])/gm, (_, before, sub, after) => {
      const entry = exports[`.${sub}`];
      const path = (typeof entry === "string" ? entry : entry.import ?? entry.default).replace("./dist/", "");
      const link = relative(dirname(file), join(target, path));
      return `${before}${link.startsWith(".") ? link : `./${link}`}${after}`;
    })
    .replace(/\n\/\/# sourceMappingURL=.*$/gm, "");
  if (next !== code) writeFileSync(file, next);
}
