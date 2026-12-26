import asyncio
import copy
import json
import logging
import os
import re
import sys
import time
from urllib.parse import quote

try:
    import aiohttp
except ImportError:
    logging.basicConfig(level=logging.ERROR)
    logging.error("Нужен aiohttp: pip install aiohttp")
    sys.exit(1)

API_BASE = "https://3.shkolkovo.online"
PROJECT_DIR = os.path.dirname(os.path.abspath(__file__))
LOG_FILE_NAME = os.path.join(PROJECT_DIR, "shkolkovo.log")
LOG_FILE = os.path.join(PROJECT_DIR, "chrome-net-export-log.json")
TOKEN_FILE = os.path.join(PROJECT_DIR, ".shkolkovo_token")
THEORY_FILE = os.path.join(PROJECT_DIR, "shkolkovo_theory.json")
STRUCTURE_FILE = os.path.join(PROJECT_DIR, "shkolkovo_theory_structure.json")
SHORT_STRUCTURE_FILE = os.path.join(PROJECT_DIR, "shkolkovo_theory_structure_short.txt")
SEM_LIMIT = 12
CATEGORY_PER_PAGE = 1000
MAX_PAGES = 1000

TARGET_RULES = [
    ("Математика (профильная)", ["математика"], ["база", "базов", "изиегэ"]),
    ("Русский язык", ["русский"], ["пк"]),
    ("Физика", ["физика"], ["изиегэ", "пк", "дви", "школа"]),
]

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36"
    ),
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
    "Content-Type": "application/json",
    "Origin": API_BASE,
    "Referer": API_BASE + "/",
}

SRC_RE = re.compile(r"""\bsrc\s*=\s*(["'])(.*?)\1""", re.I)
MD_IMAGE_RE = re.compile(r"(!\[[^\]]*\]\()([^)]+)(\))")
URL_SAFE = "/%:@!$&'()*+,;=~-._?#[]"
sem = None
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
    file_handler = logging.FileHandler(LOG_FILE_NAME, mode="a", encoding="utf-8")
    file_handler.setFormatter(fmt)
    root.addHandler(console)
    root.addHandler(file_handler)


def load_token():
    token = (os.environ.get("SHKOLKOVO_TOKEN") or "").strip()
    if token:
        return token
    for path in (
        TOKEN_FILE,
        os.path.join(PROJECT_DIR, "shkolkovo_token.txt"),
        os.path.join(os.getcwd(), "shkolkovo_token.txt"),
    ):
        if os.path.exists(path):
            token = open(path, encoding="utf-8").read().strip()
            if token:
                return token
    if os.path.exists(LOG_FILE):
        log.info("Ищу Bearer-токен в %s…", LOG_FILE)
        pat = re.compile(r"Authorization:\s*Bearer\s+([A-Za-z0-9_.\-]+)", re.I)
        with open(LOG_FILE, "r", encoding="utf-8", errors="ignore") as f:
            for line in f:
                m = pat.search(line)
                if m:
                    token = m.group(1)
                    try:
                        with open(TOKEN_FILE, "w", encoding="utf-8") as tf:
                            tf.write(token)
                    except OSError:
                        pass
                    log.info("Токен сохранён в %s", TOKEN_FILE)
                    return token
    raise RuntimeError(
        "Не найден Bearer-токен. Задай SHKOLKOVO_TOKEN или положи токен "
        "в .shkolkovo_token / shkolkovo_token.txt."
    )


def to_int(value, default=0):
    try:
        if value is None or value == "":
            return default
        return int(value)
    except (TypeError, ValueError):
        return default


async def api_request(session, method, path, payload=None):
    url = API_BASE + path
    async with sem:
        last_err = None
        for attempt in range(4):
            try:
                kwargs = {}
                if payload is not None:
                    kwargs["json"] = payload
                async with session.request(method, url, **kwargs) as r:
                    text = await r.text()
                    if r.status >= 500:
                        raise aiohttp.ClientResponseError(
                            r.request_info,
                            r.history,
                            status=r.status,
                            message=text[:200],
                            headers=r.headers,
                        )
                    if r.status >= 400:
                        raise RuntimeError(f"HTTP {r.status} {path}: {text[:300]}")
                    data = json.loads(text)
                    if isinstance(data, dict) and data.get("success") is False:
                        raise RuntimeError(f"API error {path}: {text[:300]}")
                    return data
            except Exception as e:
                last_err = e
                if attempt == 3:
                    log.error("%s %s: %s", method, path, e)
                    raise
                await asyncio.sleep(1.0 * (attempt + 1))
        raise last_err


