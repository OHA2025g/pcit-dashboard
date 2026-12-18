"""Shared ETL types for sandbox ingest → transform → validate → (optional) promote."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass
class ValidationReport:
    ok: bool
    hard_errors: list[str] = field(default_factory=list)
    soft_issues: list[str] = field(default_factory=list)
    record_count: int = 0
    unit_count: int = 0
    period_count: int = 0

    def summary(self) -> dict[str, Any]:
        return {
            "ok": self.ok,
            "hard_errors": self.hard_errors[:50],
            "soft_issues": self.soft_issues[:50],
            "record_count": self.record_count,
            "unit_count": self.unit_count,
            "period_count": self.period_count,
            "error_count": len(self.hard_errors),
            "issue_count": len(self.soft_issues),
        }

    def short_status(self) -> str:
        if self.ok:
            bits = [f"{self.record_count} records", f"{self.unit_count} units", f"{self.period_count} periods"]
            if self.soft_issues:
                bits.append(f"{len(self.soft_issues)} soft issue(s)")
            return "ok · " + " · ".join(bits)
        first = self.hard_errors[0] if self.hard_errors else "validation failed"
        return f"failed: {first}"[:200]


class Pipeline(Protocol):
    domain: str

    def transform(self, raw_payload: Any) -> dict[str, Any]:
        """Return {domain, periods, types, facts, unit_count, issues, meta}."""
        ...

    def validate(self, facts: list[dict], meta: dict[str, Any] | None = None) -> ValidationReport:
        ...
