"""Client for the vector store API served by the NestJS app."""

from urllib.parse import quote

from .zendesk import Article, http_session


class VectorStore:
    def __init__(self, api_url: str, api_key: str):
        self._url = f"{api_url}/api/kb/documents"
        self._http = http_session()
        self._http.headers["Authorization"] = f"Bearer {api_key}"

    def hashes(self) -> dict[str, str | None]:
        """Stored article id -> sha256 of its Markdown (None if it must be uploaded again)."""
        response = self._http.get(self._url, timeout=30)
        response.raise_for_status()
        return {d["externalId"]: d["contentHash"] for d in response.json()}

    def upload(self, article: Article) -> dict:
        response = self._http.put(
            f"{self._url}/{quote(article.id, safe='')}",
            json={
                "title": article.title,
                "url": article.url,
                "markdown": article.markdown,
                "sourceUpdatedAt": article.updated_at,
            },
            timeout=300,  # Embedding a long article on a small CPU takes a while.
        )
        response.raise_for_status()
        return response.json()

    def delete(self, article_id: str) -> None:
        self._http.delete(f"{self._url}/{quote(article_id, safe='')}", timeout=30).raise_for_status()