async def api_get(session, path):
    return await api_request(session, "GET", path)


async def api_post(session, path, payload):
    return await api_request(session, "POST", path, payload)


async def fetch_theory_subjects(session):
    data = await api_get(session, "/api/test/v1/theory/subjects")
    items = data.get("result") or []
    if not isinstance(items, list):
        items = []
    return sorted(items, key=lambda s: to_int(s.get("Id")))


def subject_matches(subject, include, exclude):
    name = (subject.get("Name") or "").lower()
    if subject.get("Type") != "ЕГЭ":
        return False
    if not all(w in name for w in include):
        return False
    if any(w in name for w in exclude):
        return False
    return True


def pick_targets(subjects):
    targets = []
    used = set()
    for label, include, exclude in TARGET_RULES:
        candidates = [s for s in subjects if subject_matches(s, include, exclude)]
        candidates.sort(
            key=lambda s: (
                bool(s.get("IsHidden")),
                bool(s.get("IsDeactivated")),
                len(s.get("Name") or ""),
                to_int(s.get("Id")),
            )
        )
        chosen = None
        for s in candidates:
            if s.get("Id") not in used:
                chosen = s
                break
        if chosen is None:
            log.warning(
                "Не найден предмет для правила %r (include=%s, exclude=%s)",
                label,
                include,
                exclude,
            )
            continue
        used.add(chosen.get("Id"))
        targets.append(
            {
                "label": label,
                "id": chosen.get("Id"),
                "name": chosen.get("Name"),
                "subject": chosen,
            }
        )
    return sorted(targets, key=lambda t: to_int(t.get("id")))


async def fetch_categories(session, subject_id):
    base_payload = {
        "Condition": [
            {
                "Column": "TheoryCategory.SubjectId",
                "Operator": "=",
                "Value": [subject_id],
            },
            {
                "Column": "TheoryCategory.IsPublished",
                "Operator": "=",
                "Value": [True],
            },
        ],
        "Order": [{"Column": "TheoryCategory.SortOrder", "Desc": True}],
        "Pagination": {"PerPage": CATEGORY_PER_PAGE, "Page": 1},
    }
    items = []
    short_map = {}
    page = 1
    while page <= MAX_PAGES:
        payload = copy.deepcopy(base_payload)
        payload["Pagination"] = {"PerPage": CATEGORY_PER_PAGE, "Page": page}
        data = await api_post(session, "/api/test/v1/theory-category/list", payload)
        batch = data.get("result") or []
        if not isinstance(batch, list):
            batch = []
        items.extend(batch)
        includes = data.get("includes") or {}
        short = includes.get("shortTheories") if isinstance(includes, dict) else None
        if isinstance(short, dict):
            for key, values in short.items():
                if isinstance(values, list):
                    short_map.setdefault(str(key), []).extend(values)
        pg = data.get("pagination") or {}
        if page >= (pg.get("TotalPages") or 1) or not batch:
            break
        page += 1
    published = [c for c in items if c.get("IsPublished") is not False]
    published.sort(
        key=lambda c: (-to_int(c.get("SortOrder")), to_int(c.get("Id")))
    )
    return published, short_map


async def fetch_theory(session, theory_id):
    data = await api_get(session, f"/api/test/v1/theory/by-id/{theory_id}")
    result = data.get("result")
    return result if isinstance(result, dict) else {}


def absolute_asset_url(src, session_id):
    s = (src or "").strip()
    if not s:
        return s
    if s.startswith("//"):
        return "https:" + quote(s, safe=URL_SAFE)
    if s.startswith(("http://", "https://", "data:", "blob:")):
        return s
    if s.startswith("/"):
        return API_BASE + quote(s, safe=URL_SAFE)
    if session_id:
        return (
            API_BASE
            + "/api/latex-service/v1/GetSession/"
            + str(session_id)
            + "/"
            + quote(s, safe=URL_SAFE)
        )
    return API_BASE + "/" + quote(s, safe=URL_SAFE)


