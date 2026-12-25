"""Read public articles from a Zendesk help center."""

from collections.abc import Iterator
from dataclasses import dataclass
from urllib.parse import urlsplit

import requests
from requests.adapters import HTTPAdapter
from urllib3.util import Retry

from .markdown import html_to_markdown


@dataclass(frozen=True)
class Article:
    id: str
    title: str
    url: str
    updated_at: str
    markdown: str

    @property
    def filename(self) -> str:
        # ".../articles/123-How-to-X" -> "123-how-to-x.md". The id keeps names unique.
        return urlsplit(self.url).path.rstrip("/").rsplit("/", 1)[-1].lower() + ".md"


def http_session() -> requests.Session:
    """Waits and retries on rate limits (honouring Retry-After) and on server errors."""
    session = requests.Session()
    retry = Retry(
        total=5,
        backoff_factor=1,
        status_forcelist=(429, 500, 502, 503, 504),
        allowed_methods=("GET", "PUT", "DELETE"),
    )
    session.mount("https://", HTTPAdapter(max_retries=retry))
    session.mount("http://", HTTPAdapter(max_retries=retry))
    return session


def fetch_articles(base_url: str, locale: str, limit: int = 0) -> Iterator[Article]:
    """Yield published articles. limit=0 means all of them."""
    session = http_session()
    url: str | None = f"{base_url}/api/v2/help_center/{locale}/articles.json?per_page=100&sort_by=created_at&sort_order=asc"
    seen: set[str] = set()
    while url:
        response = session.get(url, timeout=30)
        response.raise_for_status()
        page = response.json()
        for raw in page["articles"]:
            article_id = str(raw["id"])
            # An article can shift onto the next page while we are reading.
            if raw.get("draft") or not raw.get("body") or article_id in seen:
                continue
            seen.add(article_id)
            yield to_article(raw)
            if limit and len(seen) >= limit:
                return
        url = page.get("next_page")


def to_article(raw: dict) -> Article:
    title = " ".join(raw["title"].split())
    url = raw["html_url"]
    # updated_at stays out of the file: Zendesk bumps it for votes and settings, and the
    # file's hash must change only when its text does.
    markdown = f"---\ntitle: {_yaml(title)}\nurl: {url}\n---\n\n# {title}\n\n{html_to_markdown(raw['body'])}"
    return Article(str(raw["id"]), title, url, raw["updated_at"], markdown)


def _yaml(text: str) -> str:
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'
