from kb.markdown import html_to_markdown
from kb.zendesk import to_article


def test_callout_table_becomes_a_quote():
    md = html_to_markdown(
        '<figure class="wysiwyg-table"><table><tbody>'
        '<tr><td><p class="wysiwyg-text-align-center"><strong>NOTE</strong></p></td></tr>'
        "<tr><td>Restart the <strong>player</strong>.</td></tr></tbody></table></figure>"
    )
    assert md == "> **NOTE**\n>\n> Restart the **player**.\n"


def test_data_table_stays_a_table():
    md = html_to_markdown("<table><tr><th>Plan</th><th>Screens</th></tr><tr><td>Free</td><td>3</td></tr></table>")
    assert "| Plan | Screens |" in md and "| Free | 3 |" in md


def test_in_page_links_follow_the_heading():
    md = html_to_markdown(
        '<ul><li><a href="#set">Set up</a></li><li><a href="#h_2">More</a></li></ul>'
        '<p><a name="set"></a></p><h2 id="h_1"><span style="color:#434343">Set up, fast!</span></h2><p>x</p>'
        '<h2 id="h_2">Set up, fast!</h2>'
    )
    assert "- [Set up](#set-up-fast)" in md
    assert "- [More](#set-up-fast-1)" in md
    assert "\n## Set up, fast!\n" in md


def test_relative_links_images_and_code_are_kept():
    md = html_to_markdown(
        '<p>See <a href="/hc/en-us/articles/1-A">this</a> <img src="/i.png" alt="Menu"></p>'
        '<pre><code class="language-html">&lt;b&gt;\n\n\n  &lt;/b&gt;</code></pre>'
    )
    assert "[this](/hc/en-us/articles/1-A)" in md and "![Menu](/i.png)" in md
    assert "```html\n<b>\n\n\n  </b>\n```" in md


def test_junk_and_spacers_are_removed():
    md = html_to_markdown("<nav>Home</nav><script>x()</script><p>&nbsp;</p><h2> </h2><p>one<span> </span>two</p><!-- c -->")
    assert md == "one two\n"


def test_embedded_video_becomes_a_link():
    md = html_to_markdown('<p><iframe src="//www.youtube.com/embed/x"></iframe></p>')
    assert md == "[Embedded video](https://www.youtube.com/embed/x)\n"


def test_file_has_front_matter_but_no_update_time():
    article = to_article(
        {"id": 1, "title": 'A "B"', "html_url": "https://h/hc/en-us/articles/1-A-B", "updated_at": "2026-01-01T00:00:00Z", "body": "<p>x</p>"}
    )
    assert article.filename == "1-a-b.md"
    assert article.markdown == '---\ntitle: "A \\"B\\""\nurl: https://h/hc/en-us/articles/1-A-B\n---\n\n# A "B"\n\nx\n'
