import html
import json
import re
import shutil
import sys
import time
from pathlib import Path

SITE_DIR = Path(__file__).resolve().parent
SOURCE = SITE_DIR.parent / "shkolkovo_tasks.json"
DATA_DIR = SITE_DIR / "tasks"
TAG_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"\s+")


def write_data(path, key, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write("window.__SHK_DATA_LOAD__(")
        json.dump(key, f, ensure_ascii=False)
        f.write(",")
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        f.write(");\n")


def strip_html(value):
    if not value:
        return ""
    text = TAG_RE.sub(" ", value)
    text = html.unescape(text)
    return WS_RE.sub(" ", text).strip()


def clean_tree(nodes):
    result = []
    for node in sorted(nodes or [], key=lambda n: n.get("id") or 0):
        result.append(
            {
                "id": node.get("id"),
                "name": node.get("name"),
                "parent_id": node.get("parent_id"),
                "exam_position": node.get("exam_position"),
                "sort_order": node.get("sort_order"),
                "task_count": node.get("task_count") or 0,
                "total_task_count": node.get("total_task_count") or 0,
                "sections": clean_tree(node.get("sections") or []),
            }
        )
    return result


def process_subject(target, stats):
    sid = target["id"]
    subject_dir = DATA_DIR / "subjects" / str(sid)
    sections_dir = subject_dir / "sections"
    sections_dir.mkdir(parents=True, exist_ok=True)
    search_docs = []
    seen_tasks = set()
    progress_sections = {}
    occurrences = 0

    def walk(nodes):
        nonlocal occurrences
        for node in sorted(nodes or [], key=lambda n: n.get("id") or 0):
            nid = node.get("id")
            tasks = node.get("tasks") or []
            occurrences += len(tasks)
            if tasks:
                write_data(
                    sections_dir / f"{nid}.js",
                    f"subjects/{sid}/sections/{nid}",
                    tasks,
                )
                task_ids = []
                seen_ids = set()
                for task in tasks:
                    tid = task.get("id")
                    if tid is not None and tid not in seen_ids:
                        seen_ids.add(tid)
                        task_ids.append(tid)
                progress_sections[str(nid)] = task_ids
            for task in tasks:
                tid = task.get("id")
                if tid in seen_tasks:
                    continue
                seen_tasks.add(tid)
                condition = task.get("condition") or {}
                content = condition.get("content") or {}
                content_html = content.get("html") or ""
                condition_html = condition.get("html") or ""
                text = strip_html(content_html + " " + condition_html)
                search_docs.append(
                    {
                        "i": tid,
                        "n": task.get("name") or "",
                        "t": text,
                        "s": nid,
                    }
                )
            walk(node.get("sections") or [])

    walk(target.get("topics") or [])
    write_data(
        subject_dir / "progress.js",
        f"subjects/{sid}/progress",
        {"sections": progress_sections},
    )
    search_docs.sort(key=lambda d: d.get("i") or 0)
    write_data(subject_dir / "search.js", f"subjects/{sid}/search", search_docs)
    stats.append(
        {
            "id": sid,
            "name": target.get("name"),
            "occurrences": occurrences,
            "unique_tasks": len(search_docs),
            "sections": sum(1 for _ in sections_dir.glob("*.js")),
        }
    )


def main():
    t0 = time.monotonic()
    source = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else SOURCE
    print(f"Читаю {source}…", flush=True)
    with open(source, "r", encoding="utf-8") as f:
        data = json.load(f)
    if DATA_DIR.exists():
        shutil.rmtree(DATA_DIR)
    DATA_DIR.mkdir(parents=True)
    subjects = []
    stats = []
    for target in sorted(data.get("targets") or [], key=lambda t: t.get("id") or 0):
        print(
            f"  обрабатываю id={target.get('id')} {target.get('name')}…",
            flush=True,
        )
        process_subject(target, stats)
        subjects.append(
            {
                "id": target.get("id"),
                "name": target.get("name"),
                "label": target.get("label"),
                "topics": clean_tree(target.get("topics") or []),
            }
        )
    index = {
        "subjects": subjects,
        "stats": stats,
    }
    write_data(DATA_DIR / "index.js", "index", index)
    print("Готово:", json.dumps(stats, ensure_ascii=False, indent=2))
    print(f"Время: {time.monotonic() - t0:.1f}s")


if __name__ == "__main__":
    main()
