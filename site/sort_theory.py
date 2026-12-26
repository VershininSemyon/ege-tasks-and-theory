import json
import logging
import sys
import time
from pathlib import Path

SITE_DIR = Path(__file__).resolve().parent
SOURCE = SITE_DIR.parent / "shkolkovo_theory_structure.json"
INDEX_FILE = SITE_DIR / "theory" / "index.js"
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


def to_int(value, default=0):
    try:
        if value is None or value == "":
            return default
        return int(value)
    except (TypeError, ValueError):
        return default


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


def collect_source(data):
    themes = {}
    sections = {}
    for target in data.get("targets") or []:
        for theme in target.get("themes") or []:
            theme_id = theme.get("id")
            if theme_id is not None:
                themes[theme_id] = theme
            for section in theme.get("sections") or []:
                if section.get("id") is not None:
                    sections[section.get("id")] = section
    return themes, sections


def theme_key(theme, source_themes):
    source = source_themes.get(theme.get("id")) or theme
    return (-to_int(source.get("sort_order")), to_int(theme.get("id")))


def section_key(section, source_sections):
    source = source_sections.get(section.get("id")) or section
    return (to_int(source.get("sort_order")), to_int(section.get("id")))


def sort_themes(themes, source_themes, source_sections, stats):
    ordered = sorted(
        themes or [],
        key=lambda theme: theme_key(theme, source_themes),
    )
    if [item.get("id") for item in ordered] != [
        item.get("id") for item in themes or []
    ]:
        stats["themes_changed"] += 1
        log.info(
            "    темы переупорядочены: было %s, стало %s",
            [item.get("id") for item in themes or []],
            [item.get("id") for item in ordered],
        )
    for theme in ordered:
        sections = theme.get("sections") or []
        sorted_sections = sorted(
            sections,
            key=lambda section: section_key(section, source_sections),
        )
        if [item.get("id") for item in sorted_sections] != [
            item.get("id") for item in sections
        ]:
            stats["sections_changed"] += 1
            log.info(
                "    тема id=%s %s: справки переупорядочены, было %s, стало %s",
                theme.get("id"),
                theme.get("name"),
                [item.get("id") for item in sections],
                [item.get("id") for item in sorted_sections],
            )
        theme["sections"] = sorted_sections
    return ordered


def main():
    t0 = time.monotonic()
    setup_logging()
    source_path = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else SOURCE
    log.info("Читаю структуру теории %s…", source_path)
    with open(source_path, "r", encoding="utf-8") as f:
        source_data = json.load(f)
    source_themes, source_sections = collect_source(source_data)
    log.info(
        "В источнике тем=%d, справок=%d", len(source_themes), len(source_sections)
    )
    log.info("Читаю индекс теории %s…", INDEX_FILE)
    index = read_index(INDEX_FILE)
    stats = {"themes_changed": 0, "sections_changed": 0}
    for subject in index["subjects"]:
        sid = subject.get("id")
        before_themes = [item.get("id") for item in subject.get("themes") or []]
        before_sections = {}
        for theme in subject.get("themes") or []:
            before_sections[theme.get("id")] = [
                item.get("id") for item in theme.get("sections") or []
            ]
        subject["themes"] = sort_themes(
            subject.get("themes") or [],
            source_themes,
            source_sections,
            stats,
        )
        log.info(
            "  предмет id=%s %s: тем=%d, справок=%d",
            sid,
            subject.get("name") or subject.get("label"),
            len(subject["themes"]),
            sum(len(theme.get("sections") or []) for theme in subject["themes"]),
        )
        if [item.get("id") for item in subject["themes"]] != before_themes:
            log.info(
                "    порядок тем предмета %s: %s -> %s",
                sid,
                before_themes,
                [item.get("id") for item in subject["themes"]],
            )
        for theme in subject["themes"]:
            before = before_sections.get(theme.get("id")) or []
            after = [item.get("id") for item in theme.get("sections") or []]
            if before != after:
                log.info(
                    "    порядок справок темы %s: %s -> %s",
                    theme.get("id"),
                    before,
                    after,
                )
    write_index(INDEX_FILE, index)
    log.info(
        "Готово: индекс теории %s отсортирован, тем изменено=%d, списков справок изменено=%d. Время: %.1fs",
        INDEX_FILE,
        stats["themes_changed"],
        stats["sections_changed"],
        time.monotonic() - t0,
    )


if __name__ == "__main__":
    main()
