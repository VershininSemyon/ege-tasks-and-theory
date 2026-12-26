import asyncio
import copy
import json
import logging
import math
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
SEM_LIMIT = 15
THEME_PER_PAGE = 1000
SUBJECT_PER_PAGE = 1000
COUNT_PER_PAGE = 2
TASK_PER_PAGE = 50
PREFETCH_NODES = 8
MAX_PAGES = 1000
LOG_FILE_NAME = "shkolkovo.log"
LOG_FILE = "chrome-net-export-log.json"
TOKEN_FILE = ".shkolkovo_token"
STRUCTURE_FILE = "shkolkovo_tasks_structure.json"
SHORT_STRUCTURE_FILE = "shkolkovo_tasks_structure_short.txt"
TASKS_FILE = "shkolkovo_tasks.json"

TARGET_RULES = [
    ("Математика (профильная)", ["математика"], ["база", "базов", "изиегэ"]),
    ("Физика", ["физика"], ["изиегэ", "пк", "дви", "школа"]),
    ("Информатика", ["информатика"], ["пк"]),
    ("Русский язык", ["русский"], ["пк"]),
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

SRC_RE = re.compile(r"""src=(["'])(.*?)\1""", re.I)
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
    file_handler = logging.FileHandler(LOG_FILE_NAME, mode="w", encoding="utf-8")
    file_handler.setFormatter(fmt)
    root.addHandler(console)
    root.addHandler(file_handler)


def load_token():
    token = (os.environ.get("SHKOLKOVO_TOKEN") or "").strip()
    if token:
        return token

    for path in (TOKEN_FILE, "shkolkovo_token.txt"):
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
        "в .shkolkovo_token / shkolkovo_token.txt (или рядом должен быть "
        "chrome-net-export-log.json)."
    )


async def api_post(session, path, payload):
    url = API_BASE + path
    async with sem:
        last_err = None
        for attempt in range(4):
            try:
                async with session.post(url, json=payload) as r:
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
                    return json.loads(text)
            except Exception as e:
                last_err = e
                if attempt == 3:
                    log.error("POST %s: %s", path, e)
                    raise
                await asyncio.sleep(1.0 * (attempt + 1))
        raise last_err


async def fetch_subjects(session):
    items, page = [], 1
    while page <= MAX_PAGES:
        data = await api_post(
            session,
            "/api/stream/v1/subject/list",
            {
                "Pagination": {"PerPage": SUBJECT_PER_PAGE, "Page": page},
                "Order": [
                    {"Column": "Subject.SortOrder", "Desc": True},
                    {"Column": "Subject.Name", "Desc": False},
                ],
            },
        )
        batch = data.get("result") or []
        if not isinstance(batch, list):
            batch = []
        items.extend(batch)
        pg = data.get("pagination") or {}
        if page >= (pg.get("TotalPages") or 1) or not batch:
            break
        page += 1
    return sorted(items, key=lambda s: s.get("Id") or 0)


async def fetch_children(session, parent_id):
    items, page = [], 1
    while page <= MAX_PAGES:
        data = await api_post(
            session,
            "/api/test/v1/theme/list",
            {
                "Pagination": {"PerPage": THEME_PER_PAGE, "Page": page},
                "Condition": [
                    {"Column": "Theme.ParentId", "Operator": "=", "Value": [parent_id]},
                    {"Column": "Theme.IsHidden", "Operator": "=", "Value": [0]},
                ],
                "Order": [
                    {"Column": "Theme.SortOrder", "Desc": False},
                    {"Column": "Theme.Name", "Desc": False},
                ],
            },
        )
        batch = data.get("result") or []
        if not isinstance(batch, list):
            batch = []
        batch = [t for t in batch if not t.get("IsDeactivated")]
        items.extend(batch)
        pg = data.get("pagination") or {}
        if page >= (pg.get("TotalPages") or 1) or not batch:
            break
        page += 1
    return sorted(items, key=lambda t: t.get("Id") or 0)


