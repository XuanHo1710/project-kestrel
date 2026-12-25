"""Scrape the help center, convert it to Markdown and upload the changes. Runs once and exits."""

import argparse
import logging
import os
import sys
from pathlib import Path

import requests

from kb.store import VectorStore
from kb.sync import sync
from kb.zendesk import fetch_articles


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--force", action="store_true", help="upload every article again, changed or not")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-7s %(message)s", stream=sys.stdout)

    api_key = os.environ.get("API_KEY", "")
    if not api_key:
        logging.error("API_KEY is not set (use the server's INGEST_API_KEY)")
        return 2
    limit = int(os.environ.get("MAX_ARTICLES") or 0)

    try:
        report = sync(
            fetch_articles(
                os.environ.get("HELP_CENTER_URL", "https://support.optisigns.com").rstrip("/"),
                os.environ.get("HELP_CENTER_LOCALE", "en-us"),
                limit,
            ),
            VectorStore(os.environ.get("API_URL", "http://localhost:3000").rstrip("/"), api_key),
            Path(os.environ.get("DOCS_DIR", "docs")),
            complete=not limit,
            force=args.force,
        )
    except requests.RequestException as error:
        logging.error("sync aborted: %s", error)
        return 1
    logging.info("done %s", report)
    return 1 if report.failed else 0


if __name__ == "__main__":
    sys.exit(main())
