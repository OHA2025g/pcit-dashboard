"""Domain → ETL pipeline registry. Domains without a pipeline use legacy direct sync."""

from __future__ import annotations

from typing import Optional

try:
    from etl.base import Pipeline
    from etl.emergency112 import Emergency112Pipeline
    from etl.hsp import HspPipeline
except ImportError:  # pragma: no cover
    from backend.etl.base import Pipeline
    from backend.etl.emergency112 import Emergency112Pipeline
    from backend.etl.hsp import HspPipeline

_PIPELINES: dict[str, Pipeline] = {
    Emergency112Pipeline.domain: Emergency112Pipeline(),
    HspPipeline.domain: HspPipeline(),
}


def get_pipeline(domain: str) -> Optional[Pipeline]:
    return _PIPELINES.get(domain)


def registered_domains() -> list[str]:
    return sorted(_PIPELINES.keys())
