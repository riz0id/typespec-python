"""The names a generated client inherits, which a method must not replace, match the runtime.

The generator reads them from ``src/collect/inherited-names.json``, so a change to the runtime that adds or removes a
public member must change that file too.
"""

import json
import pathlib
import unittest

from typespec_python.http import AsyncServiceClient

NAMES = (
    pathlib.Path(__file__).resolve().parents[2]
    / "src"
    / "collect"
    / "inherited-names.json"
)


class TestInheritedNames(unittest.TestCase):
    def setUp(self) -> None:
        self.names: set[str] = set(json.loads(NAMES.read_text()))

    def test_every_name_is_a_member(self) -> None:
        missing = {name for name in self.names if not hasattr(AsyncServiceClient, name)}
        self.assertEqual(missing, set())

    def test_every_public_member_is_listed(self) -> None:
        public = {name for name in dir(AsyncServiceClient) if not name.startswith("_")}
        self.assertEqual(public - self.names, set())

    def test_the_list_has_no_duplicates(self) -> None:
        listed = json.loads(NAMES.read_text())
        self.assertEqual(len(listed), len(set(listed)))
