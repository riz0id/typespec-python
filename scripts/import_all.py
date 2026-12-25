"""Import every module under the working directory, so that a broken import fails the check.

Run from a fixture's `expected/` directory. The generated modules import each other by their dotted
names, so the working directory is put first on the import path.
"""

import importlib
import pathlib
import sys

sys.path.insert(0, ".")

for path in sorted(pathlib.Path(".").rglob("*.py")):
    parts = list(path.with_suffix("").parts)
    if parts[-1] == "__init__":
        parts = parts[:-1]
    importlib.import_module(".".join(parts))