def rewrite_theory_html(raw, session_id):
    urls = []
    seen = set()

    def add_url(url):
        if url and url not in seen:
            seen.add(url)
            urls.append(url)

    def src_repl(match):
        quote_char = match.group(1)
        src = match.group(2)
        absolute = absolute_asset_url(src, session_id)
        add_url(absolute)
        return "src=" + quote_char + absolute + quote_char

    rewritten = SRC_RE.sub(src_repl, raw or "")

    def md_repl(match):
        raw_target = match.group(2).strip()
        prefix = ""
        suffix = ""
        target = raw_target
        if target.startswith("<") and target.endswith(">"):
            prefix = "<"
            suffix = ">"
            target = target[1:-1].strip()
        absolute = absolute_asset_url(target, session_id)
        add_url(absolute)
        return match.group(1) + prefix + absolute + suffix + match.group(3)

    rewritten = MD_IMAGE_RE.sub(md_repl, rewritten)
    return rewritten, urls


def normalize_fact_ids(value):
    if not isinstance(value, list):
        if value in (None, ""):
            return []
        value = [value]
    result = []
    seen = set()
    for item in value:
        fid = to_int(item, None)
        key = fid if fid is not None else str(item)
        if key in seen:
            continue
        seen.add(key)
        result.append(fid if fid is not None else item)
    return result


def normalize_theory(raw, fallback_id, fallback_title, category_id):
    tid = to_int(raw.get("Id"), fallback_id)
    title = raw.get("Title") or fallback_title or f"Справка {tid}"
    tex = raw.get("TexSession") or {}
    if not isinstance(tex, dict):
        tex = {}
    tex_session_id = to_int(tex.get("Id") or raw.get("TexSessionId"))
    tex_html, tex_images = rewrite_theory_html(tex.get("Html") or "", tex_session_id)
    tex_css = tex.get("Css") or ""
    block_html, block_images = rewrite_theory_html(raw.get("Block") or "", tex_session_id)
    is_html = bool(tex.get("IsHtml"))
    is_mathjax = bool(tex.get("IsMathJax"))
    references = []
    if tex_html:
        references.append(
            {
                "id": tid,
                "title": title,
                "kind": "tex_session",
                "tex_session_id": tex_session_id,
                "html": tex_html,
                "css": tex_css,
                "is_html": is_html,
                "is_mathjax": is_mathjax,
                "image_urls": tex_images,
            }
        )
    elif block_html:
        references.append(
            {
                "id": tid,
                "title": title,
                "kind": "block",
                "tex_session_id": tex_session_id,
                "html": block_html,
                "css": "",
                "is_html": True,
                "is_mathjax": False,
                "image_urls": block_images,
            }
        )
    images = []
    seen_images = set()
    for url in (tex_images if tex_html else []) + block_images:
        if url and url not in seen_images:
            seen_images.add(url)
            images.append(url)
    for ref in references:
        for url in ref.get("image_urls") or []:
            if url and url not in seen_images:
                seen_images.add(url)
                images.append(url)
    return {
        "id": tid,
        "name": title,
        "sort_order": to_int(raw.get("Sort")),
        "theme_id": to_int(raw.get("ThemeId")),
        "theory_category_id": to_int(raw.get("TheoryCategoryId"), category_id),
        "published": bool(raw.get("Published", True)),
        "tex_session_id": tex_session_id,
        "theory_fact_ids": normalize_fact_ids(raw.get("TheoryFacts")),
        "section_count": 0,
        "image_count": len(images),
        "images": images,
        "block_html": block_html,
        "block_image_urls": block_images,
        "references": references,
    }


