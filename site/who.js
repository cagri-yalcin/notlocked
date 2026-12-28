// Who can read, change, delete or swap a file? Follows the Linux rules for the owner, group and other rights
// of the file and of every folder above it.

const PERM = "([r-][w-][xsS-][r-][w-][xsS-][r-][w-][xtT-])";
const NAMEI = new RegExp(`^\\s*([dDlbcps-])${PERM}([+.@]?)\\s+(\\S+)\\s+(\\S+)\\s+(.+?)\\s*$`);
const LS = new RegExp(`^\\s*([dlbcps-])${PERM}([+.@]?)\\s+\\d+\\s+(\\S+)\\s+(\\S+)\\s+(?:\\d+,\\s*)?\\d+\\s+(?:\\d{4}-\\d\\d-\\d\\d\\s+\\d\\d:\\d\\d\\S*(?:\\s+[+-]\\d{4})?|\\S+\\s+\\S+\\s+\\d\\S*)\\s+(.+?)\\s*$`);

export class NotRead extends Error {}

export function modeOf(text) {
  let m = 0;
  for (let i = 0; i < 9; i++) if (!"-ST".includes(text[i])) m |= 1 << (8 - i);
  if ("sS".includes(text[2])) m |= 0o4000;
  if ("sS".includes(text[5])) m |= 0o2000;
  if ("tT".includes(text[8])) m |= 0o1000;
  return m;
}

export const modeText = (m) => {
  const three = (n, special, a) => (n & 4 ? "r" : "-") + (n & 2 ? "w" : "-") + (special ? (n & 1 ? a : a.toUpperCase()) : n & 1 ? "x" : "-");
  return three(m >> 6, m & 0o4000, "s") + three(m >> 3, m & 0o2000, "s") + three(m, m & 0o1000, "t");
};

// Reads the output of `namei -l FILE`, or of `ls -ld / /srv /srv/file`.
export function parse(text) {
  const nodes = [];
  let real = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || /^\s*f: /.test(line)) { if (/^\s*f: /.test(line) && nodes.length) break; continue; }
    if (/^\s*[$#%>]/.test(line)) continue;
    const ls = LS.exec(line), m = ls ?? NAMEI.exec(line);
    if (!m) {
      if (/ No such file|Permission denied|\?--/.test(line)) throw new NotRead("Some of the path could not be seen. Run the command again with sudo in front.");
      throw new NotRead(`This line is not from namei -l: “${line.trim().slice(0, 60)}”`);
    }
    const [name, target] = m[6].split(" -> ");
    let type = m[1] === "D" ? "d" : m[1];
    const base = ls && name !== "/" ? name.replace(/\/+$/, "").split("/").pop() : name;
    if (type !== "l" && type !== "d") type = "f";
    if (base === "/") real = []; else if (base === "..") real = real.slice(0, -1); else if (type !== "l" && base !== ".") real = [...real, base];
    nodes.push({ type, name: base, target, mode: modeOf(m[2]), acl: m[3] === "+", owner: m[4], group: m[5], path: base === "/" ? "/" : type === "l" ? "/" + [...real, base].join("/") : "/" + real.join("/") });
  }
  if (!nodes.length) throw new NotRead("Paste what namei -l prints for one file.");
  if (nodes.at(-1).type === "d") throw new NotRead("This ends in a folder. Give the path of a file in it.");
  if (nodes.at(-1).type === "l") throw new NotRead("This ends in a link whose target is missing. namei -l shows the target too.");
  if (!nodes.some((n) => n.type === "d")) throw new NotRead("The folders above the file are missing. namei -l prints them all.");
  return nodes;
}

// "deploy: deploy www-data" or the output of `id`
export function people(text) {
  return text.split(/\r?\n/).filter((l) => l.trim()).map((line) => {
    const id = /^uid=\d+\(([^)]+)\)\s+gid=\d+\(([^)]+)\)(?:\s+groups=(.*))?/.exec(line.trim());
    if (id) return { name: id[1], groups: [...new Set([id[2], ...[...(id[3] ?? "").matchAll(/\d+\(([^)]+)\)/g)].map((g) => g[1])])] };
    const m = /^\s*([^\s:]+)\s*:\s*(.*)$/.exec(line);
    if (!m) throw new NotRead(`Write a person as “name: group group”, or paste what id NAME prints. Not read: “${line.trim().slice(0, 40)}”`);
    return { name: m[1], groups: m[2].split(/[\s,]+/).filter(Boolean) };
  });
}

// Everybody the listing itself speaks of. What other groups an owner is in is not known.
export function guess(nodes) {
  const owners = [...new Set(nodes.map((n) => n.owner))].filter((o) => o !== "root");
  const groups = [...new Set(nodes.map((n) => n.group))].filter((g) => g !== "root");
  return [
    ...owners.map((name) => ({ name, groups: [name], label: name })),
    ...groups.filter((g) => !owners.includes(g)).map((g) => ({ name: null, groups: [g], label: `anyone in the group ${g}` })),
    { name: null, groups: [], label: "anyone else" },
  ];
}

