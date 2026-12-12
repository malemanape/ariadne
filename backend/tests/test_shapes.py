import json

from app import indexer
from app.parser import parse_file


def sections(path, source):
    return [(n.name, n.start_line, n.end_line) for n in parse_file(path, source) if n.kind == "section"]


def test_json_top_level_keys_with_their_lines():
    source = '{\n  "name": "x",\n  "scripts": {\n    "build": "a:b \\" }"\n  },\n  "deps": ["q"]\n}\n'
    assert sections("package.json", source) == [("name", 2, 2), ("scripts", 3, 5), ("deps", 6, 7)]
    assert sections("list.json", '[{"a": 1}]') == []  # a top-level array has no keys


def test_yaml_and_toml_top_level_keys():
    yaml = "# ci\nname: app\non:\n  push:\n    branches: [main]\n\"jobs\":\n  build: 1\n"
    assert sections(".github/workflows/ci.yml", yaml) == [("name", 2, 2), ("on", 3, 5), ("jobs", 6, 7)]
    toml = 'title = "x"\n[tool.ruff]\nline-length = 1\n[[bin]]\nname = "a"\n'
    assert sections("pyproject.toml", toml) == [("title", 1, 1), ("tool.ruff", 2, 3), ("bin", 4, 5)]


def test_notebook_cells_become_floors_of_a_percent_script():
    nb = {"cells": [
        {"cell_type": "markdown", "source": ["# Load data\n", "Read it."]},
        {"cell_type": "code", "source": "import pandas as pd\ndf = pd.read_csv('x')", "outputs": [{"text": "huge"}]},
    ]}
    file_node, *cells = parse_file("analysis.ipynb", json.dumps(nb))
    assert [(c.name, c.start_line, c.end_line) for c in cells] == [("Load data", 1, 3), ("Cell 2 · code", 5, 7)]
    assert file_node.code.splitlines()[4:7] == ["# %% Cell 2 · code", "import pandas as pd", "df = pd.read_csv('x')"]
    assert "huge" not in file_node.code  # outputs are left out
    assert [n.kind for n in parse_file("broken.ipynb", "{not json")] == ["file"]


def test_binaries_are_sealed_markers_that_docs_can_embed():
    files = {"README.md": "# Intro\n![logo](img/logo.png)\n", "img/logo.png": ""}
    nodes = [n for path, src in files.items() for n in parse_file(path, src)]
    marker = next(n for n in nodes if n.path == "img/logo.png")
    assert (marker.kind, marker.code) == ("file", "")
    edges = indexer.build_edges(nodes, [f"{n.kind}:{n.name}" for n in nodes])
    assert ("section:Intro", "file:img/logo.png", "embeds") in edges
