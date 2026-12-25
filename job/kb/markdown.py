"""Turn a Zendesk article body (HTML) into clean Markdown."""

import re

from bs4 import BeautifulSoup, Comment, NavigableString, Tag
from markdownify import ASTERISK, ATX, MarkdownConverter

JUNK_TAGS = ["script", "style", "noscript", "nav", "header", "footer", "aside", "form", "button", "svg"]
CALLOUT_LABELS = {"note", "tip", "important", "warning", "caution", "info", "pro tip"}


class _Converter(MarkdownConverter):
    """markdownify, plus the language of code blocks and links for embedded videos."""

    def convert_iframe(self, el, text, parent_tags):
        src = el.get("src", "")
        return f"\n\n[{el.get('title') or 'Embedded video'}]({_with_scheme(src)})\n\n" if src else ""

    def convert_video(self, el, text, parent_tags):
        source = el.get("src") or (el.source.get("src") if el.source else "")
        return f"\n\n[Video]({_with_scheme(source)})\n\n" if source else ""


def _with_scheme(url: str) -> str:
    return f"https:{url}" if url.startswith("//") else url


def _code_language(el: Tag) -> str:
    classes = [c for node in (el, el.code) if node for c in node.get("class", [])]
    return next((c.split("-", 1)[1] for c in classes if c.startswith("language-")), "")


def html_to_markdown(html: str) -> str:
    soup = BeautifulSoup(html or "", "html.parser")
    for node in soup.find_all(JUNK_TAGS):
        node.decompose()
    for comment in soup.find_all(string=lambda s: isinstance(s, Comment)):
        comment.extract()

    _relink_anchors(soup)
    _unwrap_layout_tables(soup)
    _drop_empty(soup)

    text = _Converter(
        heading_style=ATX,
        bullets="-",
        strong_em_symbol=ASTERISK,
        escape_underscores=False,
        escape_asterisks=False,
        table_infer_header=True,
        code_language_callback=_code_language,
    ).convert_soup(soup)
    return _tidy(text)


def slugify(text: str) -> str:
    """The id that GitHub, and most Markdown viewers, give a heading."""
    return re.sub(r"\s+", "-", re.sub(r"[^\w\s-]", "", text.strip().lower()))


def _relink_anchors(soup: BeautifulSoup) -> None:
    """
    Zendesk marks sections with <a name="x"> or <h2 id="x">, and neither survives in Markdown.
    Point "#x" links at the slug of the heading they lead to, so in-page links keep working.
    """
    targets: dict[str, str] = {}
    used: dict[str, int] = {}
    waiting: list[str] = []
    for el in soup.find_all(True):
        names = [n for n in (el.get("id"), el.get("name") if el.name == "a" else None) if n]
        if re.fullmatch(r"h[1-6]", el.name):
            text = el.get_text(" ", strip=True)
            if not text:
                continue
            slug = slugify(text)
            count = used.get(slug, 0)
            used[slug] = count + 1
            if count:
                slug = f"{slug}-{count}"
            inner = [a["name"] for a in el.find_all("a", attrs={"name": True})]
            for name in [*waiting, *names, *inner]:
                targets.setdefault(name, slug)
            waiting = []
        elif el.name == "a" and names and not el.get("href"):
            waiting += names
    for link in soup.find_all("a", href=re.compile(r"^#")):
        slug = targets.get(link["href"][1:])
        if slug:
            link["href"] = f"#{slug}"


def _unwrap_layout_tables(soup: BeautifulSoup) -> None:
    """One-column tables are boxes, not data: write them as blockquotes."""
    # Innermost first, so a table inside a box is settled before the box.
    for table in reversed(soup.find_all("table")):
        rows = [r for r in table.find_all("tr") if r.find_parent("table") is table]
        cells = [r.find_all(["td", "th"], recursive=False) for r in rows]
        if not cells or any(len(c) != 1 for c in cells):
            continue
        quote = soup.new_tag("blockquote")
        for (cell,) in cells:
            label = cell.get_text(" ", strip=True).rstrip(":")
            if label.lower() in CALLOUT_LABELS:
                paragraph, strong = soup.new_tag("p"), soup.new_tag("strong")
                strong.string = label.upper()
                paragraph.append(strong)
                quote.append(paragraph)
            else:
                for child in list(cell.contents):
                    quote.append(child.extract())
        figure = table.find_parent("figure")
        (figure if figure and "wysiwyg-table" in figure.get("class", []) else table).replace_with(quote)


def _drop_empty(soup: BeautifulSoup) -> None:
    """Remove spacer paragraphs and anchors. Deepest first, so emptied parents go too."""
    for el in reversed(soup.find_all(["a", "p", "div", "span", "strong", "em", "b", "i", "li", "h1", "h2", "h3", "h4", "h5", "h6"])):
        if not el.get_text(strip=True) and not el.find(["img", "iframe", "video", "br", "hr", "table"]):
            if el.find_parent("pre"):
                continue
            # "one<span> </span>two" must keep its space.
            if el.name in ("span", "strong", "em", "b", "i") and el.get_text():
                el.replace_with(NavigableString(" "))
            else:
                el.decompose()


def _tidy(text: str) -> str:
    out: list[str] = []
    in_code = False
    for line in text.replace("\u200b", "").replace("\ufeff", "").split("\n"):
        if line.lstrip().startswith("```"):
            in_code = not in_code
        if not in_code:
            # Keep Markdown's indentation, drop non-breaking spaces and trailing blanks.
            line = line.replace("\u00a0", " ").rstrip()
            if not line and out and not out[-1]:
                continue
        out.append(line)
    return "\n".join(out).strip() + "\n"
