"""Flat-file JSON store with atomic writes and cache-age queries."""

from __future__ import annotations

import json
import os
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, TypeVar

from pydantic import BaseModel

M = TypeVar("M", bound=BaseModel)


class JsonStore:
    """A directory of JSON files addressed by relative path: reads, atomic writes, pydantic model round trips and file-age queries."""
    def __init__(self, root: Path | str) -> None:
        """Root the store at a directory."""
        self.root = Path(root)

    def path(self, rel: str) -> Path:
        """Absolute path of a store-relative file."""
        return self.root / rel

    def exists(self, rel: str) -> bool:
        """Whether the file exists."""
        return self.path(rel).is_file()

    def modified_at(self, rel: str) -> datetime | None:
        """The file's modification time (UTC), or None when it doesn't exist."""
        p = self.path(rel)
        if not p.is_file():
            return None
        return datetime.fromtimestamp(p.stat().st_mtime, tz=timezone.utc)

    def age(self, rel: str, now: datetime | None = None) -> timedelta | None:
        """How old the file is (relative to `now`, default the current time), or None when it doesn't exist."""
        modified = self.modified_at(rel)
        if modified is None:
            return None
        return (now or datetime.now(timezone.utc)) - modified

    def read_json(self, rel: str) -> Any:
        """Read and parse a JSON file."""
        with self.path(rel).open("r", encoding="utf-8") as fh:
            return json.load(fh)

    def write_json(self, rel: str, data: Any, indent: int | None = 2) -> Path:
        """Write JSON atomically: dump to a temp file beside the target, then replace the target, so a reader never sees a half-written file. The temp file is removed on failure."""
        target = self.path(rel)
        target.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(prefix=target.name + ".", suffix=".tmp", dir=target.parent)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(data, fh, ensure_ascii=False, indent=indent)
            _replace(tmp_name, target)
        except BaseException:
            try:
                os.unlink(tmp_name)
            except OSError:
                pass
            raise
        return target

    def read_model(self, rel: str, model_cls: type[M]) -> M:
        """Read a JSON file and validate it as `model_cls`."""
        return model_cls.model_validate(self.read_json(rel))

    def read_model_or_none(self, rel: str, model_cls: type[M]) -> M | None:
        """Like read_model, but None when the file doesn't exist."""
        if not self.exists(rel):
            return None
        return self.read_model(rel, model_cls)

    def write_model(self, rel: str, model: BaseModel, indent: int | None = 2) -> Path:
        """Write a pydantic model as JSON."""
        return self.write_json(rel, model.model_dump(mode="json"), indent=indent)

def _replace(src: str, dst: Path, attempts: int = 10, wait_s: float = 0.05) -> None:
    """os.replace, retried briefly: on Windows it fails with 'Access is denied' while another process (an antivirus
    scan, a second server reading the same data folder) has the target open for a moment."""
    for i in range(attempts):
        try:
            os.replace(src, dst)
            return
        except PermissionError:
            if i == attempts - 1:
                raise
            time.sleep(wait_s * (i + 1))
