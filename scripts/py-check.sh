#!/usr/bin/env bash
# Check every golden Python tree: mypy in strict mode, ruff lint and format, and an import of every
# module. Each fixture's expected/ directory is the working directory, so generated modules can import
# each other by their dotted names.
set -euo pipefail

# Keep bytecode out of the golden trees; the goldens are compared file by file.
export PYTHONDONTWRITEBYTECODE=1

root="$(cd "$(dirname "$0")/.." && pwd)"
status=0

for dir in "$root"/test/fixtures/*/; do
  expected="$dir/expected"
  [ -d "$expected" ] || continue
  [ "$(find "$expected" -name '*.py' | wc -l)" -gt 0 ] || continue
  echo "py: $(basename "$dir")"
  (
    # Hand-written packages that the generated code imports, such as the extern-python fixture's.
    if [ -d "$dir/external" ]; then
      export MYPYPATH="$dir/external" PYTHONPATH="$dir/external"
    fi
    cd "$expected"
    mypy --strict --no-incremental --cache-dir=/dev/null . || exit 1
    ruff check --no-cache . || exit 1
    ruff format --no-cache --check . || exit 1
    python3 "$root/scripts/import_all.py" || exit 1
  ) || status=1
done

exit "$status"
