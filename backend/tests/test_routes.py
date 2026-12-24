"""Web routes of Express, Spring and Django: from a small sample of each to its gates and their handlers."""

import pytest
import tree_sitter_language_pack as pack

from app import indexer
from app.parser import parse_file


@pytest.fixture
def grammar():
    """Real grammars, but never the network: CI fetches them before the tests, a machine without them skips."""
    def need(*names):
        for name in names:
            try:
                pack.get_language_cache_only(name)
            except pack.Error:
                pytest.skip(f"The {name} grammar isn't downloaded on this machine")
    return need


def gates(files: dict[str, str]) -> set[tuple[str, str, str | None]]:
    """{(route, the file it is written in, its handler as "path:name:line")}"""
    nodes = [n for path, source in files.items() for n in parse_file(path, source)]
    nodes += indexer.route_nodes(nodes)
    edges = indexer.build_edges(nodes, list(range(len(nodes))))
    leads = {s: nodes[t] for s, t, kind in edges if kind == "handles"}
    where = {i: f"{n.path}:{n.name}:{n.start_line}" for i, n in leads.items()}
    routes = {i: n for i, n in enumerate(nodes) if n.kind == "route"}
    assert {(nodes[s].path, t) for s, t, kind in edges if kind == "contains" and t in routes} == {(n.path, i) for i, n in routes.items()}
    return {(n.name, n.path, where.get(i)) for i, n in routes.items()}


def test_javascript_handler_shapes_are_functions(grammar):
    grammar("javascript")
    source = (
        "const list = async (req, res) => {};\n"
        "exports.show = (req, res) => {};\n"
        "module.exports.old = function (req, res) {};\n"
        "export const create = (req, res) => {};\n"
        "function plain(req, res) {}\n"
        "class C { static async index(req, res) {} }\n"
        "const wrapped = asyncHandler(async (req, res) => {});\n"
        "exports.both = catchAsync(async (_req, res) => {});\n"
        "module.exports = {\n"
        "  edit(req, res) {},\n"
        "  remove: async (req, res) => {},\n"
        "  limit: 5,\n"
        "};\n"
        "const total = [1].reduce((a, b) => a + b);\n"
    )
    found = [(n.name, n.start_line) for n in parse_file("a.js", source) if n.kind == "function"]
    assert found == [
        ("list", 1), ("show", 2), ("old", 3), ("create", 4), ("plain", 5), ("C.index", 6), ("wrapped", 7), ("both", 8),
        ("edit", 10), ("remove", 11),
    ]


EXPRESS = {
    "app.js": (
        'const express = require("express");\n'
        'const users = require("./routes/users");\n'
        'const { health } = require("./controllers/health");\n'
        "const app = express();\n"
        "const admin = express.Router();\n"
        "app.use(express.json());\n"
        'app.use("/api/users", auth, users);\n'
        'app.use("/admin", admin);\n'
        'app.get("/health", health);\n'
        'admin.all("/stats", stats);\n'
        'app.get("/", (req, res) => res.send("hi"));\n'
        'app.get("port");\n'  # a setting, not a route
        'axios.get("/not-a-route", stats);\n'
        "function stats(req, res) {}\n"
    ),
    "routes/users.js": (
        'const router = require("express").Router();\n'
        'const users = require("../controllers/users");\n'
        'const posts = require("../controllers/posts");\n'
        "router.route('/').get(users.list).post(check, asyncHandler(users.create));\n"
        'router.get("/:id/posts", posts.list);\n'
        "module.exports = router;\n"
    ),
    "controllers/users.js": "exports.list = async (req, res) => {};\nexports.create = async (req, res) => {};\n",
    "controllers/posts.js": "exports.list = async (req, res) => {};\n",
    "controllers/health.js": "function health(req, res) {}\nmodule.exports = { health };\n",
}


