import json
import logging
import shutil
import sys
import time
from pathlib import Path

SITE_DIR = Path(__file__).resolve().parent
SOURCE = SITE_DIR.parent / "shkolkovo_theory.json"
DATA_DIR = SITE_DIR / "theory"
LOG_FILE = SITE_DIR.parent / "shkolkovo.log"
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


def write_data(path, key, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write("window.__SHK_DATA_LOAD__(")
        json.dump(key, f, ensure_ascii=False)
        f.write(",")
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        f.write(");\n")


def clean_section(section):
    return {
        "id": section.get("id"),
        "name": section.get("name"),
        "sort_order": to_int(section.get("sort_order")),
        "theme_id": to_int(section.get("theme_id")),
        "theory_category_id": to_int(section.get("theory_category_id")),
        "published": bool(section.get("published", True)),
        "tex_session_id": to_int(section.get("tex_session_id")),
        "theory_fact_ids": section.get("theory_fact_ids") or [],
        "image_count": to_int(section.get("image_count")),
        "images": section.get("images") or [],
        "block_html": section.get("block_html") or "",
        "block_image_urls": section.get("block_image_urls") or [],
        "references": section.get("references") or [],
    }


def clean_reference(reference):
    return {
        "id": reference.get("id"),
        "title": reference.get("title"),
        "kind": reference.get("kind"),
        "tex_session_id": to_int(reference.get("tex_session_id")),
        "html": reference.get("html") or "",
        "css": reference.get("css") or "",
        "is_html": bool(reference.get("is_html")),
        "is_mathjax": bool(reference.get("is_mathjax")),
        "image_urls": reference.get("image_urls") or [],
    }


def process_subject(target, stats):
    sid = target["id"]
    target_dir = DATA_DIR / "subjects" / str(sid)
    themes_out = []
    total_sections = 0
    total_references = 0
    total_images = 0
    for theme in sorted(target.get("themes") or [], key=lambda item: to_int(item.get("id"))):
        theme_id = theme.get("id")
        sections_out = []
        for section in sorted(
            theme.get("sections") or [],
            key=lambda item: to_int(item.get("id")),
        ):
            section_id = section.get("id")
            clean = clean_section(section)
            clean["references"] = [
                clean_reference(ref) for ref in section.get("references") or []
            ]
            rel_key = f"subjects/{sid}/themes/{theme_id}/sections/{section_id}"
            write_data(target_dir / "themes" / str(theme_id) / "sections" / f"{section_id}.js", rel_key, clean)
            sections_out.append(
                {
                    "id": section_id,
                    "name": section.get("name"),
                    "sort_order": to_int(section.get("sort_order")),
                    "theme_id": to_int(section.get("theme_id"), theme_id),
                    "theory_category_id": to_int(
                        section.get("theory_category_id"), theme_id
                    ),
                    "published": bool(section.get("published", True)),
                    "tex_session_id": to_int(section.get("tex_session_id")),
                    "theory_fact_ids": section.get("theory_fact_ids") or [],
                    "reference_count": len(clean["references"]),
                    "image_count": to_int(section.get("image_count")),
                }
            )
            total_sections += 1
            total_references += len(clean["references"])
            total_images += to_int(section.get("image_count"))
        themes_out.append(
            {
                "id": theme_id,
                "name": theme.get("name"),
                "sort_order": to_int(theme.get("sort_order")),
                "is_published": bool(theme.get("is_published", True)),
                "section_count": len(sections_out),
                "sections": sections_out,
            }
        )
    stats.append(
        {
            "id": sid,
            "name": target.get("name"),
            "label": target.get("label"),
            "themes": len(themes_out),
            "sections": total_sections,
            "references": total_references,
            "images": total_images,
        }
    )
    return {
        "id": sid,
        "name": target.get("name"),
        "label": target.get("label"),
        "type": target.get("type") or "ЕГЭ",
        "sort_order": to_int(target.get("sort_order")),
        "theme_count": len(themes_out),
        "section_count": total_sections,
        "reference_count": total_references,
        "image_count": total_images,
        "themes": themes_out,
    }


def main():
    t0 = time.monotonic()
    setup_logging()
    source = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else SOURCE
    log.info("Читаю теорию %s…", source)
    with open(source, "r", encoding="utf-8") as f:
        data = json.load(f)
    if DATA_DIR.exists():
        shutil.rmtree(DATA_DIR)
    DATA_DIR.mkdir(parents=True)
    subjects = []
    stats = []
    for target in sorted(
        data.get("targets") or [], key=lambda item: to_int(item.get("id"))
    ):
        sid = target.get("id")
        log.info(
            "  обрабатываю теорию id=%s %s…",
            sid,
            target.get("name") or target.get("label"),
        )
        subject = process_subject(target, stats)
        log.info(
            "    тем=%d, справок=%d, изображений=%d",
            subject["theme_count"],
            subject["section_count"],
            subject["image_count"],
        )
        subjects.append(subject)
    index = {
        "subjects": subjects,
        "stats": stats,
    }
    write_data(DATA_DIR / "index.js", "index", index)
    log.info(
        "Готово: %s, тем=%d, справок=%d, изображений=%d. Время: %.1fs",
        DATA_DIR,
        sum(item["themes"] for item in stats),
        sum(item["sections"] for item in stats),
        sum(item["images"] for item in stats),
        time.monotonic() - t0,
    )


if __name__ == "__main__":
    main()
