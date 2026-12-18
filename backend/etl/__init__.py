"""Sandbox ETL pipelines (domain-specific transform + validate)."""

try:
    from etl.registry import get_pipeline, registered_domains
except ImportError:  # pragma: no cover
    from backend.etl.registry import get_pipeline, registered_domains

__all__ = ["get_pipeline", "registered_domains"]
