from __future__ import annotations

import sys
from pathlib import Path

# Ensure the project root is on sys.path so that
# ``import security_framework`` and ``import run_pipeline`` work
# when pytest is invoked from any directory.
_root = str(Path(__file__).resolve().parent)
if _root not in sys.path:
    sys.path.insert(0, _root)
