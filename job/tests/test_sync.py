import hashlib

import requests

from kb.sync import sync
from kb.zendesk import Article


def article(id: str, text: str = "hello") -> Article:
    return Article(id, f"Title {id}", f"https://h/hc/articles/{id}-t", "2026-01-01T00:00:00Z", text)


class FakeStore:
    def __init__(self, articles=(), broken=()):
        self.docs = {a.id: hashlib.sha256(a.markdown.encode()).hexdigest() for a in articles}
        self.broken = broken
        self.uploads: list[str] = []

    def hashes(self):
        return dict(self.docs)

    def upload(self, a):
        if a.id in self.broken:
            raise requests.ConnectionError("down")
        self.uploads.append(a.id)
        self.docs[a.id] = hashlib.sha256(a.markdown.encode()).hexdigest()
        return {"chunks": 2, "embedded": 2}

    def delete(self, id):
        del self.docs[id]


def test_uploads_only_the_delta(tmp_path):
    store = FakeStore([article("1"), article("2"), article("3")])
    report = sync([article("1"), article("2", "changed"), article("4")], store, tmp_path, complete=True)
    assert store.uploads == ["2", "4"]
    assert (report.added, report.updated, report.skipped, report.removed) == (1, 1, 1, 1)
    assert (report.files_embedded, report.chunks_embedded) == (2, 4)
    assert (tmp_path / "4-t.md").read_text() == "hello"


def test_partial_crawl_never_removes(tmp_path):
    store = FakeStore([article("1"), article("2")])
    assert sync([article("1")], store, tmp_path, complete=False).removed == 0


def test_suspiciously_small_crawl_never_removes(tmp_path):
    store = FakeStore([article(str(i)) for i in range(30)])
    assert sync([article("1")], store, tmp_path, complete=True).removed == 0


def test_document_without_embeddings_is_uploaded_again(tmp_path):
    store = FakeStore()
    store.docs["1"] = None
    assert sync([article("1")], store, tmp_path, complete=True).updated == 1


def test_one_failure_does_not_stop_the_rest(tmp_path):
    store = FakeStore(broken=("1",))
    report = sync([article("1"), article("2")], store, tmp_path, complete=True)
    assert (report.failed, report.added) == (1, 1)
