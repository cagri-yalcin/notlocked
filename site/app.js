import { explain, guess, judge, modeText, NotRead, parse, people, repair } from "./who.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const CAN = [["read", "Read"], ["change", "Change"], ["delete", "Delete"], ["swap", "Swap"]];
const TRY = {
  up: `f: /data/site/index.php
drwxr-xr-x root root /
drwxrwxrwx root root data
drwxr-xr-x root root site
-rw-r--r-- root root index.php`,
  tmp: `f: /tmp/report.txt
drwxr-xr-x root root /
drwxrwxrwt root root tmp
-rw-r--r-- ann  ann  report.txt`,
  own: `f: /srv/keys/id.pem
drwxr-xr-x root   root /
drwxr-xr-x root   root srv
drwxr-xr-x root   ops  keys
----r----- deploy ops  id.pem`,
};

// the folders, one in another; the one that lets it happen is red
function draw(nodes, worst) {
  let box = null;
  for (const [i, n] of nodes.entries()) {
    if (n.type === "l" || (n.type === "d" && nodes.findLastIndex((x) => x.path === n.path && x.type === "d") !== i)) continue;
    const name = n.path === "/" ? "/" : n.path.split("/").pop();
    const line = el("div", { className: "path" }, el("b", {}, name), el("span", {}, modeText(n.mode)), el("span", {}, `${n.owner} ${n.group}`));
    const it = el("div", { className: n.type === "d" ? `folder${worst?.folder.path === n.path ? " open" : ""}` : "file" }, line);
    if (box) box.append(it); else $("folders").replaceChildren(it);
    box = it;
  }
}

function card(nodes, v) {
  const cells = CAN.map(([k, word]) => {
    const good = k === "read" ? "fine" : "yes";
    return el("span", { className: v[k] === "yes" ? good : v[k] }, { yes: `${word}: yes`, chmod: `${word}: chmod`, no: `${word}: no` }[v[k]]);
  });
  const out = el("article", { className: "who" }, el("div", { className: "top" }, el("h3", {}, v.who.label ?? v.who.name), ...cells), el("p", {}, explain(nodes, v)));
  if (CAN.some(([k]) => v[k] === "chmod")) out.append(el("p", {}, "“chmod” means: not now, but after a chmod on something they own."));
  const fix = v.swap === "no" ? null : repair(nodes, v.who);
  if (fix?.length) {
    const own = fix.some((c) => c.startsWith("chown"));
    out.append(el("div", { className: "stop" }, el("p", {}, own ? "This stops it. It also takes away what they own there, so first ask if they need it:" : "This stops it, and they can still make files of their own there:"), ...fix.map((c) => el("code", {}, c))));
  }
  return out;
}

function go() {
  $("list").replaceChildren(); $("more").textContent = "";
  let nodes, list;
  try {
    nodes = parse($("listing").value);
    const named = people($("who").value);
    list = [...named, ...guess(nodes).filter((g) => !named.some((n) => n.name && n.name === g.name))].map((w) => judge(nodes, w));
  } catch (e) {
    if (!(e instanceof NotRead)) throw e;
    $("answer").textContent = e.message; $("folders").replaceChildren();
    return;
  }
  const file = nodes.at(-1), out = list.filter((v) => v.swap === "yes" && v.who.name !== file.owner);
  const silent = out.filter((v) => v.change !== "yes");
  $("answer").textContent = silent.length ? "Someone cannot change the file, but can replace it." : out.length ? "Someone else can replace this file." : list.some((v) => v.swap !== "no") ? "Only its owner can delete or replace it." : "Only root can delete or replace it.";
  const lead = silent[0] ?? out[0];
  $("more").textContent = lead ? "“Swap” means: another file ends up under the same name. For a program that reads the path, that is as good as changing it. root can do everything and is not listed." : "root can do everything and is not listed.";
  const acl = nodes.filter((n) => n.acl).map((n) => n.path);
  if (acl.length) $("more").textContent += ` The + at ${acl.join(", ")} stands for extra rules (ACL), which are not counted here. getfacl shows them.`;
  draw(nodes, lead && { folder: nodes[lead.through.folder] });
  $("list").append(...list.map((v) => card(nodes, v)));
}

for (const b of document.querySelectorAll("[data-n]")) b.addEventListener("click", () => { $("listing").value = TRY[b.dataset.n]; $("who").value = ""; go(); });
$("ask").addEventListener("input", go);
$("ask").addEventListener("submit", (e) => e.preventDefault());
go();
