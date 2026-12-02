"""A stand-in for ``modal``: enough of it to define ``modal_app`` and to run
its functions here, in this process. Nothing is contacted, and ``modal`` need
not be installed.

It records how the app is defined (the image's steps, each function's options)
and what happens (``EVENTS``). Arguments, results and exceptions are pickled
and back, as they travel on Modal. A function's read-only Volume is a folder
it cannot write to.
"""

import contextlib
import os
import pickle
from types import SimpleNamespace

__version__ = "1.6.2"
LOCAL = True
EVENTS: list = []


def is_local() -> bool:
    return LOCAL


class NotFoundError(Exception):
    pass


exception = SimpleNamespace(NotFoundError=NotFoundError)


def _travel(value):
    return pickle.loads(pickle.dumps(value))


class Image:
    """The steps it was built in: ``(method, arguments, options)``."""

    def __init__(self, steps=()):
        self.steps = tuple(steps)

    @classmethod
    def debian_slim(cls, **options):
        return cls([("debian_slim", (), options)])

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        return lambda *args, **options: Image(
            (*self.steps, (name, args, options))
        )


class Volume:
    def __init__(self, name, read_only=False):
        self.name, self.read_only = name, read_only

    @classmethod
    def from_name(cls, name, create_if_missing=False):
        assert create_if_missing
        return cls(name)

    def with_mount_options(self, *, read_only):
        return Volume(self.name, read_only)

    def commit(self):
        EVENTS.append(("commit", self.name))


class Secret:
    def __init__(self, name, required_keys):
        self.name, self.required_keys = name, required_keys

    @classmethod
    def from_name(cls, name, required_keys=()):
        return cls(name, list(required_keys))


class Function:
    def __init__(self, app, raw, options):
        self.app, self.raw, self.options = app, raw, options

    def remote(self, *args):
        assert self.app.running, "called outside app.run()"
        EVENTS.append(("remote", self.raw.__name__, args))
        for path, volume in self.options.get("volumes", {}).items():
            if os.path.isdir(path):
                os.chmod(path, 0o555 if volume.read_only else 0o755)
        return _travel(self.raw(*_travel(args)))

    def map(self, arguments, *, order_outputs, return_exceptions):
        assert order_outputs is True and return_exceptions is True
        for argument in list(arguments):
            try:
                value = self.remote(argument)
            except Exception as error:
                value = _travel(error)
            yield value


class App:
    def __init__(self, name, *, image, include_source, tags=None):
        self.name, self.image = name, image
        self.include_source = include_source
        self.tags = tags
        self.functions, self.running = {}, False

    def function(self, **options):
        def register(raw):
            self.functions[raw.__name__] = Function(self, raw, options)
            return self.functions[raw.__name__]

        return register

    @contextlib.contextmanager
    def run(self):
        EVENTS.append(("start", self.name))
        self.running = True
        try:
            yield self
        except KeyboardInterrupt:
            pass  # modal 1.6.2 swallows it too
        finally:
            self.running = False
            EVENTS.append(("stop", self.name))

    def get_dashboard_url(self):
        return "https://modal.com/id/ap-invented"


@contextlib.contextmanager
def enable_output():
    EVENTS.append(("output",))
    yield