def test_express_routes_lead_to_their_handlers(grammar):
    grammar("javascript")
    assert gates(EXPRESS) == {
        ("GET /health", "app.js", "controllers/health.js:health:1"),
        ("ANY /admin/stats", "app.js", "app.js:stats:14"),
        ("GET /", "app.js", None),  # written on the spot: the route's own code is the handler
        ("GET /api/users", "routes/users.js", "controllers/users.js:list:1"),
        ("POST /api/users", "routes/users.js", "controllers/users.js:create:2"),
        ("GET /api/users/:id/posts", "routes/users.js", "controllers/posts.js:list:1"),  # not the other `list`
    }


def test_express_in_typescript_with_classes_and_a_given_app(grammar):
    grammar("typescript")
    files = {
        "src/server.ts": (
            'import express, { Application } from "express";\n'
            'import { usersRouter } from "./users.routes.js";\n'
            "const app: Application = express();\n"
            'app.use("/v1", usersRouter);\n'
        ),
        "src/users.routes.ts": (
            'import { Router } from "express";\n'
            'import { UserController } from "./users.controller";\n'
            "export const usersRouter = Router();\n"
            "const controller = new UserController();\n"
            'usersRouter.get("/users", controller.list.bind(controller));\n'
        ),
        "src/users.controller.ts": "export class UserController {\n  async list(req: Request, res: Response) {}\n}\n",
        "src/legacy.ts": 'export default (app) => {\n  app.delete(["/a", "/b"], drop);\n};\nfunction drop(req, res) {}\n',
        "src/page.ts": 'import { router } from "@inertiajs/react";\nrouter.post("/orders", order);\n',
        "src/hono.ts": 'import { Hono } from "hono";\nconst app = new Hono();\napp.get("/x", show);\n',
    }
    assert gates(files) == {
        ("GET /v1/users", "src/users.routes.ts", "src/users.controller.ts:UserController.list:2"),
        ("DELETE /a", "src/legacy.ts", "src/legacy.ts:drop:4"),
        ("DELETE /b", "src/legacy.ts", "src/legacy.ts:drop:4"),
    }


def test_spring_routes_lead_to_their_handlers(grammar):
    grammar("java")
    controller = (
        "package com.acme;\n\n"
        "@RestController\n"
        '@RequestMapping("/api/owners")\n'
        "public class OwnerController {\n"
        "  @GetMapping\n"
        "  public List<Owner> list() { return null; }\n\n"
        '  @GetMapping("/{id}")\n'
        '  public Owner list(@PathVariable("id") int id) { return null; }\n\n'  # an overload: told apart by its line
        "  @Override\n"
        '  @RequestMapping(value = {"/new", "create"}, method = {RequestMethod.POST, RequestMethod.PUT})\n'
        "  public Owner create() { return null; }\n\n"
        '  @org.springframework.web.bind.annotation.DeleteMapping(path = "/{id}", produces = "text/plain")\n'
        "  public void drop() {}\n\n"
        '  @RequestMapping("/any")\n'
        "  public void any() {}\n\n"
        "  @GetMapping(Paths.HIDDEN)\n"  # a constant: its value isn't known
        "  public void hidden() {}\n\n"
        "  public void helper() {}\n"
        "}\n"
    )
    client = '@FeignClient("x")\ninterface Client {\n  @GetMapping("/theirs")\n  String theirs();\n}\n'
    at = "src/OwnerController.java"
    assert gates({at: controller, "src/Client.java": client}) == {
        ("GET /api/owners", at, f"{at}:OwnerController.list:6"),
        ("GET /api/owners/{id}", at, f"{at}:OwnerController.list:9"),
        ("POST /api/owners/new", at, f"{at}:OwnerController.create:12"),
        ("PUT /api/owners/new", at, f"{at}:OwnerController.create:12"),
        ("POST /api/owners/create", at, f"{at}:OwnerController.create:12"),
        ("PUT /api/owners/create", at, f"{at}:OwnerController.create:12"),
        ("DELETE /api/owners/{id}", at, f"{at}:OwnerController.drop:16"),
        ("ANY /api/owners/any", at, f"{at}:OwnerController.any:19"),
    }


