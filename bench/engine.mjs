// Random folders, owners and rights: this tool and the real kernel have to agree. Needs root, on Linux.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { judge, modeText, parse, repair } from "../site/who.js";

const total = Number(process.argv[2] ?? 5000);
let s = Number(process.argv[3] ?? 1) * 2654435761 >>> 0;
const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const pick = (l) => l[Math.floor(rnd() * l.length)];
const USERS = ["root", "61001", "61002", "61003"], GROUPS = ["root", "62001", "62002", "62003"];
const DIRS = [0o755, 0o755, 0o775, 0o777, 0o1777, 0o1775, 0o700, 0o750, 0o770, 0o2775, 0o711, 0o555, 0o733];
const FILES = [0o644, 0o444, 0o440, 0o400, 0o600, 0o664, 0o666, 0o640, 0o000, 0o4755];
const mode = (list) => (rnd() < 0.6 ? pick(list) : Math.floor(rnd() * 0o10000));
const node = (type, name) => ({ type, name, mode: type === "l" ? 0o777 : mode(type === "d" ? DIRS : FILES), owner: pick(USERS), group: pick(GROUPS) });

const cases = [];
for (let i = 0; i < total; i++) {
  const nodes = Array.from({ length: 1 + Math.floor(rnd() * 3) }, (_, d) => node("d", `d${d}`));
  // a link to a folder beside it
  if (rnd() < 0.2) { const at = Math.floor(rnd() * nodes.length); nodes.splice(at, 0, { ...node("l", `l${at}`), target: nodes[at].name }); }
  if (rnd() < 0.15) nodes.push({ ...node("l", "current"), target: "file" });
  nodes.push(node("f", "file"));
  // a link in another folder, which may be closed to the user
  if (rnd() < 0.2) nodes.unshift(node("d", "home"), { ...node("l", "link"), target: `../${nodes[0].name}` }, { type: "d", name: "..", mode: 0o755, owner: "root", group: "root" });
  const who = { name: pick(USERS.slice(1)), groups: [...new Set([pick(GROUPS.slice(1)), ...(rnd() < 0.4 ? [pick(GROUPS.slice(1))] : [])])] };
  // through the parser, the way a person's listing comes in
  const top = "drwxr-xr-x root root /\n";
  const listing = top + nodes.map((n) => `${n.type === "f" ? "-" : n.type}${modeText(n.mode)} ${n.owner} ${n.group} ${n.name}${n.target ? ` -> ${n.target}` : ""}`).join("\n");
  const read = parse(listing), v = judge(read, who);
  cases.push({ nodes, who, v, fix: repair(read, who) });
}
const run = spawnSync("python3", [join(dirname(fileURLToPath(import.meta.url)), "real.py")], { input: JSON.stringify(cases.map(({ nodes, who, fix }) => ({ nodes, who, fix }))), maxBuffer: 1 << 28 });
if (run.status) { console.error(run.stderr.toString().slice(-1500)); process.exit(2); }
const real = JSON.parse(run.stdout.toString());
let bad = 0, fixes = 0, fixed = 0;
const seen = {};
for (const what of ["read", "change", "delete", "swap"]) {
  let same = 0;
  for (const [i, c] of cases.entries()) {
    const key = `${what} ${real[i][what]}`;
    seen[key] = (seen[key] ?? 0) + 1;
    if (real[i][what] === c.v[what]) same++;
    else if (bad++ < 5) console.log(JSON.stringify({ what, real: real[i][what], tool: c.v[what], who: c.who, nodes: c.nodes.map((n) => `${n.type}${modeText(n.mode)} ${n.owner} ${n.group} ${n.name}`) }));
  }
  console.log(`${what.padEnd(7)} ${same} of ${total} the same   (yes ${seen[`${what} yes`] ?? 0}, after a chmod ${seen[`${what} chmod`] ?? 0}, no ${seen[`${what} no`] ?? 0})`);
}
for (const [i, c] of cases.entries()) {
  if (c.v.swap === "no") continue;
  fixes++;
  if (c.fix && real[i].after === "no") fixed++; else if (bad++ < 8) console.log("the repair fails", JSON.stringify({ ...c, after: real[i].after }));
}
console.log(`the repair, run in a real shell, stopped it in ${fixed} of ${fixes} cases`);
process.exit(bad ? 1 : 0);
