#!/usr/bin/env python3
"""index.html + css + js を1ファイル版 dist/index.html に束ねる（そのまま開いて遊べる版）。"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

def main():
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "css" / "style.css").read_text(encoding="utf-8")
    html = re.sub(
        r'<link rel="stylesheet" href="css/style\.css[^"]*">',
        "<style>\n" + css + "\n</style>",
        html,
    )
    for src in ["js/data.js", "js/engine.js", "js/ui.js"]:
        code = (ROOT / src).read_text(encoding="utf-8")
        html = re.sub(
            r'<script src="' + re.escape(src) + r'[^"]*"></script>',
            lambda m, code=code: "<script>\n" + code + "\n</script>",
            html,
        )
    out = ROOT / "dist" / "index.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(html, encoding="utf-8")
    print(f"built {out} ({out.stat().st_size} bytes)")

if __name__ == "__main__":
    main()
