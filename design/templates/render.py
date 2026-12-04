"""Render start-screen mockups to PNG. Usage: python design/templates/render.py"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parent
OUT = ROOT / "shots"
OUT.mkdir(exist_ok=True)
FILTER = sys.argv[1] if len(sys.argv) > 1 else ""
PAGES = sorted(p for p in ROOT.glob("*.html") if p.name != "index.html" and FILTER in p.name)

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1160, "height": 720}, device_scale_factor=2)
    for theme in ("light", "dark"):
        for src in PAGES:
            suffix = "" if theme == "light" else "-dark"
            page.goto(src.as_uri() + f"?theme={theme}")
            page.wait_for_timeout(1400)
            page.screenshot(path=str(OUT / f"{src.stem}{suffix}.png"))
            print("rendered", src.stem, theme)
    browser.close()