async def collect_subject(session, target):
    t0 = time.monotonic()
    sid = target["id"]
    log.info("[%s] id=%s %s: загружаю темы теории…", target["label"], sid, target["name"])
    categories, short_map = await fetch_categories(session, sid)
    jobs = []
    seen_ids = set()
    for category in categories:
        cid = to_int(category.get("Id"))
        items = short_map.get(str(cid), [])
        for item in items:
            tid = to_int(item.get("Id"))
            if not tid:
                continue
            if tid in seen_ids:
                log.warning("  [тема %s] дубликат справки id=%s пропущен", cid, tid)
                continue
            seen_ids.add(tid)
            jobs.append((cid, tid, item.get("Title")))
    log.info(
        "  [%s] тем: %s, справок: %s, загружаю по by-id…",
        target["label"],
        len(categories),
        len(jobs),
    )
    progress = {"done": 0, "total": len(jobs)}

    async def load_one(cid, tid, short_title):
        try:
            raw = await fetch_theory(session, tid)
        except Exception as exc:
            log.error("  [тема %s] справка id=%s: ошибка %s", cid, tid, exc)
            raw = {}
        progress["done"] += 1
        if progress["done"] % 25 == 0 or progress["done"] == progress["total"]:
            log.info(
                "  [%s] загружено справок %s/%s",
                target["label"],
                progress["done"],
                progress["total"],
            )
        section = normalize_theory(raw, tid, short_title, cid)
        section["theme_id"] = to_int(section.get("theme_id"))
        return cid, section

    loaded = await asyncio.gather(
        *[load_one(cid, tid, short_title) for cid, tid, short_title in jobs]
    )
    by_category = {}
    for cid, section in loaded:
        by_category.setdefault(cid, []).append(section)
    themes = []
    for category in categories:
        cid = to_int(category.get("Id"))
        sections = by_category.get(cid, [])
        for section in sections:
            section["theory_category_id"] = cid
        sections.sort(key=lambda s: (to_int(s.get("sort_order")), to_int(s.get("id"))))
        themes.append(
            {
                "id": cid,
                "name": category.get("Name") or f"Тема {cid}",
                "sort_order": to_int(category.get("SortOrder")),
                "is_published": bool(category.get("IsPublished", True)),
                "section_count": len(sections),
                "sections": sections,
            }
        )
    themes.sort(key=lambda t: (-to_int(t.get("sort_order")), to_int(t.get("id"))))
    log.info(
        "  [%s] готово: тем %s, справок %s, время %.1fs",
        target["label"],
        len(themes),
        sum(len(t["sections"]) for t in themes),
        time.monotonic() - t0,
    )
    subject = target.get("subject") or {}
    return {
        "id": sid,
        "name": target["name"],
        "label": target["label"],
        "type": subject.get("Type") or "ЕГЭ",
        "sort_order": to_int(subject.get("SortOrder")),
        "theme_count": len(themes),
        "section_count": sum(len(t["sections"]) for t in themes),
        "themes": themes,
    }


def build_structure(full):
    structure = {
        "all_subjects": full.get("all_subjects") or [],
        "targets": [],
    }
    for target in full.get("targets") or []:
        themes_struct = []
        total_sections = 0
        total_refs = 0
        total_images = 0
        for theme in target.get("themes") or []:
            sections_struct = []
            for section in theme.get("sections") or []:
                refs = section.get("references") or []
                images = section.get("images") or []
                sections_struct.append(
                    {
                        "id": section.get("id"),
                        "name": section.get("name"),
                        "sort_order": section.get("sort_order"),
                        "theme_id": section.get("theme_id"),
                        "theory_category_id": section.get("theory_category_id"),
                        "published": section.get("published"),
                        "tex_session_id": section.get("tex_session_id"),
                        "theory_fact_ids": section.get("theory_fact_ids") or [],
                        "reference_count": len(refs),
                        "image_count": len(images),
                        "references": [
                            {
                                "id": ref.get("id"),
                                "title": ref.get("title"),
                                "kind": ref.get("kind"),
                                "tex_session_id": ref.get("tex_session_id"),
                                "is_html": ref.get("is_html"),
                                "is_mathjax": ref.get("is_mathjax"),
                                "image_count": len(ref.get("image_urls") or []),
                            }
                            for ref in refs
                        ],
                    }
                )
                total_sections += 1
                total_refs += len(refs)
                total_images += len(images)
            themes_struct.append(
                {
                    "id": theme.get("id"),
                    "name": theme.get("name"),
                    "sort_order": theme.get("sort_order"),
                    "is_published": theme.get("is_published"),
                    "section_count": len(sections_struct),
                    "sections": sections_struct,
                }
            )
        structure["targets"].append(
            {
                "id": target.get("id"),
                "name": target.get("name"),
                "label": target.get("label"),
                "type": target.get("type"),
                "sort_order": target.get("sort_order"),
                "theme_count": len(themes_struct),
                "section_count": total_sections,
                "reference_count": total_refs,
                "image_count": total_images,
                "themes": themes_struct,
            }
        )
    return structure


