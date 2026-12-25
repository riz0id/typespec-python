from __future__ import annotations

import dataclasses

__all__ = []


@dataclasses.dataclass(frozen=True, kw_only=True)
class Secret:
    code: str
