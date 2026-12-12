from app import indexer
from app.parser import parse_file

DOC = """---
name: signing
description: how to sign
---
Intro with a [guide](guide.md).

# Install
Run `pip install x`.

## From source
See [setup](../setup.py#L3), ![logo](img/logo.png) and `Signer.sign`.

```python
# not a heading [nor](a_link.md)
```

Usage
-----
Call `sign()` or read [the site](https://example.com).
"""


def test_headings_become_nested_sections_with_their_own_text():
    file_node, *sections = parse_file("docs/README.md", DOC)
    assert file_node.kind == "file" and file_node.refs == [("links", "guide.md")]
    assert [(s.kind, s.name, s.start_line, s.end_line) for s in sections] == [
        ("section", "Install", 7, 9),
        ("section", "Install › From source", 10, 16),
        ("section", "Install › Usage", 17, 19),  # setext "---" is level 2
    ]
    assert sections[0].code == "# Install\nRun `pip install x`.\n"


def test_refs_skip_fenced_code_and_keep_links_images_and_mentions():
    *_, source, usage = parse_file("docs/README.md", DOC)
    assert source.refs == [("links", "../setup.py#L3"), ("embeds", "img/logo.png"), ("mentions", "Signer.sign")]
    assert usage.refs == [("links", "https://example.com"), ("mentions", "sign()")]


def test_frontmatter_is_not_a_heading():
    assert parse_file("SKILL.md", DOC)[1].name == "Install"


def test_refs_become_edges_to_repo_files_and_symbols():
    files = {"docs/README.md": DOC, "docs/guide.md": "# Guide\n", "setup.py": "class Signer:\n    def sign(self): ...\n"}
    nodes = [n for path, src in files.items() for n in parse_file(path, src)]
    edges = indexer.build_edges(nodes, [f"{n.kind}:{n.name}" for n in nodes])
    assert ("file:docs/README.md", "file:docs/guide.md", "links") in edges
    assert ("section:Install › From source", "file:setup.py", "links") in edges
    assert ("section:Install › From source", "function:Signer.sign", "mentions") in edges
    assert ("section:Install › Usage", "function:Signer.sign", "mentions") in edges  # `sign()`: unique last part
    assert ("section:Install", "section:Install › From source", "contains") in edges
    assert ("file:docs/README.md", "section:Install", "contains") in edges
    assert not any(k == "embeds" for *_, k in edges)  # img/logo.png isn't a repo text file
    assert not any("pip install" in t for _, t, _ in edges)
