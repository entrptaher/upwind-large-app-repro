// All names, bytes, relationships and responses are generated here. No source inputs.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createHash } from "node:crypto";

process.chdir(import.meta.dirname);
const MiB = 2 ** 20;
const profiles = {
  small:      { boot: 1, extra: 1, hot: 1, routes: 8 },
  shared:     { boot: 36.9, extra: 43.12, hot: 0, routes: 746, shell: 7.85 },
  isolated:   { boot: 36.9, extra: 0, hot: 0, routes: 746, shell: 7.85 },
  heavy:      { boot: 0, extra: 0, hot: 112.9, routes: 104 },
  cluster:    { boot: 36.9, extra: 0, hot: 112.9, routes: 101, shell: 7.85 },
  full:       { boot: 29.3, extra: 0, hot: 0, routes: 746, shell: 7.85, groups: [
    [104, 113.2], [75, 109.8], [51, 101.8], [129, 9.9], [129, 9.9], [129, 9.9], [129, 7.8],
  ] },
};
const name = process.argv[2] ?? "small";
if (!Object.hasOwn(profiles, name)) throw Error("Choose " + Object.keys(profiles).join(", "));
const spec = profiles[name];
const marker = ".route-weight-generated";
if (!existsSync(marker) && ["app", "payload", "public", "instrumentation.js", "upwind.json"].some(p => existsSync(p))) {
  throw Error("Run in a fresh copy of this fixture");
}
function write(path, body) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
}
write(marker, name + "\n");
write("upwind.json", process.argv[3] === "--single" ? '{"functions":{"split":false}}\n' : '{}\n');
for (const dir of ["app", "payload", "public"]) rmSync(dir, { recursive: true, force: true });

// Fixed-size JS modules. A request-indexed lookup retains every imported string.
// One group shared by 100 routes is counted once, never multiplied by 100.
function group(key, size) {
  const target = Math.round(size * MiB);
  let imports = "", names = [], total = 0;
  while (total < target) {
    const id = names.length;
    const path = key + "-" + id + ".js";
    const bytes = Math.min(256 * 1024, target - total);
    const prefix = 'export default "', suffix = '";\n';
    const len = bytes - prefix.length - suffix.length;
    if (len < 1) throw Error("Invalid module size");
    const data = createHash("shake256", { outputLength: Math.ceil(len * 3 / 4) })
      .update("weight-lab/v1/" + path).digest("base64url").slice(0, len);
    write("payload/" + path, prefix + data + suffix);
    imports += 'import p' + id + ' from "./' + path + '";\n';
    names.push("p" + id);
    total += bytes;
  }
  write("payload/" + key + ".js", imports +
    'const blocks = [' + (names.join(",") || '"empty"') + '];\n' +
    'export function read(i) { return blocks[i % blocks.length].slice(0, 16); }\n');
  console.log(key, names.length, "modules,", total, "bytes");
}
group("baseline", spec.boot);
group("hook", spec.extra);
group("catalog", spec.hot);
const owners = [];
for (const [index, [count, size]] of (spec.groups ?? []).entries()) {
  const key = "collection-" + index;
  group(key, size);
  owners.push(...Array(count).fill(key));
}
if (owners.length && owners.length !== spec.routes) throw Error("Group count mismatch");
if (spec.shell) {
  group("shell", spec.shell);
  write("app/not-found.js", `import { read } from "../payload/shell";
export default function NotFound() {
  return <main>{read((process.env.NODE_ENV || "").length)}</main>;
}`);
  const count = 691;
  const total = Math.round(11.9 * MiB);
  for (let i = 0; i < count; i++) {
    const bytes = Math.floor(total * (i + 1) / count) - Math.floor(total * i / count);
    write("public/item-" + i + ".txt", createHash("shake256", { outputLength: bytes })
      .update("public/v1/" + i).digest("hex").slice(0, bytes));
  }
}
write("instrumentation.js", `export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { install } = await import("./payload/startup");
    install();
  }
}`);
write("payload/startup.js", `import { read } from "./baseline";
export function install() {
  globalThis.sampleValue = async (i) => read(i) + ${spec.extra ? '(await import("./hook")).read(i)' : '""'};
}`);
write("app/layout.js", 'export default function Layout({children}) { return <html><body>{children}</body></html>; }');
write("app/page.js", 'export default function Home() { return <main>Route weight lab</main>; }');
write("app/sample/[key]/page.js", `import { read } from "../../../payload/catalog";
export default async function Page({ params }) {
  const { key } = await params;
  return <main>{read(key.length)}</main>;
}`);
for (let i = 0; i < spec.routes; i++) {
  const id = String(i).padStart(4, "0");
  write("app/api/unit-" + id + "/route.js", `import { read } from "../../../payload/${owners[i] ?? 'catalog'}";
async function handle(request) {
  const index = request.url.length;
  return Response.json({ unit: "${id}", value: read(index), sample: await globalThis.sampleValue?.(index) });
}
export { handle as GET, handle as POST };
`);
}
console.log(name, spec.routes, "GET + POST handlers and a dynamic page");
