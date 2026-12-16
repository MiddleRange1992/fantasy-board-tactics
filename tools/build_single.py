#!/usr/bin/env python3
"""index.html + css + js を1ファイル版 dist/index.html に束ねる（そのまま開いて遊べる版）。"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

def main():
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "css" / "style.css").read_text(encoding="utf-8")
    html = html.replace(
        '<link rel="stylesheet" href="css/style.css">',
        "<style>\n" + css + "\n</style>",
    )
    for src in ["js/data.js", "js/engine.js", "js/ui.js"]:
        code = (ROOT / src).read_text(encoding="utf-8")
        html = html.replace(
            f'<script src="{src}"></script>',
            "<script>\n" + code + "\n</script>",
        )
    out = ROOT / "dist" / "index.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(html, encoding="utf-8")
    print(f"built {out} ({out.stat().st_size} bytes)")

if __name__ == "__main__":
    main()
