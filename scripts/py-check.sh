#!/usr/bin/env bash
# Check the Python runtime in python/ and every golden Python tree: ty, ruff lint and format, and an
# import of every module. The runtime's unit tests run too, and so do the generated tests of a fixture
# that has them. Each fixture's expected/ directory is the working directory, so generated modules can
# import each other by their dotted names. The runtime is on the path of every fixture, since a
# generated HTTP client imports `typespec_python.http`.
set -euo pipefail

# Keep bytecode out of the golden trees; the goldens are compared file by file.
export PYTHONDONTWRITEBYTECODE=1

root="$(cd "$(dirname "$0")/.." && pwd)"
runtime="$root/python"
status=0

# The output needs Python 3.13 for a type parameter default, `class Page[T = str]`.
ty_check() {
  ty check --python-version 3.13 --error-on-warning --no-progress "$@"
}

echo "py: runtime"
(
  cd "$runtime"
  ty_check . || exit 1
  ruff check --no-cache . || exit 1
  ruff format --no-cache --check . || exit 1
  python3 -m unittest discover -s tests || exit 1
) || status=1

for dir in "$root"/test/fixtures/*/; do
  expected="$dir/expected"
  [ -d "$expected" ] || continue
  [ "$(find "$expected" -name '*.py' | wc -l)" -gt 0 ] || continue
  echo "py: $(basename "$dir")"
  (
    # Hand-written packages that the generated code imports, such as the extern-python fixture's.
    paths=("$runtime")
    if [ -d "$dir/external" ]; then
      paths+=("$dir/external")
    fi
    search=()
    for path in "${paths[@]}"; do
      search+=(--extra-search-path "$path")
      export PYTHONPATH="$path${PYTHONPATH:+:$PYTHONPATH}"
    done
    cd "$expected"
    ty_check "${search[@]}" . || exit 1
    ruff check --no-cache . || exit 1
    ruff format --no-cache --check . || exit 1
    python3 "$root/scripts/import_all.py" || exit 1
    # A fixture with an `@opExample` has a test module, whose tests call the generated client.
    if [ -n "$(find . -name 'test_*.py')" ]; then
      python3 -m unittest discover || exit 1
    fi
  ) || status=1
done

exit "$status"