async def fetch_root_themes(session, subject_id):
    items, page = [], 1
    while page <= MAX_PAGES:
        data = await api_post(
            session,
            "/api/test/v1/theme/list",
            {
                "Pagination": {"PerPage": THEME_PER_PAGE, "Page": page},
                "Condition": [
                    {"Column": "Theme.ParentId", "Operator": "=", "Value": [0]},
                    {"Column": "Theme.SubjectId", "Operator": "=", "Value": [subject_id]},
                    {"Column": "Theme.IsHidden", "Operator": "=", "Value": [0]},
                ],
                "Order": [
                    {"Column": "Theme.SortOrder", "Desc": False},
                    {"Column": "Theme.Name", "Desc": False},
                ],
            },
        )
        batch = data.get("result") or []
        if not isinstance(batch, list):
            batch = []
        batch = [t for t in batch if not t.get("IsDeactivated")]
        items.extend(batch)
        pg = data.get("pagination") or {}
        if page >= (pg.get("TotalPages") or 1) or not batch:
            break
        page += 1
    return sorted(items, key=lambda t: t.get("Id") or 0)


async def count_tasks(session, theme_id):
    payload = {
        "Pagination": {"PerPage": COUNT_PER_PAGE, "Page": 1},
        "Condition": [
            {"Column": "QuestionTheme.ThemeId", "Operator": "=", "Value": [theme_id]},
            {"Column": "Question.QuestionTexSessionId", "Operator": "!=", "Value": [""]},
        ],
        "Order": [
            {"Column": "Question.SortOrder", "Desc": True},
            {"Column": "Question.CreatedAt", "Desc": False},
            {"Column": "Question.Id", "Desc": False},
        ],
    }
    data = await api_post(session, "/api/test/v1/question/public/list", payload)
    pg = data.get("pagination") or {}
    total = pg.get("TotalRecords")
    if isinstance(total, int):
        return total

    seen, page, total_pages = 0, 1, pg.get("TotalPages")
    while page <= (total_pages or MAX_PAGES):
        p = copy.deepcopy(payload)
        p["Pagination"] = {"PerPage": TASK_PER_PAGE, "Page": page}
        d = await api_post(session, "/api/test/v1/question/public/list", p)
        res = d.get("result") or {}
        questions = res.get("questions") if isinstance(res, dict) else []
        questions = questions or []
        seen += len(questions)
        tot_pages = (d.get("pagination") or {}).get("TotalPages")
        if not questions:
            break
        if tot_pages is not None:
            if page >= tot_pages:
                break
        elif len(questions) < TASK_PER_PAGE:
            break
        page += 1
    return seen


def make_node(t):
    return {
        "id": t.get("Id"),
        "name": t.get("Name"),
        "parent_id": t.get("ParentId"),
        "exam_position": t.get("ExamPosition"),
        "sort_order": t.get("SortOrder"),
        "target_count": None,
        "sections": [],
    }


async def build_tree(session, roots, all_nodes):
    async def build(node, raw):
        all_nodes.append(node)
        children_raw = await fetch_children(session, raw["Id"])
        if children_raw:
            children = [make_node(c) for c in children_raw]
            node["sections"] = children
            await asyncio.gather(
                *[build(child, craw) for child, craw in zip(children, children_raw)]
            )
        node["sections"].sort(key=lambda n: n["id"] or 0)

    nodes = [make_node(r) for r in roots]
    await asyncio.gather(*[build(node, raw) for node, raw in zip(nodes, roots)])
    nodes.sort(key=lambda n: n["id"] or 0)
    return nodes


async def fill_counts(session, all_nodes):
    n = len(all_nodes)
    done = 0

    async def one(node):
        nonlocal done
        node["target_count"] = await count_tasks(session, node["id"])
        done += 1
        if done % 100 == 0 or done == n:
            log.info("    посчитано разделов: %s/%s", done, n)

    await asyncio.gather(*[one(x) for x in all_nodes])


def summarize_tree(node):
    children = node.get("sections") or []
    child_summaries = [
        summarize_tree(c)
        for c in sorted(children, key=lambda n: n.get("id") or 0)
    ]
    direct = node.get("target_count") or 0
    return {
        "id": node["id"],
        "name": node["name"],
        "parent_id": node.get("parent_id"),
        "exam_position": node.get("exam_position"),
        "sort_order": node.get("sort_order"),
        "task_count": direct,
        "total_task_count": direct + sum(c["total_task_count"] for c in child_summaries),
        "sections": child_summaries,
    }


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
                s.get("Id") or 0,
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
    return sorted(targets, key=lambda t: t["id"] or 0)


