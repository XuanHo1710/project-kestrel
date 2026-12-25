"""Compare what was scraped with what is stored, and upload only the difference."""

import hashlib
import logging
from collections.abc import Iterable
from dataclasses import asdict, dataclass
from pathlib import Path

import requests

from .store import VectorStore
from .zendesk import Article

log = logging.getLogger("sync")

# A crawl that lost this share of the library is a broken crawl, not a clean-up.
MAX_REMOVED_SHARE = 0.2


@dataclass
class Report:
    scraped: int = 0
    added: int = 0
    updated: int = 0
    skipped: int = 0
    removed: int = 0
    failed: int = 0
    files_embedded: int = 0
    chunks_embedded: int = 0

    def __str__(self) -> str:
        return " ".join(f"{k}={v}" for k, v in asdict(self).items())


def sync(articles: Iterable[Article], store: VectorStore, docs_dir: Path, complete: bool, force: bool = False) -> Report:
    """complete=True says `articles` is the whole help center, so missing ones may be removed."""
    docs_dir.mkdir(parents=True, exist_ok=True)
    stored = store.hashes()
    report = Report()
    seen: set[str] = set()

    for article in articles:
        seen.add(article.id)
        report.scraped += 1
        data = article.markdown.encode()
        (docs_dir / article.filename).write_bytes(data)

        is_new = article.id not in stored
        if not force and not is_new and stored[article.id] == hashlib.sha256(data).hexdigest():
            report.skipped += 1
            continue
        try:
            result = store.upload(article)
        except requests.RequestException as error:
            # One bad article must not cost the others their update.
            report.failed += 1
            log.error("failed   %s: %s", article.filename, error)
            continue
        report.added += is_new
        report.updated += not is_new
        report.files_embedded += result["embedded"] > 0
        report.chunks_embedded += result["embedded"]
        log.info("%-8s %s (%d chunks)", "added" if is_new else "updated", article.filename, result["chunks"])

    if complete:
        _remove_missing(store, set(stored) - seen, len(stored), report)
    return report


def _remove_missing(store: VectorStore, gone: set[str], total: int, report: Report) -> None:
    if len(gone) > max(3, total * MAX_REMOVED_SHARE):
        log.warning("%d of %d articles are missing from the crawl; not removing them", len(gone), total)
        return
    for article_id in sorted(gone):
        try:
            store.delete(article_id)
            report.removed += 1
            log.info("removed  %s", article_id)
        except requests.RequestException as error:
            report.failed += 1
            log.error("failed   removing %s: %s", article_id, error)
