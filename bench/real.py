"""Builds each case on a real disk and lets the kernel answer: the user really opens, deletes and renames.

Reads the cases as JSON from engine.mjs. Has to run as root, because it takes the place of made-up users.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
from collections.abc import Callable
from contextlib import suppress


def number(name: str) -> int:
    return 0 if name == "root" else int(name)


def build(base: str, nodes: list[dict]) -> list[str]:
    """Makes the folders, links and the file. Returns where each of them is."""
    for old in os.listdir(base):
        path = os.path.join(base, old)
        shutil.rmtree(path) if os.path.isdir(path) and not os.path.islink(path) else os.unlink(path)
    here, paths = base, []
    for n in nodes:
        path = os.path.join(here, n["name"])
        paths.append(path)
        if n["type"] == "d":
            os.mkdir(path)
            here = path
        elif n["type"] == "l":
            os.symlink(n["target"], path)
        else:
            with open(path, "w"):
                pass
    for n, path in zip(nodes, paths, strict=True):
        os.chown(path, number(n["owner"]), number(n["group"]), follow_symlinks=False)
        if n["type"] != "l":
            os.chmod(path, n["mode"])
    return paths


def by(who: dict, action: Callable[[], object]) -> bool:
    groups = [number(g) for g in who["groups"]]
    os.setgroups(groups)
    os.setegid(groups[0])
    os.seteuid(number(who["name"]))
    try:
        action()
        return True
    except PermissionError:
        return False
    finally:
        os.seteuid(0)
        os.setegid(0)
        os.setgroups([])


def named(base: str, nodes: list[dict]) -> list[str]:
    """The names a user would type: through the links, if there are any."""
    way, out, skip = base, [], None
    for n in nodes:
        if n["name"] == skip:
            out.append(way)
            skip = None
            continue
        path = os.path.join(way, n["name"])
        out.append(path)
        if n["type"] == "l":
            skip = n["target"]
        way = path
    return out


def ask(base: str, nodes: list[dict], who: dict, own: bool, fix: list[str] | None = None) -> dict:
    def fresh() -> list[str]:
        paths = build(base, nodes)
        for line in fix or []:
            subprocess.run(["sh", "-c", line.replace(" /", f" {base}/")], check=True)
        if own:
            for path, n in zip(paths, nodes, strict=True):
                if n["type"] != "l":
                    with suppress(OSError):
                        by(who, lambda p=path: os.chmod(p, os.stat(p).st_mode & 0o7777 | 0o700))
        return paths

    def swap(path: str) -> None:
        os.rename(path, path + ".old")
        os.close(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY))

    paths = fresh()
    file = named(base, nodes)[-1]
    got = {
        "read": by(who, lambda: os.close(os.open(file, os.O_RDONLY))),
        "change": by(who, lambda: os.close(os.open(file, os.O_WRONLY))),
        "delete": by(who, lambda: os.unlink(paths[-1])),
        "swap": False,
    }
    for i in range(len(nodes)):
        paths = fresh()
        if by(who, lambda p=paths[i]: swap(p)):
            got["swap"] = True
            break
    return got


def main() -> None:
    base = tempfile.mkdtemp(prefix="notlocked-")
    os.chmod(base, 0o755)
    out = []
    try:
        for case in json.load(sys.stdin):
            nodes, who = case["nodes"], case["who"]
            now, later = ask(base, nodes, who, False), ask(base, nodes, who, True)
            answer = {k: "yes" if now[k] else "chmod" if later[k] else "no" for k in now}
            if answer["swap"] != "no" and case["fix"] is not None:
                answer["after"] = "yes" if ask(base, nodes, who, True, case["fix"])["swap"] else "no"
            out.append(answer)
    finally:
        shutil.rmtree(base)
    print(json.dumps(out))


if __name__ == "__main__":
    main()
