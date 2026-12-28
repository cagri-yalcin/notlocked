#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readlinkSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { explain, guess, judge, modeText, NotRead, parse, people, repair } from "../site/who.js";

const HELP = `notlocked FILE     who can read, change, delete or swap this file?

  notlocked /srv/shop/config.php                  everyone that the folders speak of
  notlocked /srv/shop/config.php --as www-data    this user, with all their groups. Can be given more than once
  notlocked --from listing.txt                    reads what namei -l FILE printed, for example on another machine

  --not delete,swap   exit code 1 if one of them can do this (read, change, delete, swap)
  --json              print the result as JSON
  --help              show this

It only looks at names and rights. It opens nothing and changes nothing.
Exit code: 0 fine, 1 somebody can do what --not forbids, 2 could not run`;

const stop = (why) => { console.error(`notlocked: ${why}`); process.exit(2); };
const clean = (t) => t.replace(/[\p{Cc}\p{Cf}]/gu, "?");
const CAN = ["read", "change", "delete", "swap"];

// what namei -l prints, made by hand, because macOS has no namei
function walk(path) {
  const names = (file) => {
    try { return new Map(readFileSync(file, "utf8").split("\n").map((l) => l.split(":")).filter((f) => f.length > 2).map((f) => [Number(f[2]), f[0]])); } catch { return new Map(); }
  };
  const users = names("/etc/passwd"), groups = names("/etc/group");
  const lines = [];
  let left = ["/", ...path.split("/").filter(Boolean)], here = "", hops = 0;
  while (left.length) {
    const name = left.shift();
    const at = name === "/" ? "/" : name === ".." ? here.replace(/\/[^/]*$/, "") || "/" : `${here === "/" ? "" : here}/${name}`;
    const s = lstatSync(at);
    let acl = "";
    try { acl = execFileSync("ls", ["-ld", "--", at], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })[10] === "+" ? "+" : ""; } catch { /* no ls */ }
    const type = s.isDirectory() ? "d" : s.isSymbolicLink() ? "l" : "-";
    const target = type === "l" ? readlinkSync(at) : "";
    if (/[\n\r]/.test(name + target)) stop("a name on the way holds a line break");
    lines.push(`${type}${modeText(s.mode)}${acl} ${users.get(s.uid) ?? s.uid} ${groups.get(s.gid) ?? s.gid} ${name}${target ? ` -> ${target}` : ""}`);
    if (type === "l") {
      if (++hops > 40) stop("the links on the way go round in a circle");
      left = [...(target.startsWith("/") ? ["/"] : []), ...target.split("/").filter((p) => p && p !== "."), ...left];
    } else here = at;
  }
  return lines.join("\n");
}

let args;
try {
  args = parseArgs({ allowPositionals: true, options: { as: { type: "string", multiple: true }, from: { type: "string" }, not: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean" } } });
} catch (e) { stop(e.message); }
const { values: o, positionals } = args;
if (o.help) { console.log(HELP); process.exit(0); }
const never = (o.not ?? "").split(",").filter(Boolean);
if (never.some((n) => !CAN.includes(n))) stop(`--not takes ${CAN.join(", ")}`);
if (positionals.length !== (o.from ? 0 : 1)) stop("give one file; --help shows how");
if (!o.from && process.platform === "win32") stop("Windows keeps rights in another way. Use --from with what namei -l printed on the Linux machine");

try {
  let listing;
  try { listing = o.from ? readFileSync(o.from, "utf8") : walk(resolve(positionals[0])); } catch (e) { stop(`${e.path ?? o.from}: ${e.code === "EACCES" ? "no permission to look; try it with sudo" : e.code}`); }
  const nodes = parse(listing);
  const list = o.as ? o.as.map((name) => {
    if (o.from || name.includes(":")) return people(name.includes(":") ? name : `${name}: ${name}`)[0];
    try { return people(execFileSync("id", ["--", name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }))[0]; } catch { return stop(`there is no user ${name}`); }
  }) : guess(nodes);
  const results = list.map((who) => { const v = judge(nodes, who); return { ...v, why: explain(nodes, v), repair: v.swap === "no" ? [] : repair(nodes, who) }; });
  const acl = nodes.filter((n) => n.acl).map((n) => n.path);
  if (o.json) console.log(JSON.stringify({ file: nodes.at(-1).path, results: results.map(({ who, read, change, delete: del, swap, why, repair: fix }) => ({ who: who.label ?? who.name, groups: who.groups, read, change, delete: del, swap, why, repair: fix })), acl }, null, 2));
  else {
    const f = nodes.at(-1);
    console.log(`${clean(f.path)}  ${modeText(f.mode)}  ${f.owner} ${f.group}\n`);
    const word = { yes: "YES", chmod: "chmod", no: "no" };
    const wide = Math.max(...results.map((r) => (r.who.label ?? r.who.name).length)) + 2;
    console.log(" ".repeat(wide + 2) + CAN.map((c) => c.padEnd(8)).join(""));
    for (const r of results) {
      console.log(`  ${clean(r.who.label ?? r.who.name).padEnd(wide)}${CAN.map((c) => word[r[c]].padEnd(8)).join("")}`);
      console.log(`      ${clean(r.why)}`);
      for (const c of r.repair ?? []) console.log(`      stop it: ${clean(c)}`);
    }
    if (results.some((r) => CAN.some((c) => r[c] === "chmod"))) console.log("\n  chmod: only after a chmod on something they own");
    if (acl.length) console.log(`\n  ${acl.map(clean).join(", ")}: there are extra rules (ACL) that are not counted here. See getfacl`);
    console.log("\n  root can do all of it.");
  }
  process.exitCode = results.some((r) => never.some((n) => r[n] !== "no")) ? 1 : 0;
} catch (e) {
  if (e instanceof NotRead) stop(e.message);
  throw e;
}
