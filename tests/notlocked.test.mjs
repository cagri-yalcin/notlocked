import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { explain, guess, judge, modeOf, modeText, NotRead, parse, people, repair } from "../site/who.js";

const SHOP = `f: /srv/shop/config.php
drwxr-xr-x root   root     /
drwxr-xr-x root   root     srv
drwxrwxr-x deploy www-data shop
-r--r--r-- root   root     config.php`;
const web = { name: "web", groups: ["www-data"] };
const four = (text, who) => { const v = judge(parse(text), who); return [v.read, v.change, v.delete, v.swap].join(" "); };
const cli = (...a) => spawnSync(process.execPath, [fileURLToPath(new URL("../bin/notlocked.mjs", import.meta.url)), ...a], { encoding: "utf8" });

test("a read-only file in a folder that others can write in", () => {
  assert.equal(four(SHOP, web), "yes no yes yes");
  assert.equal(four(SHOP, { name: "x", groups: [] }), "yes no no no");
  assert.equal(four(SHOP.replace("drwxrwxr-x", "drwxrwxr-t"), web), "yes no no no");
  assert.deepEqual(repair(parse(SHOP), web), ["chmod +t /srv/shop"]);
  assert.match(explain(parse(SHOP), judge(parse(SHOP), web)), /lets the group www-data write in it\. Deleting asks/);
});

test("a folder further up", () => {
  const text = SHOP.replace("drwxr-xr-x root   root     srv", "drwxrwxrwx root root srv").replace("drwxrwxr-x deploy", "drwxr-xr-x deploy");
  assert.equal(four(text, web), "yes no no yes");
  assert.match(explain(parse(text), judge(parse(text), web)), /So shop in it can be renamed/);
});

test("the first class that fits decides, and an owner can open what he owns", () => {
  const own = SHOP.replace("-r--r--r-- root   root", "----r--r-- web root").replace("drwxrwxr-x", "drwxr-xr-x");
  assert.equal(four(own, web), "chmod chmod no no");
});

test("links, ls, ACL, spaces and special bits", () => {
  const link = `f: /cur/a b
drwxr-xr-x root root /
lrwxrwxrwx root root cur -> /srv/v1
drwxr-xr-x root root   /
drwxrwxrwx root root   srv
drwxr-xr-x root root   v1
-rw-r--r--+ root root a b`;
  const nodes = parse(link);
  assert.equal(nodes.at(-1).path, "/srv/v1/a b");
  assert.ok(nodes.at(-1).acl);
  assert.equal(four(link, web), "yes no no yes");
  assert.equal(four(`drwxr-xr-x 20 root root 4096 Dec 28 20:00 /
drwxrwxrwt 9 root root 4096 Dec  1  2025 /tmp
-rw-r--r-- 1 web  web     5 2026-12-28 20:00 /tmp/x`, web), "yes yes yes yes");
  // a link in a closed folder closes nothing: the real path is still there
  const closed = `drwxr-xr-x root root /
drwx------ bob root bob
lrwxrwxrwx bob root x -> /srv/x
drwxr-xr-x root root /
drwxr-xr-x root root srv
-rw-r--r-- root root x`;
  assert.equal(four(closed, web), "yes no no no");
  for (const t of ["rwxr-xr-x", "rwsr-Sr-T", "---------"]) assert.equal(modeText(modeOf(t)), t);
});

test("people, and what cannot be read", () => {
  assert.deepEqual(people("uid=33(www-data) gid=33(www-data) groups=33(www-data),4(adm)\nann: ann dev"), [{ name: "www-data", groups: ["www-data", "adm"] }, { name: "ann", groups: ["ann", "dev"] }]);
  assert.deepEqual(guess(parse(SHOP)).map((p) => p.label), ["deploy", "anyone in the group www-data", "anyone else"]);
  for (const bad of ["", "hello", "drwxr-xr-x root root /", "-rw-r--r-- root root f"]) assert.throws(() => parse(bad), NotRead);
  assert.throws(() => people("ann"), NotRead);
});

test("the command line", () => {
  const file = join(mkdtempSync(join(tmpdir(), "nl-")), "l.txt");
  writeFileSync(file, SHOP.replaceAll("\n", "\r\n"));
  let r = cli("--from", file, "--not", "delete");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /stop it: chmod \+t \/srv\/shop/);
  r = cli("--from", file, "--as", "bob", "--not", "delete,swap", "--json");
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).results[0].read, "yes");
  assert.equal(cli("--from", "nowhere").status, 2);
  assert.equal(cli().status, 2);
});

test("it walks the path like namei", { skip: process.platform !== "linux" }, () => {
  const n = spawnSync("namei", ["-l", "/etc/os-release"], { encoding: "utf8" });
  if (n.status !== 0) return;
  const mine = JSON.parse(cli("/etc/os-release", "--json").stdout);
  assert.equal(mine.file, parse(n.stdout).at(-1).path);
});
