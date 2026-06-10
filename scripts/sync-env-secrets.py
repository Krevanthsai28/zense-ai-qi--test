#!/usr/bin/env python3
"""
Mirror selected key=value lines from one .env file into another.

Used by install.sh (first-time provisioning) and deploy.sh (incremental
bootstrap when a new agent lands on a VM provisioned before this helper
existed) to keep an agent's .env in sync with backend/.env for shared
secrets like DATABASE_URL and ENCRYPTION_KEY.

The target file must already exist (typically copied from .env.example
just before this runs). Keys not present in the source are silently
skipped — better to leave the target's placeholder than to clobber it
with an empty string.

Usage:
    sync-env-secrets.py <target_env> <source_env> KEY [KEY ...]
"""
import re
import sys
from pathlib import Path


def read_kv(text: str, key: str) -> str | None:
    m = re.search(rf'^{re.escape(key)}\s*=\s*"?([^"\n]*)"?', text, re.MULTILINE)
    return m.group(1) if m else None


def replace_kv(text: str, key: str, value: str) -> str:
    pattern = re.compile(rf'^{re.escape(key)}\s*=.*$', re.MULTILINE)
    if pattern.search(text):
        return pattern.sub(f'{key}="{value}"', text, count=1)
    return text + f'\n{key}="{value}"\n'


def main() -> int:
    if len(sys.argv) < 4:
        print("usage: sync-env-secrets.py <target_env> <source_env> KEY [KEY ...]", file=sys.stderr)
        return 2

    target = Path(sys.argv[1])
    source = Path(sys.argv[2])
    keys = sys.argv[3:]

    if not target.is_file():
        print(f"target .env not found: {target}", file=sys.stderr)
        return 1
    if not source.is_file():
        print(f"source .env not found: {source}", file=sys.stderr)
        return 1

    target_text = target.read_text()
    source_text = source.read_text()

    written = []
    for key in keys:
        value = read_kv(source_text, key)
        if value is None:
            print(f"  skipped {key} (not set in {source.name})", file=sys.stderr)
            continue
        target_text = replace_kv(target_text, key, value)
        written.append(key)

    target.write_text(target_text)
    print(f"  synced {', '.join(written) or '(nothing)'} -> {target}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