def write_structure_json(result):
    with open(STRUCTURE_FILE, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)


def write_structure_short(result):
    lines = ["1. Все предметы"]
    for i, s in enumerate(result.get("all_subjects") or [], 1):
        lines.append(f"    {i}. {s.get('name') or ''}")
        lines.append(f"        ID - {s.get('id')}")
        lines.append(f"        Тип - {s.get('type') or ''}")
    for ti, target in enumerate(result.get("targets") or [], 2):
        lines.append(f"{ti}. {target.get('label') or target.get('name') or ''}")
        for thi, theme in enumerate(target.get("themes") or [], 1):
            lines.append(f"    {thi}. {theme.get('name') or ''}")
            for si, section in enumerate(theme.get("sections") or [], 1):
                lines.append(f"        {si}. {section.get('name') or ''}")
    with open(SHORT_STRUCTURE_FILE, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def write_theory_json(full):
    with open(THEORY_FILE, "w", encoding="utf-8") as f:
        json.dump(full, f, ensure_ascii=False, separators=(",", ":"))


async def main():
    global sem
    setup_logging()
    sem = asyncio.Semaphore(SEM_LIMIT)
    token = load_token()
    headers = dict(HEADERS)
    headers["Authorization"] = "Bearer " + token
    timeout = aiohttp.ClientTimeout(total=120, connect=20)
    connector = aiohttp.TCPConnector(limit=60, limit_per_host=60)
    async with aiohttp.ClientSession(
        headers=headers, timeout=timeout, connector=connector
    ) as session:
        log.info("=" * 78)
        log.info("СБОР ТЕОРИИ ШКОЛКОВО")
        log.info("=" * 78)
        subjects = await fetch_theory_subjects(session)
        targets = pick_targets(subjects)
        target_ids = {t["id"] for t in targets}
        for s in subjects:
            mark = "  ★ ЦЕЛЕВОЙ" if s.get("Id") in target_ids else ""
            log.info(
                "  id=%s %s %s%s",
                s.get("Id"),
                s.get("Type") or "-",
                s.get("Name"),
                mark,
            )
        if not targets:
            log.error("Целевые предметы не найдены — завершаю.")
            return
        collected = await asyncio.gather(
            *[collect_subject(session, t) for t in targets]
        )
        collected.sort(key=lambda t: to_int(t.get("id")))
        full = {
            "all_subjects": sorted(
                [
                    {
                        "id": s.get("Id"),
                        "name": s.get("Name"),
                        "type": s.get("Type"),
                        "sort_order": to_int(s.get("SortOrder")),
                        "is_hidden": bool(s.get("IsHidden")),
                        "is_deactivated": bool(s.get("IsDeactivated")),
                        "is_target": s.get("Id") in target_ids,
                    }
                    for s in subjects
                ],
                key=lambda s: to_int(s.get("id")),
            ),
            "targets": collected,
        }
        structure = build_structure(full)
        t0 = time.monotonic()
        write_theory_json(full)
        write_structure_json(structure)
        write_structure_short(structure)
        log.info("=" * 78)
        for target in structure["targets"]:
            log.info(
                "  %s (id=%s): тем %s, справок %s, изображений %s",
                target.get("label") or target.get("name"),
                target.get("id"),
                target.get("theme_count"),
                target.get("section_count"),
                target.get("image_count"),
            )
        log.info(
            "Записано → %s (%.1f МБ)",
            THEORY_FILE,
            os.path.getsize(THEORY_FILE) / (1024 * 1024),
        )
        log.info("Сохранено → %s", STRUCTURE_FILE)
        log.info("Сохранено → %s", SHORT_STRUCTURE_FILE)
        log.info("Готово за %.1fs.", time.monotonic() - t0)


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        logging.getLogger("shkolkovo").error("Прервано.")
