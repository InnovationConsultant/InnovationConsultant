"""Local storage. Everything lives in data/, which git ignores."""
import json
import os
from datetime import datetime, timezone
from pathlib import Path


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Store:
    def __init__(self, root=None):
        default = Path(__file__).resolve().parent.parent / "data"
        self.root = Path(root or os.environ.get("DELIVERABILITY_HOME") or default)
        self.root.mkdir(parents=True, exist_ok=True)

    def load(self, name):
        path = self.root / f"{name}.json"
        return json.loads(path.read_text("utf-8")) if path.exists() else {}

    def save(self, name, data):
        path = self.root / f"{name}.json"
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(data, indent=2, ensure_ascii=False), "utf-8")
        temporary.replace(path)

    def log(self, event, **details):
        with (self.root / "activity.jsonl").open("a", encoding="utf-8") as handle:
            handle.write(json.dumps({"at": now(), "event": event, **details}, ensure_ascii=False) + "\n")

    def activity(self, limit=20):
        path = self.root / "activity.jsonl"
        if not path.exists():
            return []
        return [json.loads(line) for line in path.read_text("utf-8").splitlines()[-limit:]][::-1]