async def collect_subject(session, target):
    t0 = time.monotonic()
    log.info(
        "[%s] id=%s %s: загружаю темы и разделы…",
        target["label"],
        target["id"],
        target["name"],
    )
    roots = await fetch_root_themes(session, target["id"])
    all_nodes = []
    tree = await build_tree(session, roots, all_nodes)
    log.info(
        "  тем верхнего уровня: %s, всего разделов (вкл. вложенные): %s, время: %.1fs",
        len(roots),
        len(all_nodes) - len(roots),
        time.monotonic() - t0,
    )
    log.info("  считаю задачи по %s разделам…", len(all_nodes))
    await fill_counts(session, all_nodes)
    summary = [summarize_tree(n) for n in sorted(tree, key=lambda n: n["id"] or 0)]
    log.info("  готово за %.1fs", time.monotonic() - t0)
    return target, summary


def write_structure_json(result):
    with open(STRUCTURE_FILE, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)


def write_structure_short(result):
    lines = ["1. Все предметы"]
    for i, s in enumerate(result.get("all_subjects") or [], 1):
        lines.append(f"    {i}. {s.get('name') or ''}")
        lines.append(f"        ID - {s.get('id')}")
        lines.append(f"        Тип - {s.get('type') or ''}")

    def add_nodes(nodes, depth):
        indent = "    " * depth
        for i, n in enumerate(
            sorted(nodes or [], key=lambda x: x.get("id") or 0), 1
        ):
            lines.append(f"{indent}{i}. {n.get('name') or ''}")
            add_nodes(n.get("sections") or [], depth + 1)

    for ti, target in enumerate(result.get("targets") or [], 2):
        lines.append(f"{ti}. {target.get('name') or ''}")
        add_nodes(target.get("topics") or [], 2)

    with open(SHORT_STRUCTURE_FILE, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def lookup_map(mapping, key):
    if not mapping or key is None:
        return None
    if key in mapping:
        return mapping[key]
    return mapping.get(str(key))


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


def rewrite_html_images(html, session_id):
    urls = []
    seen = set()

    def repl(match):
        quote_char = match.group(1)
        src = match.group(2)
        absolute = absolute_asset_url(src, session_id)
        if absolute and absolute not in seen:
            seen.add(absolute)
            urls.append(absolute)
        return "src=" + quote_char + absolute + quote_char

    rewritten = SRC_RE.sub(repl, html or "")
    return rewritten, urls


def prepare_tex(tex, fallback_session_id=0):
    if not tex:
        return {
            "tex_session_id": fallback_session_id or 0,
            "html": "",
            "image_urls": [],
        }
    sid = tex.get("Id") or fallback_session_id or 0
    html, urls = rewrite_html_images(tex.get("Html") or "", sid)
    return {"tex_session_id": sid, "html": html, "image_urls": urls}


def resolve_content(content_id, deps, tex_map):
    content = lookup_map(deps.get("contents"), content_id)
    if not content:
        return None
    sid = content.get("TexSessionId") or 0
    tex = content.get("TexSession") or lookup_map(tex_map, sid)
    if tex:
        block = prepare_tex(tex, sid)
        html = block["html"]
        urls = block["image_urls"]
        sid = block["tex_session_id"]
    else:
        html, urls = rewrite_html_images(content.get("Content") or "", sid)
    return {
        "id": content.get("Id") or content_id,
        "name": content.get("Name"),
        "tex_session_id": sid,
        "html": html,
        "image_urls": urls,
    }


def resolve_files(file_ids, file_map):
    out = []
    if not file_ids:
        return out
    if not isinstance(file_ids, list):
        file_ids = [file_ids]
    for item in file_ids:
        if isinstance(item, dict):
            f = item
            fid = item.get("Id") or item.get("id")
        else:
            fid = item
            f = lookup_map(file_map, item) or {}
        src = (
            f.get("LocationOriginalSrc")
            or f.get("LocationSrc")
            or f.get("Location")
            or f.get("Url")
            or f.get("URL")
            or f.get("Src")
        )
        url = absolute_asset_url(src, 0) if src else None
        out.append(
            {
                "id": fid,
                "name": f.get("OriginalFilename")
                or f.get("Name")
                or f.get("FileName"),
                "url": url,
            }
        )
    return out


def resolve_sources(q, deps):
    names = []
    seen = set()
    source_map = deps.get("sources") or {}

    def add_source(sid):
        s = lookup_map(source_map, sid)
        if not s:
            return
        name = s.get("Source") if isinstance(s, dict) else str(s)
        if name and name not in seen:
            seen.add(name)
            names.append(name)

    for sid in q.get("Sources") or []:
        add_source(sid)
    if q.get("SourceId"):
        add_source(q.get("SourceId"))
    return names


def merge_dependencies(pages):
    tex_map = {}
    files = {}
    solution_files = {}
    contents = {}
    sources = {}
    tags = {}
    for data in pages:
        res = data.get("result") or {}
        if not isinstance(res, dict):
            continue
        deps = res.get("dependencies") or {}
        ts_map = deps.get("TexSessionsMap")
        if isinstance(ts_map, dict):
            for k, v in ts_map.items():
                if isinstance(v, dict):
                    tex_map[str(k)] = v
        ts_list = deps.get("TexSessions")
        if isinstance(ts_list, list):
            for v in ts_list:
                if isinstance(v, dict) and v.get("Id") is not None:
                    tex_map[str(v.get("Id"))] = v
        for name, target in (
            ("QuestionFiles", files),
            ("SolutionFiles", solution_files),
            ("QuestionContent", contents),
            ("QuestionSources", sources),
            ("Source", sources),
            ("Tags", tags),
        ):
            m = deps.get(name)
            if isinstance(m, dict):
                for k, v in m.items():
                    if v is not None:
                        target[str(k)] = v
    return {
        "tex": tex_map,
        "files": files,
        "solution_files": solution_files,
        "contents": contents,
        "sources": sources,
        "tags": tags,
    }


def normalize_task(q, deps):
    tex_map = deps.get("tex") or {}
    condition = prepare_tex(
        lookup_map(tex_map, q.get("QuestionTexSessionId")),
        q.get("QuestionTexSessionId") or 0,
    )
    content_id = q.get("RelatesToQuestionContentId") or 0
    condition["content"] = (
        resolve_content(content_id, deps, tex_map) if content_id else None
    )
    solution = prepare_tex(
        lookup_map(tex_map, q.get("SolutionTexSessionId")),
        q.get("SolutionTexSessionId") or 0,
    )
    plan_id = q.get("SolutionPlanTexSessionId") or 0
    solution_plan = (
        prepare_tex(lookup_map(tex_map, plan_id), plan_id) if plan_id else None
    )
    criteria_id = q.get("GradeCriteriaTexSessionId") or 0
    criteria = (
        prepare_tex(lookup_map(tex_map, criteria_id), criteria_id)
        if criteria_id
        else None
    )
    answer_raw = q.get("Answer")
    if not isinstance(answer_raw, dict):
        answer_raw = {"text": "" if answer_raw is None else str(answer_raw)}
    answer_tex_id = answer_raw.get("TexSessionId") or 0
    answer_block = (
        prepare_tex(lookup_map(tex_map, answer_tex_id), answer_tex_id)
        if answer_tex_id
        else {"tex_session_id": 0, "html": "", "image_urls": []}
    )
    answer = {
        "text": answer_raw.get("text") or "",
        "tex_session_id": answer_block["tex_session_id"],
        "html": answer_block["html"],
        "image_urls": answer_block["image_urls"],
    }
    alternative_solutions = []
    for alt in q.get("AlternativeSolutions") or []:
        if not isinstance(alt, dict):
            continue
        alt_sid = alt.get("SolutionTexSessionId") or alt.get("TexSessionId") or 0
        alt_block = prepare_tex(lookup_map(tex_map, alt_sid), alt_sid)
        alt_block["id"] = alt.get("Id")
        alt_block["name"] = alt.get("Name")
        alternative_solutions.append(alt_block)
    files = resolve_files(q.get("QuestionFiles"), deps.get("files") or {})
    solution_file_map = deps.get("solution_files") or {}
    if q.get("SolutionFiles") and not solution_file_map:
        solution_file_map = deps.get("files") or {}
    solution_files = resolve_files(q.get("SolutionFiles"), solution_file_map)
    sources = resolve_sources(q, deps)
    images = []
    seen_images = set()

    def add_images(block):
        if not block:
            return
        for url in block.get("image_urls") or []:
            if url and url not in seen_images:
                seen_images.add(url)
                images.append(url)

    add_images(condition)
    add_images(condition.get("content"))
    add_images(solution)
    add_images(solution_plan)
    add_images(criteria)
    add_images(answer)
    for alt_block in alternative_solutions:
        add_images(alt_block)
    return {
        "id": q.get("Id"),
        "name": q.get("Name"),
        "sort_order": q.get("SortOrder"),
        "created_at": q.get("CreatedAt"),
        "updated_at": q.get("UpdatedAt"),
        "answer_type_id": q.get("AnswerTypeId"),
        "answer_needs_attachment": bool(q.get("AnswerNeedsAttachment")),
        "answer_is_proof": bool(q.get("AnswerIsProof")),
        "condition": condition,
        "solution": solution,
        "solution_plan": solution_plan,
        "criteria": criteria,
        "alternative_solutions": alternative_solutions,
        "answer": answer,
        "files": files,
        "solution_files": solution_files,
        "sources": sources,
        "images": images,
    }


async def fetch_question_page(session, theme_id, page):
    payload = {
        "Pagination": {"PerPage": TASK_PER_PAGE, "Page": page},
        "Condition": [
            {"Column": "QuestionTheme.ThemeId", "Operator": "=", "Value": [theme_id]},
            {"Column": "Question.QuestionTexSessionId", "Operator": "!=", "Value": [""]},
        ],
        "Order": [
            {"Column": "Question.SortOrder", "Desc": True},
            {"Column": "Question.CreatedAt", "Desc": False},
            {"Column": "Question.Id", "Desc": False},
        ],
    }
    return await api_post(session, "/api/test/v1/question/public/list", payload)


async def fetch_node_tasks(session, node):
    theme_id = node.get("id")
    expected = node.get("task_count") or 0
    if expected == 0:
        log.info("    [тема %s] %s: задач нет", theme_id, node.get("name"))
        return []
    t0 = time.monotonic()
    log.info(
        "    [тема %s] %s: загружаю задачи (в структуре %s)…",
        theme_id,
        node.get("name"),
        expected,
    )
    first = await fetch_question_page(session, theme_id, 1)
    pg = first.get("pagination") or {}
    total_pages = pg.get("TotalPages")
    total_records = pg.get("TotalRecords")
    if not isinstance(total_pages, int) or total_pages < 1:
        records = total_records if isinstance(total_records, int) else expected
        total_pages = max(1, math.ceil(records / TASK_PER_PAGE))
    total_pages = min(total_pages, MAX_PAGES)
    pages = [first]
    if total_pages > 1:
        rest = await asyncio.gather(
            *[
                fetch_question_page(session, theme_id, p)
                for p in range(2, total_pages + 1)
            ]
        )
        pages.extend(rest)
    deps = merge_dependencies(pages)
    questions = []
    for data in pages:
        res = data.get("result") or {}
        if not isinstance(res, dict):
            continue
        batch = res.get("questions") or []
        if isinstance(batch, list):
            questions.extend(batch)
    by_id = {}
    duplicates = 0
    for q in questions:
        if not isinstance(q, dict):
            continue
        qid = q.get("Id")
        if qid in by_id:
            duplicates += 1
        by_id[qid] = q
    tasks = [normalize_task(q, deps) for q in by_id.values()]
    tasks.sort(key=lambda t: t.get("id") or 0)
    if duplicates:
        log.warning(
            "    [тема %s] дубликатов задач при пагинации: %s",
            theme_id,
            duplicates,
        )
    if len(tasks) != expected:
        log.warning(
            "    [тема %s] %s: собрано задач %s, ожидалось по счётчику %s",
            theme_id,
            node.get("name"),
            len(tasks),
            expected,
        )
    log.info(
        "    [тема %s] %s: готово задач %s, страниц %s, время %.1fs",
        theme_id,
        node.get("name"),
        len(tasks),
        len(pages),
        time.monotonic() - t0,
    )
    return tasks


def flatten_nodes(nodes):
    out = []
    for n in sorted(nodes or [], key=lambda x: x.get("id") or 0):
        out.append(n)
        out.extend(flatten_nodes(n.get("sections") or []))
    return out


async def iterate_node_tasks(session, nodes):
    pending = {}
    fetch_idx = 0
    out_idx = 0
    total = len(nodes)
    try:
        while fetch_idx < total and len(pending) < PREFETCH_NODES:
            idx = fetch_idx
            pending[idx] = asyncio.create_task(fetch_node_tasks(session, nodes[idx]))
            fetch_idx += 1
        while out_idx < total:
            fut = pending.pop(out_idx)
            tasks = await fut
            yield nodes[out_idx].get("id"), tasks
            out_idx += 1
            if fetch_idx < total:
                idx = fetch_idx
                pending[idx] = asyncio.create_task(
                    fetch_node_tasks(session, nodes[idx])
                )
                fetch_idx += 1
    finally:
        for fut in pending.values():
            fut.cancel()


async def write_task_node(f, node, level, seq):
    got_id, tasks = await seq.__anext__()
    if got_id != node.get("id"):
        raise RuntimeError(
            f"Нарушен порядок задач: ожидался раздел {node.get('id')}, получен {got_id}"
        )
    pad = "  " * level
    plain = {
        k: node.get(k)
        for k in (
            "id",
            "name",
            "parent_id",
            "exam_position",
            "sort_order",
            "task_count",
            "total_task_count",
        )
    }
    f.write(pad + json.dumps(plain, ensure_ascii=False, separators=(",", ":"))[:-1])
    f.write(',"tasks":[')
    if tasks:
        f.write("\n")
        for i, task in enumerate(tasks):
            f.write(
                pad
                + "  "
                + json.dumps(task, ensure_ascii=False, separators=(",", ":"))
            )
            f.write(",\n" if i + 1 < len(tasks) else "\n")
        f.write(pad + "  ]")
    else:
        f.write("]")
    f.write(',"sections":[')
    sections = sorted(node.get("sections") or [], key=lambda x: x.get("id") or 0)
    if sections:
        f.write("\n")
        for i, child in enumerate(sections):
            await write_task_node(f, child, level + 1, seq)
            f.write(",\n" if i + 1 < len(sections) else "\n")
        f.write(pad + "  ]")
    else:
        f.write("]")
    f.write("}")


async def write_task_target(f, target, level, session):
    pad = "  " * level
    inner = "  " * (level + 1)
    header = {k: target.get(k) for k in ("id", "name", "label")}
    f.write(pad + json.dumps(header, ensure_ascii=False, separators=(",", ":"))[:-1])
    f.write(',"topics":[')
    topics = sorted(target.get("topics") or [], key=lambda x: x.get("id") or 0)
    if topics:
        f.write("\n")
        nodes = flatten_nodes(topics)
        seq = iterate_node_tasks(session, nodes)
        try:
            for i, topic in enumerate(topics):
                await write_task_node(f, topic, level + 1, seq)
                f.write(",\n" if i + 1 < len(topics) else "\n")
        finally:
            await seq.aclose()
        f.write(inner + "]")
    else:
        f.write("]")
    f.write("}")


async def write_tasks_json(session, result):
    t0 = time.monotonic()
    with open(TASKS_FILE, "w", encoding="utf-8") as f:
        f.write('{\n  "all_subjects": ')
        json.dump(
            result.get("all_subjects") or [],
            f,
            ensure_ascii=False,
            separators=(",", ":"),
        )
        f.write(',\n  "targets": [\n')
        targets = sorted(
            result.get("targets") or [], key=lambda x: x.get("id") or 0
        )
        for i, target in enumerate(targets):
            log.info(
                "  старт сбора задач по предмету id=%s %s",
                target.get("id"),
                target.get("name"),
            )
            await write_task_target(f, target, 2, session)
            f.write(",\n" if i + 1 < len(targets) else "\n")
            log.info(
                "  завершён сбор задач по предмету id=%s %s (прошло %.1fs)",
                target.get("id"),
                target.get("name"),
                time.monotonic() - t0,
            )
        f.write("  ]\n}\n")
    size = os.path.getsize(TASKS_FILE)
    log.info(
        "Записано → %s (%.1f МБ, %.1fs)",
        TASKS_FILE,
        size / (1024 * 1024),
        time.monotonic() - t0,
    )


async def main():
    global sem
    setup_logging()
    sem = asyncio.Semaphore(SEM_LIMIT)
    token = load_token()
    headers = dict(HEADERS)
    headers["Authorization"] = "Bearer " + token

    timeout = aiohttp.ClientTimeout(total=60, connect=15)
    connector = aiohttp.TCPConnector(limit=50, limit_per_host=50)

    async with aiohttp.ClientSession(
        headers=headers, timeout=timeout, connector=connector
    ) as session:
        log.info("=" * 78)
        log.info("ВСЕ ПРЕДМЕТЫ И ИХ ID")
        log.info("=" * 78)
        subjects = await fetch_subjects(session)
        targets = pick_targets(subjects)
        target_ids = {t["id"] for t in targets}

        for s in subjects:
            mark = ""
            if s.get("Id") in target_ids:
                label = next(t["label"] for t in targets if t["id"] == s.get("Id"))
                mark = "  ★ ЦЕЛЕВОЙ: " + label
            hidden = " [hidden]" if s.get("IsHidden") else ""
            log.info(
                "  id=%s %s %s%s%s",
                s.get("Id"),
                s.get("Type") or "-",
                s.get("Name"),
                hidden,
                mark,
            )

        log.info("=" * 78)
        log.info("ЦЕЛЕВЫЕ ПРЕДМЕТЫ")
        log.info("=" * 78)
        for t in targets:
            log.info("  id=%s %s — %s", t["id"], t["name"], t["label"])
        if not targets:
            log.error("Целевые предметы не найдены — завершаю.")
            return

        collected = await asyncio.gather(
            *[collect_subject(session, t) for t in targets]
        )

        result = {
            "all_subjects": sorted(
                [
                    {
                        "id": s.get("Id"),
                        "name": s.get("Name"),
                        "slug": s.get("Slug"),
                        "type": s.get("Type"),
                        "is_hidden": bool(s.get("IsHidden")),
                        "is_deactivated": bool(s.get("IsDeactivated")),
                        "is_target": s.get("Id") in target_ids,
                    }
                    for s in subjects
                ],
                key=lambda s: s["id"] or 0,
            ),
            "targets": [],
        }

        for t, topics in sorted(collected, key=lambda x: x[0]["id"] or 0):
            result["targets"].append(
                {
                    "id": t["id"],
                    "name": t["name"],
                    "label": t["label"],
                    "topics": sorted(topics, key=lambda n: n["id"] or 0),
                }
            )

        write_structure_json(result)
        write_structure_short(result)
        log.info("Сохранено → %s", STRUCTURE_FILE)
        log.info("Сохранено → %s", SHORT_STRUCTURE_FILE)

        log.info("=" * 78)
        log.info("ИТОГО ПО ЦЕЛЕВЫМ ПРЕДМЕТАМ")
        log.info("=" * 78)
        for tgt in result["targets"]:
            topics = tgt["topics"]

            def count_nodes(nodes):
                c = 0
                for n in nodes:
                    c += 1 + count_nodes(n.get("sections") or [])
                return c

            def count_tasks_rec(nodes):
                c = 0
                for n in nodes:
                    c += n.get("task_count", 0) + count_tasks_rec(
                        n.get("sections") or []
                    )
                return c

            n_sections = count_nodes(topics) - len(topics)
            n_tasks = count_tasks_rec(topics)
            log.info(
                "  %s (id=%s) [%s]: %s заданий ЕГЭ, %s разделов, "
                "%s задач (сумма task_count по всем узлам)",
                tgt["name"],
                tgt["id"],
                tgt["label"],
                len(topics),
                n_sections,
                n_tasks,
            )

        log.info("=" * 78)
        log.info("СБОР ЗАДАЧ, РЕШЕНИЙ, ОТВЕТОВ И КАРТИНОК")
        log.info("=" * 78)
        await write_tasks_json(session, result)
        log.info("Готово.")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        logging.getLogger("shkolkovo").error("Прервано.")
