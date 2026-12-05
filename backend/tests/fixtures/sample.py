import os
import os.path as osp, json
from collections import OrderedDict
from . import utils
from ..core.models import User
from __future__ import annotations


def top():
    import re  # local import still counts

    def nested():
        pass

    return nested


@decorator
@other(1)
class Greeter(Base):
    greeting = "hi"

    def __init__(self, name):
        self.name = name

    @property
    def greet(self):
        return f"{self.greeting} {self.name}"

    class Inner:
        def deep(self):
            pass


async def fetch(url):
    from os import path
    return url


if True:
    def conditional():
        pass
