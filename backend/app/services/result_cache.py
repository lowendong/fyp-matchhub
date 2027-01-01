"""A small in-memory store for answers that are slow to calculate again."""
import hashlib
from collections import OrderedDict
from threading import Lock


def input_key(*values) -> str:
    """Turn every input into one short key, so long texts are not kept in memory."""
    return hashlib.sha256(repr(values).encode("utf-8", "surrogatepass")).hexdigest()


class ResultCache:
    """Keep the most recently used answers. It is empty again after a restart."""

    def __init__(self, max_items: int):
        self.max_items = max_items
        self._items = OrderedDict()
        self._lock = Lock()

    def get(self, key):
        with self._lock:
            if key not in self._items:
                return None
            self._items.move_to_end(key)
            return self._items[key]

    def set(self, key, value):
        with self._lock:
            self._items[key] = value
            self._items.move_to_end(key)
            while len(self._items) > self.max_items:
                self._items.popitem(last=False)

    def clear(self):
        with self._lock:
            self._items.clear()