DJANGO = {
    "site/urls.py": (
        "from django.contrib import admin\n"
        "from django.urls import include, path, re_path\n"
        "from blog import views as blog_views\n\n"
        "api = [path('ping/', blog_views.ping)]\n"
        "urlpatterns = [\n"
        "    path('admin/', admin.site.urls),\n"
        "    path('blog/', include('blog.urls')),\n"
        "    path('api/', include((api, 'api'))),\n"
        "    path('v2/', include([path('ping/', blog_views.ping)])),\n"
        "]\n"
        "if DEBUG:\n"
        "    urlpatterns += [re_path(r'^debug/$', lambda r: None)]\n"
    ),
    "blog/__init__.py": "",
    "blog/urls.py": (
        "from django.contrib.auth.decorators import login_required\n"
        "from django.urls import path\n"
        "from . import views\n"
        "from .feeds import Latest\n"
        "from os import path as ospath\n\n"
        "HOME = ospath('no/', views.index)\n"
        "urlpatterns = [\n"
        "    path('', views.index, name='index'),\n"
        "    path('<int:pk>/', views.PostDetail.as_view()),\n"
        "    path(route='new/', view=login_required(views.create)),\n"
        "    path('feed/', Latest()),\n"
        "]\n"
    ),
    "blog/views.py": (
        "def index(request): ...\n"
        "def create(request): ...\n"
        "def ping(request): ...\n"
        "class PostDetail:\n    def get(self, request): ...\n"
    ),
    "blog/feeds.py": "class Latest: ...\n",
    "shop/views.py": "def index(request): ...\n",
}


def test_django_urls_lead_to_their_views():
    assert gates(DJANGO) == {
        ("ANY /admin/", "site/urls.py", None),  # Django's own
        ("ANY /api/ping/", "site/urls.py", "blog/views.py:ping:3"),
        ("ANY /v2/ping/", "site/urls.py", "blog/views.py:ping:3"),
        ("ANY /debug/", "site/urls.py", None),
        ("ANY /blog/", "blog/urls.py", "blog/views.py:index:1"),  # not the shop's
        ("ANY /blog/<int:pk>/", "blog/urls.py", "blog/views.py:PostDetail:4"),
        ("ANY /blog/new/", "blog/urls.py", "blog/views.py:create:2"),
        ("ANY /blog/feed/", "blog/urls.py", "blog/feeds.py:Latest:1"),
    }


def test_django_star_import_and_old_style_urls():
    files = {
        "app/urls.py": "from django.conf.urls import url\nfrom .views import *\nurlpatterns = [url(r'^old/$', old)]\n",
        "app/views.py": "def old(request): ...\n",
    }
    assert gates(files) == {("ANY /old/", "app/urls.py", "app/views.py:old:1")}


def test_routers_that_mount_each_other_end():
    files = {
        "a.py": "from django.urls import include, path\nurlpatterns = [path('a/', include('b')), path('x', view)]\n",
        "b.py": "from django.urls import include, path\nurlpatterns = [path('b/', include('a')), path('b1/', include('a'))]\n",
        "root.py": "from django.urls import include, path\nurlpatterns = [path('', include('a'))]\n",
    }
    names = {name for name, *_ in gates(files)}
    assert "ANY /x" in names and len(names) == indexer.MAX_PREFIXES


@pytest.mark.parametrize("path, source, names", [
    ("a.js", 'const app = require("express")();\napp.get("/x", (\napp.use(\nexports. = \nconst {', ["javascript"]),
    ("A.java", '@RequestMapping(\nclass A {\n @GetMapping("/x"\n void', ["java"]),
    ("urls.py", "from django.urls import path, include\nurlpatterns = [path(, path('x', path('y', include(\n", []),
])
def test_broken_code_still_gives_its_file(grammar, path, source, names):
    grammar(*names)
    nodes = parse_file(path, source)
    assert nodes[0].kind == "file"
    indexer.build_edges(nodes + indexer.route_nodes(nodes), list(range(len(nodes + indexer.route_nodes(nodes)))))
