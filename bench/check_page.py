"""Uses the page in Chromium, on a desk and on a phone, and asks axe-core about it.

python bench/check_page.py [axe.min.js] [--pictures]
"""

from __future__ import annotations

import functools
import pathlib
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import Page, expect, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
CARD = """
  main, footer, .lead { display: none !important }
  header { height: 630px; max-width: none; padding: 0 60px; gap: 40px; grid-template-columns: 1.05fr 1fr } h1 { font-size: 78px }
  .path { font-size: 17px } .path b { font-size: 21px } .folder { padding-bottom: 18px }
"""
WIDE = """w => [...document.querySelectorAll("body *")].filter(e => e.getBoundingClientRect().right > w)
  .map(e => e.outerHTML.slice(0, 120)).slice(-3)"""


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_: object) -> None:
        pass


def use(page: Page, address: str) -> None:
    answer, box, who = page.locator("#answer"), page.locator("#listing"), page.locator(".who")
    page.goto(address)
    expect(answer).to_have_text("Someone cannot change the file, but can replace it.")
    expect(who).to_have_count(3)
    expect(who.nth(1)).to_contain_text("chmod +t /srv/shop")
    expect(page.locator(".folder.open > .path b")).to_have_text("shop")
    page.fill("#who", "uid=33(www-data) gid=33(www-data) groups=33(www-data)")
    expect(who.first.locator("h3")).to_have_text("www-data")
    expect(who.first).to_contain_text("Delete: yes")
    page.get_by_role("button", name="a file in /tmp").click()
    expect(answer).to_have_text("Only its owner can delete or replace it.")
    page.get_by_role("button", name="a folder further up").click()
    expect(page.locator(".folder.open > .path b")).to_have_text("data")
    page.get_by_role("button", name="an owner without rights").click()
    expect(who.first).to_contain_text("chmod")
    box.fill("drwxr-xr-x root root /\n-rw-r--r-- <b>x</b> root <img src=x>")
    expect(page.locator(".file b")).to_have_text("<img src=x>")
    box.fill("hello")
    expect(answer).to_contain_text("This line is not from namei -l")
    box.fill("")
    expect(answer).to_have_text("Paste what namei -l prints for one file.")


def main() -> None:
    server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "site")))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    address = f"http://127.0.0.1:{server.server_port}/"
    axe = [a for a in sys.argv[1:] if a.endswith(".js")]
    with sync_playwright() as play:
        browser = play.chromium.launch()
        for width, height in ((1280, 900), (390, 844), (320, 640)):
            page = browser.new_context(viewport={"width": width, "height": height}, bypass_csp=bool(axe)).new_page()
            said: list[str] = []
            page.on("console", lambda m, said=said: said.append(m.text))
            page.on("pageerror", lambda e, said=said: said.append(str(e)))
            outside: list[str] = []
            page.on("request", lambda r, o=outside: None if r.url.startswith((address, "data:")) else o.append(r.url))
            use(page, address)
            page.goto("about:blank")
            page.goto(address)
            for text in (None, "drwxrwxrwx " + "u" * 40 + " " + "g" * 40 + " /\n-rw-r--r-- a b " + "f" * 90, "x"):
                if text:
                    page.fill("#listing", text)
                wide = page.evaluate(WIDE, width)
                assert page.evaluate("document.documentElement.scrollWidth") <= width, f"wider than {width}: {wide}"
                if axe:
                    page.evaluate(pathlib.Path(axe[0]).read_text("utf-8"))
                    found = page.evaluate("axe.run().then(r => r.violations.map(v => [v.id, v.nodes[0].html]))")
                    assert not found, found
            assert not said, said
            assert not outside, outside
            print(f"{width} x {height}: fine")
        if "--pictures" in sys.argv:
            card = browser.new_context(viewport={"width": 1200, "height": 630}, bypass_csp=True).new_page()
            card.goto(address)
            card.add_style_tag(content=CARD)
            card.evaluate("document.fonts.ready")
            card.screenshot(path=str(ROOT / "site" / "card.png"))
            demo = browser.new_page(viewport={"width": 1280, "height": 1290})
            demo.goto(address)
            demo.evaluate("document.fonts.ready")
            demo.screenshot(path=str(ROOT / "docs" / "demo.png"))
        browser.close()


if __name__ == "__main__":
    main()