export const roleOf = (node, who) => (node.owner === who.name ? "owner" : who.groups.includes(node.group) ? "group" : "others");

// own: the person first takes every right on whatever they own, with chmod
function rights(node, who, own) {
  const role = roleOf(node, who);
  if (own && role === "owner") return 7;
  return (node.mode >> { owner: 6, group: 3, others: 0 }[role]) & 7;
}

const holds = (folder, path) => folder.type === "d" && (folder.path === "/" || path === folder.path || path.startsWith(`${folder.path}/`));

// A link is only one way to a file. What counts is the real path, which anyone may type.
function look(nodes, who, own) {
  const root = who.name === "root", file = nodes.at(-1);
  const shut = (path) => (root ? -1 : nodes.findIndex((n) => holds(n, path) && !(rights(n, who, own) & 1)));
  const swaps = [];
  let here = null;
  for (const [i, node] of nodes.entries()) {
    if (here && !["/", ".", ".."].includes(node.name)) {
      const may = (rights(here, who, own) & 3) === 3 && (!(here.mode & 0o1000) || node.owner === who.name || here.owner === who.name);
      if (root || (may && shut(here.path) < 0)) swaps.push(i);
    }
    if (node.type === "d") here = node;
  }
  const blocked = shut(file.path), r = root ? 6 : rights(file, who, own);
  return { read: blocked < 0 && (r & 4) > 0, change: blocked < 0 && (r & 2) > 0, swaps, blocked: blocked < 0 ? null : blocked };
}

const parentOf = (nodes, i) => { while (nodes[--i].type !== "d"); return i; };

export function judge(nodes, who) {
  const now = look(nodes, who, false), later = look(nodes, who, true);
  const last = nodes.length - 1;
  const state = (a, b) => (a ? "yes" : b ? "chmod" : "no");
  return {
    who,
    read: state(now.read, later.read),
    change: state(now.change, later.change),
    delete: state(now.swaps.includes(last), later.swaps.includes(last)),
    swap: state(now.swaps.length, later.swaps.length),
    // the folder that lets it happen: the one right above the file if possible
    through: later.swaps.length ? (() => { const list = now.swaps.length ? now.swaps : later.swaps; const at = list.at(-1); return { item: at, folder: parentOf(nodes, at) }; })() : null,
    blocked: now.blocked,
  };
}

const quote = (p) => (/^[\w@%+=:,./-]+$/.test(p) ? p : `'${p.replaceAll("'", "'\\''")}'`);

// Commands after which this person cannot delete or swap the file any more, not even with a chmod of their own.
export function repair(nodes, who) {
  if (who.name === "root") return null;
  const now = nodes.map((n) => ({ ...n })), out = [];
  // the same folder can be on the way twice when there is a link
  const change = (node, how) => { for (const n of now) if (n.path === node.path && n.type === node.type) how(n); };
  for (let i = 0; i < 12; i++) {
    const { swaps } = look(now, who, true);
    if (!swaps.length) return out;
    const item = now[swaps[0]], folder = now[parentOf(now, swaps[0])];
    if (folder.owner === who.name) { out.push(`chown root ${quote(folder.path)}`); change(folder, (n) => { n.owner = "root"; }); }
    else if (item.owner === who.name && folder.mode & 0o1000) { out.push(`chown ${item.type === "l" ? "-h " : ""}root ${quote(item.path)}`); change(item, (n) => { n.owner = "root"; }); }
    else { out.push(`chmod +t ${quote(folder.path)}`); change(folder, (n) => { n.mode |= 0o1000; }); }
  }
  return null;
}

// One sentence on why, about the folder and not about the file.
export function explain(nodes, v) {
  const { who } = v, me = who.label ?? who.name, Me = who.name ? me : me[0].toUpperCase() + me.slice(1);
  if (v.swap === "no") {
    if (v.blocked !== null) return `The folder ${nodes[v.blocked].path} does not let ${me} in.`;
    const folder = nodes[parentOf(nodes, nodes.length - 1)];
    if (folder.mode & 0o1000 && (rights(folder, who, true) & 3) === 3) return `${folder.path} has the sticky bit (t). In it, only the owner of a file can delete it.`;
    return `No folder on the way lets ${me} write in it.`;
  }
  const folder = nodes[v.through.folder], item = nodes[v.through.item], role = roleOf(folder, who);
  const lets = role === "owner" ? `${Me} owns the folder ${folder.path}` : `The folder ${folder.path} lets ${role === "group" ? `the group ${folder.group}` : "everyone"} write in it`;
  const own = v.swap === "chmod" ? (role === "owner" ? " and can open it with chmod" : `, and ${me} can open the way to it with chmod`) : "";
  if (item === nodes.at(-1)) return `${lets}${own}. Deleting asks for that right, and not for one on the file.`;
  return `${lets}${own}. So ${item.name} in it can be renamed, and another ${item.type === "l" ? "link" : "folder"} put in its place with another file inside.`;
}
