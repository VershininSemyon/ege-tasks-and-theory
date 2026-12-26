import json
import logging
import sys
import time
from pathlib import Path

SITE_DIR = Path(__file__).resolve().parent
SOURCE = SITE_DIR.parent / "shkolkovo_tasks.json"
INDEX_FILE = SITE_DIR / "tasks" / "index.js"
LOG_FILE = SITE_DIR.parent / "shkolkovo.log"
PREFIX = 'window.__SHK_DATA_LOAD__("index",'
SUFFIX = ");\n"
log = logging.getLogger("shkolkovo")


def setup_logging():
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    root.handlers.clear()
    fmt = logging.Formatter(
        "%(asctime)s [%(levelname)s] %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    console = logging.StreamHandler(sys.stdout)
    console.setFormatter(fmt)
    file_handler = logging.FileHandler(LOG_FILE, mode="a", encoding="utf-8")
    file_handler.setFormatter(fmt)
    root.addHandler(console)
    root.addHandler(file_handler)


def read_index(path):
    text = path.read_text(encoding="utf-8")
    if not text.startswith(PREFIX) or not text.endswith(SUFFIX):
        raise ValueError(f"Некорректный формат файла {path}")
    payload = text[len(PREFIX) : -len(SUFFIX)]
    data = json.loads(payload)
    if not isinstance(data, dict) or not isinstance(data.get("subjects"), list):
        raise ValueError(f"Некорректная структура файла {path}")
    return data


def write_index(path, data):
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(PREFIX)
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        f.write(SUFFIX)
    tmp.replace(path)


def collect_source_nodes(nodes, result):
    for node in nodes or []:
        nid = node.get("id")
        if nid is not None:
            result[nid] = node
        collect_source_nodes(node.get("sections") or [], result)


def node_key(node, source_nodes):
    source = source_nodes.get(node.get("id")) or node
    raw_order = source.get("sort_order")
    try:
        order = int(raw_order or 0)
    except (TypeError, ValueError):
        order = 0
    group = order if order > 0 else 0
    name = source.get("name") or node.get("name") or ""
    nid = node.get("id")
    try:
        nid_key = int(nid or 0)
    except (TypeError, ValueError):
        nid_key = 0
    return (group, name, nid_key)


def sort_nodes(nodes, source_nodes, changed):
    if not nodes:
        return []
    ordered = sorted(nodes, key=lambda node: node_key(node, source_nodes))
    if [node.get("id") for node in ordered] != [node.get("id") for node in nodes]:
        changed[0] += 1
    for node in ordered:
        node["sections"] = sort_nodes(
            node.get("sections") or [], source_nodes, changed
        )
    return ordered


def main():
    t0 = time.monotonic()
    setup_logging()
    source_path = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else SOURCE
    log.info("Читаю структуру %s…", source_path)
    with open(source_path, "r", encoding="utf-8") as f:
        source_data = json.load(f)
    source_targets = {
        target.get("id"): target for target in source_data.get("targets") or []
    }
    log.info("Читаю индекс %s…", INDEX_FILE)
    index = read_index(INDEX_FILE)
    for subject in index["subjects"]:
        sid = subject.get("id")
        target = source_targets.get(sid)
        if not target:
            log.warning("Предмет id=%s отсутствует в %s", sid, source_path)
            source_nodes = {}
        else:
            source_nodes = {}
            collect_source_nodes(target.get("topics") or [], source_nodes)
        changed = [0]
        subject["topics"] = sort_nodes(subject.get("topics") or [], source_nodes, changed)
        log.info(
            "  предмет id=%s %s: тем=%d, разделов/групп переупорядочено=%d",
            sid,
            subject.get("name"),
            len(subject["topics"]),
            changed[0],
        )
    write_index(INDEX_FILE, index)
    log.info("Готово: индекс %s отсортирован. Время: %.1fs", INDEX_FILE, time.monotonic() - t0)


if __name__ == "__main__":
    main()
