"""SQLite project store for Docker local mode (SSD v1.1 8, 12.2, 12.5).

Enabled only when DATABASE_URL=sqlite:///... points at a mounted volume.
The hosted free demo leaves it unset: free hosts have ephemeral disks, so
projects live in the browser there.

Projects are stored as whole JSON documents (the same shape the browser
exports), so a project round-trips between browser storage and the server
without loss. Uses the standard-library sqlite3 module; no ORM is needed for
a single document table.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone

SCHEMA = """
CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    document TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
)
"""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class ProjectRepository:
    def __init__(self, path: str):
        self.path = path
        directory = os.path.dirname(path)
        if directory:
            os.makedirs(directory, exist_ok=True)
        self._lock = threading.Lock()
        with self._connect() as db:
            db.execute(SCHEMA)

    @contextmanager
    def _connect(self):
        with self._lock:
            db = sqlite3.connect(self.path)
            try:
                yield db
                db.commit()
            finally:
                db.close()

    def list(self) -> list[dict]:
        with self._connect() as db:
            rows = db.execute("SELECT id, title, created_at, updated_at FROM projects ORDER BY updated_at DESC").fetchall()
        return [{"id": r[0], "title": r[1], "created_at": r[2], "updated_at": r[3]} for r in rows]

    def get(self, project_id: str) -> dict | None:
        with self._connect() as db:
            row = db.execute("SELECT document, created_at, updated_at FROM projects WHERE id = ?", (project_id,)).fetchone()
        if row is None:
            return None
        return {"id": project_id, "document": json.loads(row[0]), "created_at": row[1], "updated_at": row[2]}

    def create(self, document: dict, project_id: str | None = None) -> dict:
        pid = project_id or uuid.uuid4().hex
        t = _now()
        with self._connect() as db:
            db.execute(
                "INSERT INTO projects (id, title, document, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
                (pid, str(document.get("title", ""))[:120], json.dumps(document, ensure_ascii=False), t, t),
            )
        return {"id": pid, "document": document, "created_at": t, "updated_at": t}

    def update(self, project_id: str, document: dict) -> dict | None:
        t = _now()
        with self._connect() as db:
            cur = db.execute(
                "UPDATE projects SET title = ?, document = ?, updated_at = ? WHERE id = ?",
                (str(document.get("title", ""))[:120], json.dumps(document, ensure_ascii=False), t, project_id),
            )
            if cur.rowcount == 0:
                return None
        return self.get(project_id)

    def delete(self, project_id: str) -> bool:
        with self._connect() as db:
            return db.execute("DELETE FROM projects WHERE id = ?", (project_id,)).rowcount > 0
