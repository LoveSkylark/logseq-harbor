#!/usr/bin/env python3
"""Point the web app's local DB sync client at the same origin under /sync.

Run inside the web build on the copied source tree, so the logseq/ checkout is never modified.
Usage: patch-web-source.py <logseq source root>
"""
import pathlib
import sys

root = pathlib.Path(sys.argv[1])
path = root / "src/main/frontend/config.cljs"
text = path.read_text(encoding="utf-8")

replacements = [
    (
        '    "ws://127.0.0.1:8787/sync/%s"\n',
        '    (str (if (= "https:" js/location.protocol) "wss://" "ws://") js/location.host "/sync/%s")\n',
    ),
    (
        '    "http://127.0.0.1:8787"\n',
        '    (str js/location.origin "/sync")\n',
    ),
]

for old, new in replacements:
    count = text.count(old)
    if count != 1:
        sys.exit(f"expected one match for {old.strip()!r} in {path}, found {count}")
    text = text.replace(old, new)

path.write_text(text, encoding="utf-8")
print(f"patched {path}")
