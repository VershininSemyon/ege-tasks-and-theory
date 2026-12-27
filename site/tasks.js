const DATA_BASE = 'tasks';
const PAGE_SIZE = 20;
const SEARCH_BATCH = 30;
const SECTION_CACHE_LIMIT = 6;
const SEARCH_INDEX_CACHE_LIMIT = 2;
const PROGRESS_KEY = 'ege_tasks_progress_v1';
const ANSWER_PLACEHOLDER_RE = /^(?:доказательство|задача\s+на\s+доказательство|test|ответ\s+не\s+указан)$/i;

const ICONS = {
  caret: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'
};

const SUBJECT_STYLES = {
  1: { color: '#e8590c', grad: 'linear-gradient(135deg, #ff8a3d, #e64c12)', icon: '∑' },
  2: { color: '#2f5bea', grad: 'linear-gradient(135deg, #5b86ff, #2f5bea)', icon: 'Аа' },
  4: { color: '#0f8a7d', grad: 'linear-gradient(135deg, #2bb6a6, #0b7a6e)', icon: '⚛' },
  30: { color: '#7c3aed', grad: 'linear-gradient(135deg, #9d6bff, #6d28d9)', icon: '</>' }
};

const el = {
  homeBtn: document.getElementById('homeBtn'),
  subjectSelect: document.getElementById('subjectSelect'),
  topbarInfo: document.getElementById('topbarInfo'),
  welcomeView: document.getElementById('welcomeView'),
  welcomeStats: document.getElementById('welcomeStats'),
  welcomeCards: document.getElementById('welcomeCards'),
  welcomeNote: document.getElementById('welcomeNote'),
  workspace: document.getElementById('workspace'),
  sidebarTitle: document.getElementById('sidebarTitle'),
  sidebarProgress: document.getElementById('sidebarProgress'),
  searchInput: document.getElementById('searchInput'),
  searchClear: document.getElementById('searchClear'),
  searchStatus: document.getElementById('searchStatus'),
  tree: document.getElementById('tree'),
  content: document.getElementById('content'),
  sectionView: document.getElementById('sectionView'),
  sectionHeader: document.getElementById('sectionHeader'),
  progressPanel: document.getElementById('progressPanel'),
  tasksContainer: document.getElementById('tasksContainer'),
  pagination: document.getElementById('pagination'),
  searchView: document.getElementById('searchView'),
  searchHeader: document.getElementById('searchHeader'),
  searchResults: document.getElementById('searchResults'),
  searchMore: document.getElementById('searchMore'),
  toast: document.getElementById('toast')
};

const state = {
  index: null,
  subjects: new Map(),
  stats: new Map(),
  trees: new Map(),
  sid: null,
  sectionId: null,
  page: 1,
  taskId: null,
  q: '',
  sectionCache: new Map(),
  sectionPending: new Map(),
  sectionLoadToken: 0,
  currentTasks: null,
  currentSectionKey: null,
  filter: 'all',
  progressIndexes: new Map(),
  progressPending: new Map(),
  searchIndexes: new Map(),
  search: {
    token: 0,
    query: '',
    loading: false,
    error: null,
    results: [],
    tokens: [],
    type: 'text',
    note: '',
    idMiss: null,
    idTarget: null,
    shown: 0
  },
  toastTimer: null,
  toastHideTimer: null,
  lastHash: ''
};

let searchTimer = null;

function fmt(value) {
  const n = Number(value || 0);
  return n.toLocaleString('ru-RU');
}

function plural(n, forms) {
  const abs = Math.abs(Number(n) || 0);
  const a = abs % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b > 1 && b < 5) return forms[1];
  if (b === 1) return forms[0];
  return forms[2];
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function safeUrl(value, allowMailto) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return '';
  try {
    const url = new URL(raw, location.href);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    if (allowMailto && url.protocol === 'mailto:') return url.href;
  } catch (err) {
    return '';
  }
  return '';
}

const pendingDataFiles = new Map();

window.__SHK_DATA_LOAD__ = function (key, data) {
  const pending = pendingDataFiles.get(key);
  if (!pending) return;
  pendingDataFiles.delete(key);
  pending.resolve(data);
};

function loadDataFile(relPath) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    let settled = false;
    const finish = (err, data) => {
      if (settled) return;
      settled = true;
      pendingDataFiles.delete(relPath);
      script.onload = null;
      script.onerror = null;
      if (script.parentNode) script.parentNode.removeChild(script);
      if (err) reject(err);
      else resolve(data);
    };
    pendingDataFiles.set(relPath, {
      resolve: (data) => finish(null, data),
      reject: (err) => finish(err)
    });
    script.onload = () => {
      finish(new Error('Некорректный формат файла данных: ' + relPath));
    };
    script.onerror = () => {
      finish(new Error('Не удалось загрузить файл данных: ' + relPath));
    };
    script.src = DATA_BASE + '/' + relPath + '.js';
    document.head.appendChild(script);
  });
}

function toPositiveInt(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const i = Math.floor(n);
  return i > 0 ? i : null;
}

function isNarrow() {
  return window.matchMedia('(max-width: 900px)').matches;
}

function revealContentIfNarrow() {
  if (!isNarrow()) return;
  requestAnimationFrame(() => {
    el.content.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function scrollContentTop() {
  if (isNarrow()) {
    el.content.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } else {
    el.content.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function normalizeSearch(value) {
  return String(value == null ? '' : value)
    .toLocaleLowerCase('ru-RU')
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseIdQuery(query) {
  const m = String(query || '').trim().match(/^(?:id\s*[:№#]?\s*|#|№\s*)?(\d+)$/i);
  return m ? Number(m[1]) : null;
}

function showToast(message, kind) {
  el.toast.textContent = message;
  el.toast.className = 'toast' + (kind === 'error' ? ' toast--error' : '');
  el.toast.hidden = false;
  clearTimeout(state.toastTimer);
  clearTimeout(state.toastHideTimer);
  requestAnimationFrame(() => el.toast.classList.add('is-visible'));
  state.toastTimer = setTimeout(() => {
    el.toast.classList.remove('is-visible');
    state.toastHideTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, 220);
  }, 3200);
}

const ALLOWED_TAGS = new Set([
  'p', 'br', 'div', 'span', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
  'colgroup', 'col', 'ul', 'ol', 'li', 'b', 'strong', 'i', 'em', 'u', 's', 'sub', 'sup',
  'blockquote', 'pre', 'code', 'hr', 'a', 'figure', 'figcaption', 'h1', 'h2', 'h3', 'h4',
  'h5', 'h6', 'center', 'small', 'big', 'dl', 'dt', 'dd'
]);

const DROP_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select',
  'textarea', 'meta', 'link', 'noscript', 'svg', 'math', 'template', 'audio', 'video',
  'source', 'canvas', 'base'
]);

const GLOBAL_ATTRS = new Set(['class', 'style', 'dir', 'title']);
const ALIGN_RE = /^(left|right|center|justify)$/i;
const VALIGN_RE = /^(top|middle|bottom|baseline)$/i;
const TAG_ATTRS = {
  img: new Set(['src', 'alt', 'width', 'height']),
  a: new Set(['href']),
  td: new Set(['colspan', 'rowspan', 'align', 'valign', 'width', 'height']),
  th: new Set(['colspan', 'rowspan', 'align', 'valign', 'width', 'height']),
  table: new Set(['border', 'cellspacing', 'cellpadding', 'width', 'align']),
  col: new Set(['width', 'span']),
  colgroup: new Set(['width', 'span']),
  ol: new Set(['start', 'type']),
  li: new Set(['value']),
  p: new Set(['align']),
  div: new Set(['align']),
  h1: new Set(['align']),
  h2: new Set(['align']),
  h3: new Set(['align']),
  h4: new Set(['align']),
  h5: new Set(['align']),
  h6: new Set(['align'])
};

const STYLE_PROPS = new Set([
  'color', 'background-color', 'text-align', 'vertical-align', 'white-space', 'font-weight',
  'font-style', 'text-decoration', 'list-style-type', 'border-collapse', 'border-color',
  'border-style', 'border-width', 'border', 'background', 'text-indent', 'padding-left',
  'padding-right', 'margin-left', 'margin-right', 'width', 'height', 'letter-spacing',
  'line-height', 'font-size'
]);
const STYLE_VALUE_RE = /^[#(),.%\-\w\s]+$/;
const STYLE_BAD_RE = /url\s*\(|expression|javascript|@import/i;

const htmlParser = new DOMParser();

function sanitizeStyle(value) {
  const out = [];
  for (const part of String(value || '').split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (!STYLE_PROPS.has(prop) || !val || val.length > 80) continue;
    if (!STYLE_VALUE_RE.test(val) || STYLE_BAD_RE.test(val)) continue;
    out.push(prop + ':' + val);
  }
  return out.join(';');
}

function buildSanitizedElement(src, tag) {
  const out = document.createElement(tag);
  const extra = TAG_ATTRS[tag];
  for (const attr of Array.from(src.attributes)) {
    const name = attr.name.toLowerCase();
    const value = attr.value;
    if (name.startsWith('on')) continue;
    if (!GLOBAL_ATTRS.has(name) && !(extra && extra.has(name))) continue;
    if (name === 'class') {
      const cls = value.trim().slice(0, 300);
      if (cls) out.setAttribute('class', cls);
    } else if (name === 'style') {
      const css = sanitizeStyle(value);
      if (css) out.setAttribute('style', css);
    } else if (name === 'dir') {
      if (/^(ltr|rtl|auto)$/i.test(value.trim())) out.setAttribute('dir', value.trim().toLowerCase());
    } else if (name === 'title') {
      out.setAttribute('title', value.slice(0, 500));
    } else if (name === 'align') {
      if (ALIGN_RE.test(value.trim())) out.setAttribute('align', value.trim().toLowerCase());
    } else if (name === 'valign') {
      if (VALIGN_RE.test(value.trim())) out.setAttribute('valign', value.trim().toLowerCase());
    } else if (name === 'src') {
      const url = safeUrl(value);
      if (!url) return null;
      out.setAttribute('src', url);
    } else if (name === 'href') {
      const url = safeUrl(value, true);
      if (url) {
        out.setAttribute('href', url);
        out.setAttribute('target', '_blank');
        out.setAttribute('rel', 'noopener noreferrer');
      }
    } else if (name === 'alt') {
      out.setAttribute('alt', value.slice(0, 1000));
    } else if (name === 'width' || name === 'height') {
      const v = value.trim();
      if (/^\d{1,4}(px|%)?$/i.test(v)) out.setAttribute(name, v);
    } else if (name === 'colspan' || name === 'rowspan' || name === 'span' || name === 'start' || name === 'value' || name === 'border' || name === 'cellspacing' || name === 'cellpadding') {
      const v = value.trim();
      if (/^\d{1,4}$/.test(v)) out.setAttribute(name, v);
    } else if (name === 'type') {
      const v = value.trim();
      if (/^[a-zA-Z0-9]{1,2}$/.test(v)) out.setAttribute(name, v);
    }
  }
  return out;
}

function appendSanitized(node, out) {
  if (node.nodeType === 3) {
    out.appendChild(document.createTextNode(node.nodeValue || ''));
    return;
  }
  if (node.nodeType !== 1) return;
  const tag = node.tagName.toLowerCase();
  if (DROP_TAGS.has(tag)) return;
  if (!ALLOWED_TAGS.has(tag)) {
    for (const child of Array.from(node.childNodes)) appendSanitized(child, out);
    return;
  }
  const clean = buildSanitizedElement(node, tag);
  if (!clean) return;
  if (tag === 'img') {
    clean.setAttribute('loading', 'lazy');
    clean.setAttribute('decoding', 'async');
    clean.setAttribute('referrerpolicy', 'no-referrer');
    if (!clean.hasAttribute('alt')) clean.setAttribute('alt', '');
    out.appendChild(clean);
    return;
  }
  if (tag === 'br' || tag === 'hr') {
    out.appendChild(clean);
    return;
  }
  for (const child of Array.from(node.childNodes)) appendSanitized(child, clean);
  out.appendChild(clean);
}

function sanitizeHtml(raw) {
  if (!raw) return '';
  try {
    const doc = htmlParser.parseFromString('<!DOCTYPE html><html><body>' + raw + '</body></html>', 'text/html');
    if (!doc || !doc.body) return '';
    const out = document.createElement('div');
    for (const child of Array.from(doc.body.childNodes)) appendSanitized(child, out);
    return out.innerHTML;
  } catch (err) {
    console.warn('Не удалось очистить HTML', err);
    return '';
  }
}

function htmlHasContent(raw) {
  if (!raw) return false;
  const text = String(raw).replace(/<!--[\s\S]*?-->/g, ' ');
  if (/<(?:img|table|hr|figure)\b/i.test(text)) return true;
  const stripped = text
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xA0;/gi, ' ')
    .replace(/&[a-z#0-9]+;/gi, 'x')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped.length > 0;
}

let progressStorageWarned = false;

function createEmptyProgress() {
  return { version: 1, results: {}, bestStreak: 0, currentStreak: 0, updatedAt: 0 };
}

function normalizeProgressRecord(rec) {
  if (!rec) return null;
  if (rec === 'ok' || rec === 'err') {
    return { status: rec, attempts: 1, correct: rec === 'ok' ? 1 : 0 };
  }
  if (typeof rec !== 'object') return null;
  const status = rec.status === 'ok' || rec.status === 'err' ? rec.status : null;
  if (!status) return null;
  const attempts = Math.max(1, Math.floor(Number(rec.attempts) || 1));
  const correct = Math.min(attempts, Math.max(0, Math.floor(Number(rec.correct) || 0)));
  return { status, attempts, correct };
}

function loadProgress() {
  const empty = createEmptyProgress();
  let raw = null;
  try {
    raw = window.localStorage.getItem(PROGRESS_KEY);
  } catch (err) {
    return empty;
  }
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return empty;
    const results = {};
    const source = parsed.results && typeof parsed.results === 'object' ? parsed.results : {};
    for (const [id, value] of Object.entries(source)) {
      const rec = normalizeProgressRecord(value);
      if (rec) results[String(id)] = rec;
    }
    return {
      version: 1,
      results,
      bestStreak: Math.max(0, Math.floor(Number(parsed.bestStreak) || 0)),
      currentStreak: Math.max(0, Math.floor(Number(parsed.currentStreak) || 0)),
      updatedAt: Number(parsed.updatedAt) || 0
    };
  } catch (err) {
    return empty;
  }
}

const progress = loadProgress();

function saveProgress() {
  progress.updatedAt = Date.now();
  try {
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
    return true;
  } catch (err) {
    if (!progressStorageWarned) {
      progressStorageWarned = true;
      console.warn('Не удалось сохранить прогресс в localStorage', err);
    }
    return false;
  }
}

function getProgressRecord(taskId) {
  return progress.results[String(taskId)] || null;
}

function applyTaskResult(taskId, status) {
  const key = String(taskId);
  const prev = progress.results[key];
  const rec = prev ? { status: prev.status, attempts: prev.attempts, correct: prev.correct } : { status, attempts: 0, correct: 0 };
  rec.attempts += 1;
  if (status === 'ok') {
    rec.status = 'ok';
    rec.correct += 1;
    progress.currentStreak = Math.max(0, Math.floor(Number(progress.currentStreak) || 0)) + 1;
    progress.bestStreak = Math.max(Math.floor(Number(progress.bestStreak) || 0), progress.currentStreak);
  } else {
    rec.status = 'err';
    progress.currentStreak = 0;
  }
  progress.results[key] = rec;
  saveProgress();
}

function summarizeTaskList(items) {
  const list = Array.isArray(items) ? items : [];
  let solved = 0;
  let errors = 0;
  let attempts = 0;
  let correct = 0;
  for (const item of list) {
    const id = item && typeof item === 'object' ? item.id : item;
    const rec = getProgressRecord(id);
    if (!rec) continue;
    attempts += rec.attempts;
    correct += rec.correct;
    if (rec.status === 'ok') solved += 1;
    else if (rec.status === 'err') errors += 1;
  }
  const total = list.length;
  return {
    total,
    solved,
    errors,
    todo: total - solved,
    attempts,
    correct,
    accuracy: attempts ? Math.round((correct / attempts) * 100) : 0
  };
}

function countSolvedTotal() {
  let solved = 0;
  for (const rec of Object.values(progress.results)) {
    if (rec && rec.status === 'ok') solved += 1;
  }
  return solved;
}

function summarizeProgressIds(ids) {
  const list = Array.isArray(ids) ? ids : [];
  let solved = 0;
  let errors = 0;
  let attempts = 0;
  let correct = 0;
  for (const id of list) {
    const rec = getProgressRecord(id);
    if (!rec) continue;
    attempts += rec.attempts;
    correct += rec.correct;
    if (rec.status === 'ok') solved += 1;
    else if (rec.status === 'err') errors += 1;
  }
  const total = list.length;
  const exact = total ? (solved / total) * 100 : 0;
  const pct = total && solved === total ? 100 : Math.min(99, Math.round(exact));
  return {
    total,
    solved,
    errors,
    todo: total - solved,
    attempts,
    correct,
    accuracy: attempts ? Math.round((correct / attempts) * 100) : 0,
    pct,
    barPct: solved > 0 ? Math.max(1, exact) : 0
  };
}

function getOverallStatsSummary() {
  let total = 0;
  for (const subject of state.subjects.values()) {
    const stat = state.stats.get(subject.id) || {};
    total += Math.floor(Number(stat.unique_tasks) || 0);
  }
  let solved = 0;
  let attempts = 0;
  let correct = 0;
  for (const rec of Object.values(progress.results)) {
    if (!rec) continue;
    attempts += rec.attempts;
    correct += rec.correct;
    if (rec.status === 'ok') solved += 1;
  }
  const exact = total ? (solved / total) * 100 : 0;
  return {
    total,
    solved,
    attempts,
    correct,
    accuracy: attempts ? Math.round((correct / attempts) * 100) : 0,
    pct: total && solved === total ? 100 : Math.min(99, Math.round(exact)),
    barPct: solved > 0 ? Math.max(1, exact) : 0,
    bestStreak: Math.max(Math.floor(Number(progress.bestStreak) || 0), Math.floor(Number(progress.currentStreak) || 0))
  };
}

function buildSubjectProgressIndex(tree, payload) {
  const source = payload && payload.sections && typeof payload.sections === 'object' ? payload.sections : {};
  const direct = new Map();
  const allSet = new Set();
  for (const [key, value] of Object.entries(source)) {
    const nid = Number(key);
    if (!Number.isFinite(nid)) continue;
    const ids = [];
    const seen = new Set();
    for (const rawId of Array.isArray(value) ? value : []) {
      const id = Number(rawId);
      if (!Number.isFinite(id) || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
      allSet.add(id);
    }
    direct.set(nid, ids);
  }
  const nodes = new Map();
  function walk(node) {
    const set = new Set(direct.get(node.id) || []);
    for (const child of node.sections || []) {
      const childSet = walk(child);
      for (const id of childSet) set.add(id);
    }
    if (set.size) nodes.set(node.id, Array.from(set));
    return set;
  }
  for (const root of (tree && tree.roots) || []) walk(root);
  return { nodes, allIds: Array.from(allSet) };
}

function getSubjectProgressIndex(sid) {
  return sid ? state.progressIndexes.get(sid) || null : null;
}

function getNodeProgress(sid, nodeId) {
  const index = getSubjectProgressIndex(sid);
  if (!index) return null;
  const ids = index.nodes.get(nodeId);
  if (!ids) return null;
  return summarizeProgressIds(ids);
}

function getSubjectProgressSummary(sid) {
  const index = getSubjectProgressIndex(sid);
  if (!index) return null;
  return summarizeProgressIds(index.allIds);
}

function ensureSubjectProgress(sid) {
  const index = getSubjectProgressIndex(sid);
  if (index) return Promise.resolve(index);
  if (state.progressPending.has(sid)) return state.progressPending.get(sid);
  const tree = state.trees.get(sid);
  if (!tree) return Promise.resolve(null);
  const promise = loadDataFile('subjects/' + sid + '/progress')
    .then((payload) => {
      const built = buildSubjectProgressIndex(tree, payload);
      state.progressIndexes.set(sid, built);
      if (state.sid === sid) refreshProgressUi();
      return built;
    })
    .catch((err) => {
      console.warn('Не удалось загрузить данные прогресса', err);
      const fallback = { nodes: new Map(), allIds: [] };
      state.progressIndexes.set(sid, fallback);
      if (state.sid === sid) refreshProgressUi();
      return fallback;
    })
    .finally(() => {
      state.progressPending.delete(sid);
    });
  state.progressPending.set(sid, promise);
  return promise;
}

function generalStatsHtml(cards) {
  return cards.map((card) =>
    '<div class="general-stat">' +
      '<span class="general-stat-label">' + escapeHtml(card.label) + '</span>' +
      '<b class="general-stat-value">' + card.value + '</b>' +
      (card.sub ? '<span class="general-stat-sub">' + escapeHtml(card.sub) + '</span>' : '') +
    '</div>'
  ).join('');
}

function subjectGeneralStatsHtml(subject, summary) {
  const stat = state.stats.get(subject.id) || {};
  const total = summary && summary.total ? summary.total : Math.floor(Number(stat.unique_tasks) || 0);
  const solvedValue = summary ? fmt(summary.solved) : '…';
  const accuracyValue = summary ? (summary.attempts ? fmt(summary.accuracy) + '%' : '—') : '…';
  const pct = summary && total ? Math.round((summary.solved / total) * 100) : 0;
  const bestStreak = Math.max(Math.floor(Number(progress.bestStreak) || 0), Math.floor(Number(progress.currentStreak) || 0));
  return generalStatsHtml([
    { label: 'Всего в базе', value: fmt(total), sub: 'уникальных задач' },
    { label: 'Решено верно', value: solvedValue, sub: summary ? 'из ' + fmt(total) + ' · ' + pct + '%' : 'загрузка…' },
    { label: 'Точность', value: accuracyValue, sub: 'по всем попыткам' },
    { label: 'Лучшая серия', value: fmt(bestStreak) + ' <span class="general-stat-fire" aria-hidden="true">🔥</span>', sub: 'верных ответов подряд' }
  ]);
}

function overallGeneralStatsHtml(summary) {
  return generalStatsHtml([
    { label: 'Всего в базе', value: fmt(summary.total), sub: 'уникальных задач' },
    { label: 'Решено верно', value: fmt(summary.solved), sub: 'из ' + fmt(summary.total) + ' · ' + summary.pct + '%' },
    { label: 'Точность', value: summary.attempts ? fmt(summary.accuracy) + '%' : '—', sub: 'по всем попыткам' },
    { label: 'Лучшая серия', value: fmt(summary.bestStreak) + ' <span class="general-stat-fire" aria-hidden="true">🔥</span>', sub: 'верных ответов подряд' }
  ]);
}

function decodeHtmlEntities(value) {
  const ta = document.createElement('textarea');
  ta.innerHTML = String(value == null ? '' : value);
  return ta.value;
}

function cleanAnswerText(raw) {
  if (raw == null) return '';
  let text = String(raw).replace(/\r\n?/g, '\n');
  if (/<[a-z][\s\S]*?>/i.test(text)) {
    text = text
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|tr|h[1-6]|section|article)>/gi, '\n')
      .replace(/<li\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
    text = decodeHtmlEntities(text);
  } else {
    text = decodeHtmlEntities(text);
  }
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function isPlaceholderAnswer(text) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  return !flat || ANSWER_PLACEHOLDER_RE.test(flat);
}

function getAnswerText(task) {
  const cache = getTaskHtmlCache(task);
  if (cache.answerText === null) {
    cache.answerText = cleanAnswerText(task && task.answer ? task.answer.text : '');
  }
  return cache.answerText;
}

function isCheckableAnswer(task) {
  if (!task || task.answer_is_proof) return false;
  const text = getAnswerText(task);
  return !isPlaceholderAnswer(text);
}

function getAnswerVariants(task) {
  const cache = getTaskHtmlCache(task);
  if (cache.answerVariants === null) {
    const text = getAnswerText(task);
    if (!text || isPlaceholderAnswer(text)) {
      cache.answerVariants = [];
    } else {
      const type = Number(task && task.answer_type_id);
      const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
      if ((type === 5 || type === 11) && lines.length > 1) cache.answerVariants = lines;
      else cache.answerVariants = [lines.join('\n')];
    }
  }
  return cache.answerVariants;
}

function answerUsesMultilineInput(task) {
  const cache = getTaskHtmlCache(task);
  if (cache.answerMultilineInput === null) {
    const type = Number(task && task.answer_type_id);
    if (type === 5 || type === 11) {
      cache.answerMultilineInput = false;
    } else {
      const variants = getAnswerVariants(task);
      cache.answerMultilineInput = variants.length === 1 && variants[0].includes('\n');
    }
  }
  return cache.answerMultilineInput;
}

const ANSWER_HOMOGLYPHS = {
  a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м',
  o: 'о', p: 'р', t: 'т', x: 'х', y: 'у'
};

function normalizeAnswer(value) {
  let s = String(value == null ? '' : value).toLocaleLowerCase('ru-RU');
  s = s.replace(/[\u00a0\u2007\u202f]/g, ' ');
  s = s.replace(/[−–—―]/g, '-');
  s = s.replace(/[«»„“”‟]/g, '"').replace(/[’‘`]/g, "'");
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/\s*([,.;:!?])\s*/g, '$1');
  s = s.replace(/(\d),(?=\d)/g, '$1.');
  s = s.replace(/ё/g, 'е');
  s = s.replace(/[abcehkmoptxy]/g, (ch) => ANSWER_HOMOGLYPHS[ch] || ch);
  s = s.replace(/^["']+|["']+$/g, '');
  s = s.replace(/[.,;:]+$/g, '');
  return s.replace(/\s+/g, ' ').trim();
}

function canonicalNumber(value) {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return null;
  let sign = match[1];
  const intPart = match[2].replace(/^0+(?=\d)/, '');
  const fracPart = (match[3] || '').replace(/0+$/, '');
  if (sign && intPart === '0' && !fracPart) sign = '';
  return sign + intPart + (fracPart ? '.' + fracPart : '');
}

function answersMatch(expected, actual) {
  const e = normalizeAnswer(expected);
  const a = normalizeAnswer(actual);
  if (!e || !a) return false;
  if (e === a) return true;
  const eCompact = e.replace(/\s+/g, '');
  const aCompact = a.replace(/\s+/g, '');
  if (eCompact === aCompact) return true;
  const eNum = canonicalNumber(eCompact);
  const aNum = canonicalNumber(aCompact);
  if (eNum !== null && aNum !== null && eNum === aNum) return true;
  return false;
}

function checkTaskAnswer(task, value) {
  if (!String(value == null ? '' : value).trim()) return { status: 'empty', correct: false };
  const variants = getAnswerVariants(task);
  if (!variants.length) return { status: 'manual', correct: false };
  const correct = variants.some((variant) => answersMatch(variant, value));
  return { status: correct ? 'ok' : 'err', correct };
}

const htmlCache = new WeakMap();

function getTaskHtmlCache(task) {
  let cache = htmlCache.get(task);
  if (!cache) {
    cache = {
      content: null,
      condition: null,
      solution: null,
      alts: null,
      criteria: null,
      answer: null,
      answerType: null,
      answerText: null,
      answerVariants: null,
      answerMultilineInput: null
    };
    htmlCache.set(task, cache);
  }
  return cache;
}

function ensureConditionHtml(task) {
  const cache = getTaskHtmlCache(task);
  if (cache.condition === null) {
    const cond = task.condition || {};
    const contentHtml = cond.content && cond.content.html;
    cache.content = contentHtml && htmlHasContent(contentHtml) ? sanitizeHtml(contentHtml) : '';
    cache.condition = cond.html && htmlHasContent(cond.html) ? sanitizeHtml(cond.html) : '';
  }
  return cache;
}

function ensureSolutionHtml(task) {
  const cache = getTaskHtmlCache(task);
  if (cache.solution === null) {
    const sol = task.solution || {};
    cache.solution = sol.html && htmlHasContent(sol.html) ? sanitizeHtml(sol.html) : '';
    const alts = Array.isArray(task.alternative_solutions) ? task.alternative_solutions : [];
    cache.alts = alts
      .map((item) => (item && item.html && htmlHasContent(item.html) ? sanitizeHtml(item.html) : ''))
      .filter(Boolean);
    const criteria = task.criteria || {};
    cache.criteria = criteria.html && htmlHasContent(criteria.html) ? sanitizeHtml(criteria.html) : '';
  }
  return cache;
}

function ensureAnswerHtml(task) {
  const cache = getTaskHtmlCache(task);
  if (cache.answer === null) {
    const answer = task.answer || {};
    if (answer.html && htmlHasContent(answer.html)) {
      cache.answerType = 'html';
      cache.answer = sanitizeHtml(answer.html);
    } else if (answer.text && String(answer.text).trim()) {
      cache.answerType = 'text';
      cache.answer = String(answer.text).trim();
    } else {
      cache.answerType = 'empty';
      cache.answer = '';
    }
  }
  return cache;
}

function hasAnySolution(task) {
  if (htmlHasContent((task.solution || {}).html)) return true;
  const alts = Array.isArray(task.alternative_solutions) ? task.alternative_solutions : [];
  return alts.some((item) => item && htmlHasContent(item.html));
}

function buildSolutionHtml(task) {
  const cache = ensureSolutionHtml(task);
  const parts = [];
  if (cache.solution) parts.push('<div class="rich">' + cache.solution + '</div>');
  for (const alt of cache.alts) {
    parts.push('<div class="panel-sub"><h4>Другой способ решения</h4><div class="rich">' + alt + '</div></div>');
  }
  if (cache.criteria) {
    parts.push('<details class="criteria-details"><summary>Критерии оценивания</summary><div class="rich">' + cache.criteria + '</div></details>');
  }
  return parts.length ? parts.join('') : '<p class="muted">Решение не указано.</p>';
}

function htmlVisibleText(html) {
  try {
    const doc = htmlParser.parseFromString('<!doctype html><html><body>' + html, 'text/html');
    return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  } catch (err) {
    return '';
  }
}

function buildAnswerHtml(task) {
  const cache = ensureAnswerHtml(task);
  const plain = getAnswerText(task);
  const hasPlain = !isPlaceholderAnswer(plain);
  const parts = [];
  if (hasPlain) parts.push('<div class="answer-text">' + escapeHtml(plain) + '</div>');
  if (cache.answerType === 'html' && cache.answer) {
    let skipHtml = false;
    if (hasPlain) {
      const flatPlain = plain.replace(/\s+/g, ' ').trim().toLocaleLowerCase('ru-RU');
      const flatHtml = htmlVisibleText(cache.answer).toLocaleLowerCase('ru-RU');
      const hasMedia = /<(?:img|table)\b/i.test(cache.answer);
      skipHtml = !hasMedia && flatHtml === flatPlain;
    }
    if (!skipHtml) parts.push('<div class="rich">' + cache.answer + '</div>');
  } else if (cache.answerType === 'text' && !hasPlain) {
    const cleaned = cleanAnswerText(cache.answer);
    if (cleaned) parts.push('<div class="answer-text">' + escapeHtml(cleaned) + '</div>');
  }
  if (parts.length) return parts.join('');
  const fallback = hasAnySolution(task)
    ? 'Развёрнутый ответ приведён в решении.'
    : 'Ответ не указан.';
  return '<p class="muted">' + fallback + '</p>';
}

function buildFilesHtml(files) {
  if (!Array.isArray(files) || !files.length) return '';
  const valid = [];
  for (const item of files) {
    if (!item) continue;
    const url = safeUrl(item.url);
    if (!url) continue;
    valid.push({ url, name: String(item.name || 'Файл') });
  }
  if (!valid.length) return '';
  const links = valid
    .map((f) => '<a class="file-link" href="' + escapeHtml(f.url) + '" target="_blank" rel="noopener noreferrer">' + ICONS.file + '<span>' + escapeHtml(f.name) + '</span></a>')
    .join('');
  return '<div class="task-files"><span class="task-files-label">Файлы:</span>' + links + '</div>';
}

function buildSolverHtml(task) {
  const id = String(task.id);
  if (!isCheckableAnswer(task)) {
    return '<div class="task-solver task-solver--manual" data-solver>' +
      '<div class="solver-head"><span class="solver-label">Развёрнутый ответ</span></div>' +
      '<p class="solver-manual-note">Эта задача проверяется по решению и критериям. Сверьте свой ответ с решением, затем отметьте результат.</p>' +
      '<div class="solver-manual-actions">' +
      '<button type="button" class="task-btn btn-self-ok" data-self-result="ok">Решил(а) верно</button>' +
      '<button type="button" class="task-btn btn-self-err" data-self-result="err">Есть ошибка</button>' +
      '</div>' +
      '<div class="solver-feedback" data-solver-feedback role="status" aria-live="polite" hidden></div>' +
      '</div>';
  }
  const multiline = answerUsesMultilineInput(task);
  const inputId = 'answer-' + id;
  const placeholder = multiline ? 'Введите ответ (можно несколько строк)…' : 'Введите ответ…';
  const input = multiline
    ? '<textarea class="solver-input solver-input--multiline" id="' + escapeHtml(inputId) + '" rows="3" data-solver-input placeholder="' + placeholder + '" spellcheck="false" autocomplete="off"></textarea>'
    : '<input class="solver-input" id="' + escapeHtml(inputId) + '" type="text" data-solver-input placeholder="' + placeholder + '" spellcheck="false" autocomplete="off">';
  return '<div class="task-solver" data-solver>' +
    '<div class="solver-head"><label class="solver-label" for="' + escapeHtml(inputId) + '">Ваш ответ</label>' +
    '<span class="solver-hint">' + (multiline ? 'Enter — проверить, Shift+Enter — новая строка' : 'Enter — проверить') + '</span></div>' +
    '<div class="solver-row">' + input +
    '<button type="button" class="task-btn btn-check" data-solver-check>Проверить</button></div>' +
    '<div class="solver-feedback" data-solver-feedback role="status" aria-live="polite" hidden></div>' +
    '</div>';
}

function syncCardProgress(card, task) {
  if (!card || !task) return;
  const rec = getProgressRecord(task.id);
  const badge = card.querySelector('[data-task-state]');
  card.classList.toggle('task-card--solved', !!rec && rec.status === 'ok');
  card.classList.toggle('task-card--error', !!rec && rec.status === 'err');
  if (!badge) return;
  if (!rec) {
    badge.hidden = true;
    badge.textContent = '';
    badge.className = 'task-state';
    return;
  }
  badge.hidden = false;
  badge.textContent = rec.status === 'ok' ? 'Решено' : 'Ошибка';
  badge.className = 'task-state task-state--' + rec.status;
}

function setSolverFeedback(card, kind, message) {
  const feedback = card.querySelector('[data-solver-feedback]');
  if (!feedback) return;
  feedback.hidden = false;
  feedback.className = 'solver-feedback solver-feedback--' + kind;
  feedback.textContent = message;
}

function handleSolverCheck(card, task) {
  const input = card.querySelector('[data-solver-input]');
  if (!input) return;
  const raw = input.value;
  if (!raw.trim()) {
    setSolverFeedback(card, 'warn', 'Введите ответ, чтобы проверить.');
    input.focus();
    return;
  }
  const result = checkTaskAnswer(task, raw);
  if (result.correct) {
    applyTaskResult(task.id, 'ok');
    input.classList.remove('is-wrong');
    input.classList.add('is-correct');
    setSolverFeedback(card, 'ok', 'Верно! Задача отмечена как решённая.');
  } else {
    applyTaskResult(task.id, 'err');
    input.classList.remove('is-correct');
    input.classList.add('is-wrong');
    setSolverFeedback(card, 'err', 'Неверно. Попробуйте ещё раз или откройте решение.');
  }
  syncCardProgress(card, task);
  notifyProgressChanged();
}

function handleSelfResult(card, task, result) {
  const ok = result === 'ok';
  applyTaskResult(task.id, ok ? 'ok' : 'err');
  setSolverFeedback(card, ok ? 'ok' : 'err', ok
    ? 'Отмечено: задача решена верно.'
    : 'Отмечено: в задаче есть ошибка. Проверьте решение и попробуйте снова.');
  syncCardProgress(card, task);
  notifyProgressChanged();
}

function notifyProgressChanged() {
  if (state.sid) {
    updateSubjectChrome();
    renderTree();
    renderProgressPanel();
  } else {
    renderWelcome();
  }
}

function refreshProgressUi() {
  const subject = getSubject();
  if (!subject) {
    renderWelcome();
    return;
  }
  updateSubjectChrome();
  renderTree();
  if (state.q) return;
  if (state.sectionId) {
    const tree = getTree();
    const node = tree ? tree.nodes.get(state.sectionId) : null;
    if (node && (node.task_count || 0) === 0) renderFolderOverview(node, tree);
    else renderProgressPanel();
  } else {
    renderSubjectOverview(subject);
  }
}

function updateSidebarProgress() {
  if (!el.sidebarProgress) return;
  const subject = getSubject();
  if (!subject) {
    el.sidebarProgress.hidden = true;
    el.sidebarProgress.innerHTML = '';
    el.sidebarProgress.classList.remove('is-complete');
    return;
  }
  const summary = getSubjectProgressSummary(subject.id);
  if (!summary || !summary.total) {
    el.sidebarProgress.hidden = true;
    el.sidebarProgress.innerHTML = '';
    el.sidebarProgress.classList.remove('is-complete');
    return;
  }
  const complete = summary.solved === summary.total;
  el.sidebarProgress.hidden = false;
  el.sidebarProgress.classList.toggle('is-complete', complete);
  el.sidebarProgress.innerHTML =
    '<div class="sidebar-progress-head"><span>Общий прогресс по темам</span><b>' + summary.pct + '%</b></div>' +
    '<div class="sidebar-progress-bar" role="progressbar" aria-label="Общий прогресс по предмету" aria-valuemin="0" aria-valuemax="' + summary.total + '" aria-valuenow="' + summary.solved + '"><span style="width:' + summary.barPct.toFixed(2) + '%"></span></div>' +
    '<div class="sidebar-progress-sub">Решено ' + fmt(summary.solved) + ' из ' + fmt(summary.total) + '</div>';
}

function renderProgressPanel() {
  if (!el.progressPanel) return;
  const tasks = state.currentTasks || [];
  if (!tasks.length || el.sectionView.hidden) {
    el.progressPanel.hidden = true;
    el.progressPanel.innerHTML = '';
    return;
  }
  const summary = summarizeTaskList(tasks);
  const pct = summary.total ? Math.round((summary.solved / summary.total) * 100) : 0;
  const currentStreak = Math.max(0, Math.floor(Number(progress.currentStreak) || 0));
  const bestStreak = Math.max(currentStreak, Math.floor(Number(progress.bestStreak) || 0));
  const noProgress = summary.solved === 0 && summary.errors === 0 && summary.attempts === 0;
  const filterBtn = (key, label, count) => {
    const active = state.filter === key;
    return '<button type="button" class="filter-btn' + (active ? ' is-active' : '') + '" data-task-filter="' + key + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
      label + ' <span class="filter-count">' + fmt(count) + '</span></button>';
  };
  el.progressPanel.innerHTML =
    '<div class="progress-head">' +
      '<div><div class="progress-title">Прогресс по разделу</div>' +
      '<div class="progress-sub">Решено ' + fmt(summary.solved) + ' из ' + fmt(summary.total) + ' · ' + pct + '%</div></div>' +
      '<div class="progress-streak" title="Текущая и лучшая серия верных ответов">Серия: <b>' + fmt(currentStreak) + '</b> <span>лучшая ' + fmt(bestStreak) + '</span></div>' +
    '</div>' +
    '<div class="progress-bar" role="progressbar" aria-label="Решено задач в разделе" aria-valuemin="0" aria-valuemax="' + summary.total + '" aria-valuenow="' + summary.solved + '"><span style="width:' + pct + '%"></span></div>' +
    '<div class="progress-stats">' +
      '<span>Решено <b>' + fmt(summary.solved) + '</b></span>' +
      '<span>Ошибки <b>' + fmt(summary.errors) + '</b></span>' +
      '<span>Точность <b>' + fmt(summary.accuracy) + '%</b></span>' +
      '<span>Попыток <b>' + fmt(summary.attempts) + '</b></span>' +
    '</div>' +
    '<div class="progress-controls">' +
      '<div class="filter-group" role="group" aria-label="Фильтр задач">' +
        filterBtn('all', 'Все', summary.total) +
        filterBtn('todo', 'Нерешённые', summary.todo) +
        filterBtn('err', 'С ошибками', summary.errors) +
      '</div>' +
      '<button type="button" class="progress-reset" data-reset-section' + (noProgress ? ' disabled' : '') + '>Сбросить раздел</button>' +
    '</div>';
  el.progressPanel.hidden = false;
}

function resetSectionProgress() {
  const tasks = state.currentTasks || [];
  if (!tasks.length) return;
  let removed = 0;
  for (const task of tasks) {
    const key = String(task.id);
    if (progress.results[key]) {
      delete progress.results[key];
      removed += 1;
    }
  }
  if (!removed) {
    showToast('В этом разделе пока нет сохранённого прогресса');
    return;
  }
  progress.currentStreak = 0;
  saveProgress();
  state.filter = 'all';
  state.page = 1;
  state.taskId = null;
  syncHash(true);
  renderTasksPage({ targetTaskId: null, scrollTop: false });
  updateSubjectChrome();
  renderTree();
  showToast('Прогресс раздела сброшен');
}

function getFilteredSectionTasks() {
  const tasks = state.currentTasks || [];
  if (state.filter === 'todo') {
    return tasks.filter((task) => {
      const rec = getProgressRecord(task.id);
      return !rec || rec.status !== 'ok';
    });
  }
  if (state.filter === 'err') {
    return tasks.filter((task) => {
      const rec = getProgressRecord(task.id);
      return !!rec && rec.status === 'err';
    });
  }
  return tasks;
}

function buildTaskCard(task) {
  const cond = ensureConditionHtml(task);
  const id = task.id;
  const name = task.name ? String(task.name) : '';
  const sources = Array.isArray(task.sources) ? task.sources.filter(Boolean).map(String) : [];
  const card = document.createElement('article');
  card.className = 'task-card';
  card.dataset.taskId = String(id);

  let html = '<header class="task-head"><span class="task-id">ID ' + escapeHtml(String(id)) + '</span>';
  if (name) html += '<span class="task-name">' + escapeHtml(name) + '</span>';
  html += '<span class="task-state" data-task-state hidden></span>';
  html += '</header>';
  if (cond.content) {
    html += '<div class="task-passage"><div class="task-passage-label">Текст</div><div class="rich">' + cond.content + '</div></div>';
  }
  html += '<div class="rich task-condition">' + (cond.condition || '<p class="muted">Условие не указано.</p>') + '</div>';
  html += buildFilesHtml(task.files);
  html += buildSolverHtml(task);
  html += '<div class="task-actions">' +
    '<button type="button" class="task-btn btn-solution" data-panel="solution" aria-expanded="false">' + ICONS.chevron + '<span class="task-btn-label">Показать решение</span></button>' +
    '<button type="button" class="task-btn btn-answer" data-panel="answer" aria-expanded="false">' + ICONS.chevron + '<span class="task-btn-label">Показать ответ</span></button>' +
    (sources.length ? '<span class="task-source-note">Источник: ' + escapeHtml(sources.join(', ')) + '</span>' : '') +
    '</div>';
  html += '<div class="task-panels" hidden>' +
    '<section class="panel panel-solution" hidden><h3 class="panel-title">Решение</h3><div class="panel-body"></div></section>' +
    '<section class="panel panel-answer" hidden><h3 class="panel-title">Ответ</h3><div class="panel-body"></div></section>' +
    '</div>';
  card.innerHTML = html;

  for (const btn of card.querySelectorAll('.task-btn[data-panel]')) {
    btn.addEventListener('click', () => toggleTaskPanel(card, task, btn.dataset.panel, btn));
  }
  const solverInput = card.querySelector('[data-solver-input]');
  if (solverInput) {
    const checkBtn = card.querySelector('[data-solver-check]');
    if (checkBtn) checkBtn.addEventListener('click', () => handleSolverCheck(card, task));
    solverInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        handleSolverCheck(card, task);
      }
    });
  }
  for (const btn of card.querySelectorAll('[data-self-result]')) {
    btn.addEventListener('click', () => handleSelfResult(card, task, btn.dataset.selfResult));
  }
  syncCardProgress(card, task);
  return card;
}

function toggleTaskPanel(card, task, kind, btn) {
  const panel = card.querySelector(kind === 'solution' ? '.panel-solution' : '.panel-answer');
  const panels = card.querySelector('.task-panels');
  const label = btn.querySelector('.task-btn-label');
  if (!panel || !panels || !label) return;
  const opening = panel.hidden;
  if (opening) {
    if (!panel.dataset.filled) {
      panel.querySelector('.panel-body').innerHTML = kind === 'solution' ? buildSolutionHtml(task) : buildAnswerHtml(task);
      panel.dataset.filled = '1';
    }
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    label.textContent = kind === 'solution' ? 'Скрыть решение' : 'Скрыть ответ';
  } else {
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    label.textContent = kind === 'solution' ? 'Показать решение' : 'Показать ответ';
  }
  panels.hidden = !panels.querySelector('.panel:not([hidden])');
}

function getSubject() {
  return state.sid ? state.subjects.get(state.sid) || null : null;
}

function getTree() {
  return state.sid ? state.trees.get(state.sid) || null : null;
}

function buildTree(subject) {
  const nodes = new Map();
  const parents = new Map();
  function walk(list, parentId) {
    for (const node of list || []) {
      nodes.set(node.id, node);
      parents.set(node.id, parentId);
      walk(node.sections || [], node.id);
    }
  }
  walk(subject.topics || [], 0);
  return { roots: subject.topics || [], nodes, parents, expanded: new Set() };
}

function isNodeVisible(node) {
  if (!node) return false;
  if ((node.task_count || 0) > 0) return true;
  return (node.sections || []).some(isNodeVisible);
}

function getVisibleChildren(node) {
  return (node && node.sections ? node.sections : []).filter(isNodeVisible);
}

function nodeHasVisibleChildren(node) {
  return getVisibleChildren(node).length > 0;
}

function ensureAncestorsExpanded(nodeId) {
  const tree = getTree();
  if (!tree) return;
  let cur = tree.parents.get(nodeId);
  let guard = 0;
  while (cur && guard++ < 100) {
    tree.expanded.add(cur);
    cur = tree.parents.get(cur);
  }
}

function toggleExpanded(nodeId, force) {
  const tree = getTree();
  if (!tree) return;
  const open = typeof force === 'boolean' ? force : !tree.expanded.has(nodeId);
  if (open) tree.expanded.add(nodeId);
  else tree.expanded.delete(nodeId);
  renderTree();
}

function scrollActiveTreeIntoView() {
  const active = el.tree.querySelector('.tree-row.is-active');
  if (!active) return;
  const navRect = el.tree.getBoundingClientRect();
  const rect = active.getBoundingClientRect();
  if (rect.top < navRect.top + 8) el.tree.scrollTop -= navRect.top + 8 - rect.top;
  else if (rect.bottom > navRect.bottom - 8) el.tree.scrollTop += rect.bottom - navRect.bottom + 8;
}

function buildTreeNodeLi(tree, node) {
  const children = getVisibleChildren(node);
  const hasChildren = children.length > 0;
  const hasOwn = (node.task_count || 0) > 0;
  const expanded = hasChildren && tree.expanded.has(node.id);
  const active = state.sectionId === node.id;
  const li = document.createElement('li');
  li.className = 'tree-node';

  const row = document.createElement('div');
  row.className = 'tree-row' + (active ? ' is-active' : '');

  if (hasChildren) {
    const caret = document.createElement('button');
    caret.type = 'button';
    caret.className = 'tree-caret';
    caret.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    caret.setAttribute('aria-label', expanded ? 'Свернуть подразделы' : 'Показать подразделы');
    caret.title = expanded ? 'Свернуть подразделы' : 'Показать подразделы';
    caret.innerHTML = ICONS.caret;
    caret.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleExpanded(node.id);
    });
    row.appendChild(caret);
  } else {
    const spacer = document.createElement('span');
    spacer.className = 'tree-caret-spacer';
    row.appendChild(spacer);
  }

  const label = document.createElement('button');
  label.type = 'button';
  label.className = 'tree-label';
  let tip = 'Задач в разделе: ' + fmt(node.task_count || 0);
  if (hasChildren) tip += '; всего с подразделами: ' + fmt(node.total_task_count || 0);
  const nodeProgress = getNodeProgress(state.sid, node.id);
  if (nodeProgress && nodeProgress.total) {
    tip += '; решено: ' + fmt(nodeProgress.solved) + ' из ' + fmt(nodeProgress.total) + ' (' + nodeProgress.pct + '%)';
  }
  label.title = tip;

  const main = document.createElement('span');
  main.className = 'tree-label-main';
  const topRow = document.createElement('span');
  topRow.className = 'tree-label-row';

  const text = document.createElement('span');
  text.className = 'tree-label-text';
  text.textContent = node.name || 'Раздел ' + node.id;
  topRow.appendChild(text);

  const badge = document.createElement('span');
  badge.className = 'tree-count';
  badge.textContent = fmt(hasOwn ? node.task_count : node.total_task_count || 0);
  topRow.appendChild(badge);
  main.appendChild(topRow);

  if (nodeProgress && nodeProgress.total) {
    const progressRow = document.createElement('span');
    progressRow.className = 'tree-progress-row' + (nodeProgress.solved === nodeProgress.total ? ' is-complete' : '');
    const bar = document.createElement('span');
    bar.className = 'tree-progress-bar';
    const fill = document.createElement('span');
    fill.style.width = nodeProgress.barPct.toFixed(2) + '%';
    bar.appendChild(fill);
    const value = document.createElement('span');
    value.className = 'tree-progress-pct';
    value.textContent = nodeProgress.pct + '%';
    progressRow.appendChild(bar);
    progressRow.appendChild(value);
    main.appendChild(progressRow);
  }

  label.appendChild(main);

  label.addEventListener('click', () => {
    if (hasOwn) selectSection(node.id, { push: true });
    else if (hasChildren) toggleExpanded(node.id, true);
  });
  row.appendChild(label);
  li.appendChild(row);

  if (expanded) {
    const ul = document.createElement('ul');
    ul.className = 'tree-children';
    for (const child of children) {
      const childLi = buildTreeNodeLi(tree, child);
      if (childLi) ul.appendChild(childLi);
    }
    li.appendChild(ul);
  }
  return li;
}

function renderTree() {
  const tree = getTree();
  if (!tree) {
    el.tree.innerHTML = '';
    return;
  }
  const roots = tree.roots.filter(isNodeVisible);
  if (!roots.length) {
    el.tree.innerHTML = '<div class="empty-inline">Разделы не найдены</div>';
    return;
  }
  const root = document.createElement('ul');
  root.className = 'tree-root';
  for (const node of roots) {
    const li = buildTreeNodeLi(tree, node);
    if (li) root.appendChild(li);
  }
  el.tree.replaceChildren(root);
  requestAnimationFrame(scrollActiveTreeIntoView);
}

function getNodePath(nodeId) {
  const tree = getTree();
  if (!tree) return [];
  const path = [];
  let cur = tree.nodes.get(nodeId);
  let guard = 0;
  while (cur && guard++ < 100) {
    path.unshift(cur);
    const parentId = tree.parents.get(cur.id);
    if (!parentId) break;
    cur = tree.nodes.get(parentId);
  }
  return path;
}

function getPathLabel(nodeId) {
  const path = getNodePath(nodeId);
  if (path.length) return path.map((node) => node.name || ('Раздел ' + node.id)).join(' / ');
  return 'Раздел ' + nodeId;
}

function buildBreadcrumbs(node) {
  const subject = getSubject();
  if (!subject) return '';
  const parts = [];
  parts.push('<button type="button" class="crumb" data-crumb-overview>' + escapeHtml(subject.label || subject.name || 'Предмет') + '</button>');
  const path = getNodePath(node.id);
  for (let i = 0; i < path.length; i++) {
    parts.push('<span class="crumb-sep" aria-hidden="true">/</span>');
    const item = path[i];
    const name = escapeHtml(item.name || ('Раздел ' + item.id));
    if (i === path.length - 1) parts.push('<span class="crumb-current">' + name + '</span>');
    else parts.push('<button type="button" class="crumb" data-section-id="' + item.id + '">' + name + '</button>');
  }
  return '<nav class="breadcrumbs" aria-label="Навигация по разделам">' + parts.join('') + '</nav>';
}

function renderSectionHeader(node, info) {
  const loading = !!(info && info.loading);
  const total = info && Number.isFinite(info.total) ? info.total : (node.task_count || 0);
  const metas = [];
  if (loading) metas.push('<span class="meta-pill"><span class="spinner" style="width:12px;height:12px;border-width:2px"></span> Загружаю задачи…</span>');
  metas.push('<span class="meta-pill"><b>' + fmt(total) + '</b> ' + plural(total, ['задача', 'задачи', 'задач']) + '</span>');
  if (!loading && info && info.filteredTotal != null) {
    metas.push('<span class="meta-pill">По фильтру <b>' + fmt(info.filteredTotal) + '</b></span>');
  }
  if (!loading && info && info.totalPages > 1) {
    metas.push('<span class="meta-pill">Страница <b>' + info.page + '</b> из <b>' + info.totalPages + '</b></span>');
    metas.push('<span class="meta-pill">Показаны <b>' + info.start + '–' + info.end + '</b></span>');
  }
  el.sectionHeader.innerHTML = buildBreadcrumbs(node) +
    '<h1 class="section-title">' + escapeHtml(node.name || 'Раздел') + '</h1>' +
    '<div class="section-meta">' + metas.join('') + '</div>';
}

function showSectionView() {
  el.searchView.hidden = true;
  el.sectionView.hidden = false;
  el.searchMore.innerHTML = '';
}

function showSearchView() {
  el.sectionView.hidden = true;
  el.searchView.hidden = false;
}

function updateSubjectChrome() {
  const subject = getSubject();
  if (!subject) {
    el.subjectSelect.value = '';
    el.topbarInfo.innerHTML = '';
    el.sidebarTitle.textContent = 'Разделы';
    updateSidebarProgress();
    document.title = 'Банк задач ЕГЭ — Школково';
    return;
  }
  el.subjectSelect.value = String(subject.id);
  el.sidebarTitle.textContent = subject.label || subject.name || 'Разделы';
  const stat = state.stats.get(subject.id) || {};
  const sections = stat.sections || 0;
  const solvedTotal = countSolvedTotal();
  el.topbarInfo.innerHTML = '<span class="stat-chip"><b>' + fmt(stat.occurrences || 0) + '</b> задач</span>' +
    '<span class="stat-chip"><b>' + fmt(sections) + '</b> ' + plural(sections, ['раздел', 'раздела', 'разделов']) + '</span>' +
    '<span class="stat-chip"><b>' + fmt(stat.unique_tasks || 0) + '</b> уникальных</span>' +
    '<span class="stat-chip stat-chip--progress" title="Решено задач за всё время"><span aria-hidden="true">✓</span> <b>' + fmt(solvedTotal) + '</b> решено</span>';
  updateSidebarProgress();
  document.title = (subject.label || subject.name || 'Предмет') + ' — Банк задач ЕГЭ';
}

function showWelcomeScreen() {
  el.welcomeView.hidden = false;
  el.workspace.hidden = true;
  document.body.classList.remove('is-workspace');
  el.subjectSelect.value = '';
  el.topbarInfo.innerHTML = '';
  el.sidebarTitle.textContent = 'Разделы';
  el.tree.innerHTML = '';
  el.sectionHeader.innerHTML = '';
  if (el.progressPanel) {
    el.progressPanel.hidden = true;
    el.progressPanel.innerHTML = '';
  }
  el.tasksContainer.innerHTML = '';
  el.pagination.innerHTML = '';
  el.sectionView.hidden = false;
  el.searchView.hidden = true;
  el.searchHeader.innerHTML = '';
  el.searchResults.innerHTML = '';
  el.searchMore.innerHTML = '';
  el.searchStatus.hidden = true;
  el.searchStatus.innerHTML = '';
  updateSidebarProgress();
  renderWelcome();
  document.title = 'Банк задач ЕГЭ — Школково';
  window.scrollTo(0, 0);
}

function showWorkspaceScreen() {
  const wasWelcome = !el.welcomeView.hidden;
  el.welcomeView.hidden = true;
  el.workspace.hidden = false;
  document.body.classList.add('is-workspace');
  if (wasWelcome) window.scrollTo(0, 0);
}

function clearSearchUi() {
  state.q = '';
  el.searchInput.value = '';
  el.searchClear.hidden = true;
  clearTimeout(searchTimer);
  state.search.token++;
  state.search.query = '';
  state.search.loading = false;
  state.search.error = null;
  state.search.results = [];
  state.search.tokens = [];
  state.search.note = '';
  state.search.idMiss = null;
  state.search.idTarget = null;
  state.search.shown = 0;
  el.searchStatus.hidden = true;
  el.searchStatus.innerHTML = '';
}

function updateSearchStatus() {
  if (!state.q) {
    el.searchStatus.hidden = true;
    el.searchStatus.innerHTML = '';
    return;
  }
  const st = state.search;
  if (st.loading) {
    el.searchStatus.hidden = false;
    el.searchStatus.innerHTML = '<span class="spinner"></span><span>Загружаю индекс поиска…</span>';
    return;
  }
  if (st.error) {
    el.searchStatus.hidden = false;
    el.searchStatus.innerHTML = '<span class="search-status-error">Не удалось загрузить индекс</span>';
    return;
  }
  let text = '';
  if (st.query === state.q) {
    text = st.results.length ? 'Найдено: ' + fmt(st.results.length) : 'Ничего не найдено';
  }
  if (!text) {
    el.searchStatus.hidden = true;
    el.searchStatus.innerHTML = '';
    return;
  }
  el.searchStatus.hidden = false;
  el.searchStatus.textContent = text;
}

function renderWelcome() {
  const subjects = Array.from(state.subjects.values());
  const overall = getOverallStatsSummary();
  if (el.welcomeStats) el.welcomeStats.innerHTML = overallGeneralStatsHtml(overall);
  el.welcomeCards.innerHTML = subjects.map((subject) => {
    const style = SUBJECT_STYLES[subject.id] || { color: '#ee641f', grad: 'linear-gradient(135deg, #ff8a3d, #e64c12)', icon: 'ЕГЭ' };
    const stat = state.stats.get(subject.id) || {};
    const tasks = stat.occurrences != null ? stat.occurrences : (stat.unique_tasks || 0);
    const sections = stat.sections || 0;
    const topics = (subject.topics || []).length;
    return '<button type="button" class="subject-card" data-subject-id="' + subject.id + '" style="--card-color:' + style.color + ';--card-grad:' + style.grad + '">' +
      '<span class="subject-card-top"><span class="subject-badge">' + escapeHtml(style.icon) + '</span>' +
      '<span><span class="subject-card-name">' + escapeHtml(subject.label || subject.name || 'Предмет') + '</span>' +
      '<span class="subject-card-sub">' + escapeHtml(subject.name || '') + '</span></span></span>' +
      '<span class="subject-card-stats">' +
      '<span class="subject-stat"><b>' + fmt(tasks) + '</b> ' + plural(tasks, ['задача', 'задачи', 'задач']) + '</span>' +
      '<span class="subject-stat"><b>' + fmt(sections) + '</b> ' + plural(sections, ['раздел', 'раздела', 'разделов']) + '</span>' +
      '<span class="subject-stat"><b>' + fmt(topics) + '</b> ' + plural(topics, ['тема', 'темы', 'тем']) + '</span>' +
      '</span>' +
      '<span class="subject-card-cta"><span>Перейти к задачам</span><span class="arrow">→</span></span>' +
      '</button>';
  }).join('');
  const totalOccurrences = subjects.reduce((sum, subject) => {
    const stat = state.stats.get(subject.id) || {};
    return sum + (stat.occurrences || 0);
  }, 0);
  el.welcomeNote.textContent = 'В базе ' + fmt(overall.total) + ' уникальных задач (' + fmt(totalOccurrences) + ' с учётом повторов в разделах) по ' + subjects.length + ' предметам. Внутри предмета ищите задачу по ID или тексту условия — поиск идёт по всем темам и разделам; решение и ответ открываются по кнопке, а прогресс сохраняется в браузере.';
}

function populateSubjectSelect() {
  const options = ['<option value="">Выберите предмет</option>'];
  for (const subject of state.subjects.values()) {
    options.push('<option value="' + subject.id + '">' + escapeHtml(subject.label || subject.name || 'Предмет') + '</option>');
  }
  el.subjectSelect.innerHTML = options.join('');
}

function overviewCardHtml(node) {
  const children = getVisibleChildren(node);
  const meta = [];
  if ((node.task_count || 0) > 0) {
    meta.push('<span><b>' + fmt(node.task_count) + '</b> ' + plural(node.task_count, ['задача', 'задачи', 'задач']) + '</span>');
  }
  if (children.length) {
    meta.push('<span><b>' + fmt(children.length) + '</b> ' + plural(children.length, ['подраздел', 'подраздела', 'подразделов']) + '</span>');
  }
  if ((node.task_count || 0) === 0 && (node.total_task_count || 0) > 0) {
    meta.push('<span>всего <b>' + fmt(node.total_task_count) + '</b></span>');
  }
  const nodeProgress = getNodeProgress(state.sid, node.id);
  let progressHtml = '';
  if (nodeProgress && nodeProgress.total) {
    progressHtml = '<span class="overview-card-progress' + (nodeProgress.solved === nodeProgress.total ? ' is-complete' : '') + '">' +
      '<span class="overview-card-progress-head"><span>Решено ' + fmt(nodeProgress.solved) + ' из ' + fmt(nodeProgress.total) + '</span><b>' + nodeProgress.pct + '%</b></span>' +
      '<span class="overview-card-bar" role="progressbar" aria-label="Решено задач" aria-valuemin="0" aria-valuemax="' + nodeProgress.total + '" aria-valuenow="' + nodeProgress.solved + '"><span style="width:' + nodeProgress.barPct.toFixed(2) + '%"></span></span>' +
      '</span>';
  }
  return '<button type="button" class="overview-card" data-section-id="' + node.id + '">' +
    '<span class="overview-card-name">' + escapeHtml(node.name || ('Раздел ' + node.id)) + '</span>' +
    '<span class="overview-card-footer">' +
      '<span class="overview-card-meta">' + meta.join('') + '</span>' +
      progressHtml +
    '</span>' +
    '</button>';
}

function renderSubjectOverview(subject) {
  if (!subject) return;
  showSectionView();
  state.currentTasks = null;
  state.currentSectionKey = null;
  state.filter = 'all';
  if (el.progressPanel) {
    el.progressPanel.hidden = true;
    el.progressPanel.innerHTML = '';
  }
  const stat = state.stats.get(subject.id) || {};
  const occurrences = stat.occurrences || 0;
  const sections = stat.sections || 0;
  const topicsAll = (subject.topics || []).length;
  const summary = getSubjectProgressSummary(subject.id);
  const metaHtml = [
    '<span class="meta-pill"><b>' + fmt(occurrences) + '</b> задач в разделах</span>',
    '<span class="meta-pill"><b>' + fmt(sections) + '</b> ' + plural(sections, ['раздел', 'раздела', 'разделов']) + '</span>',
    '<span class="meta-pill"><b>' + fmt(topicsAll) + '</b> ' + plural(topicsAll, ['тема', 'темы', 'тем']) + '</span>'
  ].join('');
  el.sectionHeader.innerHTML = '<section class="overview-hero">' +
    '<div class="overview-kicker">' + escapeHtml(subject.name || 'Предмет') + '</div>' +
    '<h1 class="overview-title">' + escapeHtml(subject.label || subject.name || 'Предмет') + '</h1>' +
    '<p class="overview-desc">Выберите тему в списке слева или в сетке ниже. Внутри темы можно перейти к вложенным разделам, открыть условие, решение и ответ, а также искать по ID или тексту условия через строку поиска. Прогресс по темам сохраняется автоматически.</p>' +
    '<div class="overview-meta">' + metaHtml + '</div>' +
    '<div class="general-stats">' + subjectGeneralStatsHtml(subject, summary) + '</div>' +
    '</section>';
  const topics = (subject.topics || []).filter(isNodeVisible);
  el.tasksContainer.innerHTML = topics.length
    ? '<div class="overview-section-title">Темы и номера заданий</div><div class="overview-grid">' + topics.map(overviewCardHtml).join('') + '</div>'
    : '<div class="empty-state"><h3>В предмете нет разделов</h3><p>Попробуйте выбрать другой предмет.</p></div>';
  el.pagination.innerHTML = '';
}

function renderFolderOverview(node, tree) {
  showSectionView();
  state.currentTasks = null;
  state.currentSectionKey = null;
  state.taskId = null;
  state.page = 1;
  state.filter = 'all';
  if (el.progressPanel) {
    el.progressPanel.hidden = true;
    el.progressPanel.innerHTML = '';
  }
  const children = getVisibleChildren(node);
  const total = node.total_task_count || 0;
  const metas = [
    '<span class="meta-pill"><b>' + fmt(children.length) + '</b> ' + plural(children.length, ['подраздел', 'подраздела', 'подразделов']) + '</span>',
    '<span class="meta-pill"><b>' + fmt(total) + '</b> ' + plural(total, ['задача', 'задачи', 'задач']) + ' всего</span>'
  ];
  el.sectionHeader.innerHTML = buildBreadcrumbs(node) +
    '<h1 class="section-title">' + escapeHtml(node.name || 'Раздел') + '</h1>' +
    '<div class="section-meta">' + metas.join('') + '</div>';
  el.tasksContainer.innerHTML = children.length
    ? '<div class="overview-section-title">Выберите подраздел</div><div class="overview-grid">' + children.map(overviewCardHtml).join('') + '</div>'
    : '<div class="empty-state"><h3>В разделе пока нет задач</h3><p>Выберите другой раздел в дереве слева.</p></div>';
  el.pagination.innerHTML = '';
}

function getSectionTasks(sid, nodeId) {
  const key = sid + ':' + nodeId;
  if (state.sectionCache.has(key)) {
    const data = state.sectionCache.get(key);
    state.sectionCache.delete(key);
    state.sectionCache.set(key, data);
    return Promise.resolve(data);
  }
  if (state.sectionPending.has(key)) return state.sectionPending.get(key);
  const promise = (async () => {
    const data = await loadDataFile('subjects/' + sid + '/sections/' + nodeId);
    if (!Array.isArray(data)) throw new Error('Некорректный формат файла раздела');
    state.sectionCache.set(key, data);
    while (state.sectionCache.size > SECTION_CACHE_LIMIT) {
      const oldest = state.sectionCache.keys().next().value;
      state.sectionCache.delete(oldest);
    }
    return data;
  })().finally(() => {
    state.sectionPending.delete(key);
  });
  state.sectionPending.set(key, promise);
  return promise;
}

async function loadCurrentSection(options) {
  const opts = options || {};
  const highlightTask = opts.highlightTask != null ? Number(opts.highlightTask) : null;
  const sid = state.sid;
  const tree = getTree();
  const nodeId = state.sectionId;
  const node = nodeId && tree ? tree.nodes.get(nodeId) : null;
  if (!sid || !tree || !node) {
    state.currentTasks = null;
    state.currentSectionKey = null;
    const subject = getSubject();
    if (subject) renderSubjectOverview(subject);
    return;
  }
  showSectionView();
  state.currentTasks = null;
  state.currentSectionKey = null;
  state.filter = 'all';
  if (el.progressPanel) {
    el.progressPanel.hidden = true;
    el.progressPanel.innerHTML = '';
  }

  if ((node.task_count || 0) === 0) {
    renderFolderOverview(node, tree);
    syncHash(false);
    revealContentIfNarrow();
    return;
  }

  const token = ++state.sectionLoadToken;
  if (!isNarrow()) el.content.scrollTop = 0;
  renderSectionHeader(node, { loading: true });
  el.pagination.innerHTML = '';
  el.tasksContainer.innerHTML = '<div class="loading-box"><div class="spinner"></div><div>Загружаю задачи раздела…</div></div>';

  let tasks;
  try {
    tasks = await getSectionTasks(sid, node.id);
  } catch (err) {
    if (token !== state.sectionLoadToken || state.sid !== sid || state.sectionId !== node.id || state.q) return;
    console.error('Section load error', err);
    renderSectionHeader(node, { loading: false });
    el.tasksContainer.innerHTML = '<div class="error-state"><h3>Не удалось загрузить раздел</h3><p>' +
      escapeHtml(err && err.message ? err.message : 'Ошибка сети') +
      '</p><button type="button" class="retry-btn" data-retry-section>Повторить</button></div>';
    el.pagination.innerHTML = '';
    revealContentIfNarrow();
    return;
  }

  if (token !== state.sectionLoadToken || state.sid !== sid || state.sectionId !== node.id || state.q) return;

  state.currentTasks = tasks;
  state.currentSectionKey = sid + ':' + node.id;
  let page = Math.max(1, state.page || 1);
  let foundTask = null;
  if (highlightTask != null) {
    const idx = tasks.findIndex((task) => Number(task && task.id) === highlightTask);
    if (idx >= 0) {
      page = Math.floor(idx / PAGE_SIZE) + 1;
      foundTask = highlightTask;
    } else {
      showToast('Задача с ID ' + highlightTask + ' не найдена в этом разделе', 'error');
    }
  }
  const totalPages = Math.max(1, Math.ceil(tasks.length / PAGE_SIZE));
  page = Math.min(Math.max(1, page), totalPages);
  state.page = page;
  state.taskId = foundTask;
  syncHash(false);
  renderTasksPage({ targetTaskId: foundTask, scrollTop: false, fromLoad: true });
  if (foundTask == null) revealContentIfNarrow();
}

function paginationItems(current, total) {
  if (total <= 9) {
    const all = [];
    for (let i = 1; i <= total; i++) all.push(i);
    return all;
  }
  const set = new Set([1, total, current - 1, current, current + 1]);
  if (current <= 4) {
    for (let i = 2; i <= 5; i++) set.add(i);
  }
  if (current >= total - 3) {
    for (let i = total - 4; i < total; i++) set.add(i);
  }
  const sorted = Array.from(set).filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const items = [];
  let prev = 0;
  for (const p of sorted) {
    if (p - prev > 1) items.push('…');
    items.push(p);
    prev = p;
  }
  return items;
}

function renderPagination(total, totalPages, page) {
  if (totalPages <= 1) {
    el.pagination.innerHTML = '';
    return;
  }
  const parts = [];
  parts.push('<button type="button" class="page-btn page-btn--nav" data-page="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + ' aria-label="Предыдущая страница">←<span>Назад</span></button>');
  for (const item of paginationItems(page, totalPages)) {
    if (item === '…') {
      parts.push('<span class="page-ellipsis">…</span>');
    } else {
      const current = item === page;
      parts.push('<button type="button" class="page-btn' + (current ? ' is-current' : '') + '" data-page="' + item + '"' + (current ? ' aria-current="page"' : '') + '>' + item + '</button>');
    }
  }
  parts.push('<button type="button" class="page-btn page-btn--nav" data-page="' + (page + 1) + '"' + (page >= totalPages ? ' disabled' : '') + ' aria-label="Следующая страница"><span>Вперёд</span>→</button>');
  parts.push('<div class="pagination-info">Страница ' + page + ' из ' + totalPages + ' · всего ' + fmt(total) + ' ' + plural(total, ['задача', 'задачи', 'задач']) + '</div>');
  el.pagination.innerHTML = parts.join('');
}

function renderTasksPage(options) {
  const opts = options || {};
  const targetTaskId = opts.targetTaskId != null ? Number(opts.targetTaskId) : null;
  const tree = getTree();
  const node = state.sectionId && tree ? tree.nodes.get(state.sectionId) : null;
  if (!node) return;
  showSectionView();
  const allTasks = state.currentTasks || [];
  const totalAll = allTasks.length;
  const tasks = getFilteredSectionTasks();
  const total = tasks.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, state.page || 1), totalPages);
  state.page = page;
  const startIdx = (page - 1) * PAGE_SIZE;
  const endIdx = Math.min(total, startIdx + PAGE_SIZE);
  const pageTasks = tasks.slice(startIdx, endIdx);
  const start = total ? startIdx + 1 : 0;

  renderSectionHeader(node, {
    loading: false,
    total: totalAll,
    filteredTotal: state.filter !== 'all' ? total : null,
    totalPages,
    page,
    start,
    end: endIdx
  });
  renderProgressPanel();
  if (!totalAll) {
    el.tasksContainer.innerHTML = '<div class="empty-state"><h3>В разделе пока нет задач</h3><p>Выберите другой раздел в дереве слева.</p></div>';
    el.pagination.innerHTML = '';
    return;
  }
  if (!total) {
    el.tasksContainer.innerHTML = '<div class="empty-state"><h3>По выбранному фильтру задач нет</h3>' +
      '<p>Попробуйте переключить фильтр или сбросить прогресс раздела.</p>' +
      '<button type="button" class="retry-btn" data-task-filter="all">Показать все задачи</button></div>';
    el.pagination.innerHTML = '';
    return;
  }
  const frag = document.createDocumentFragment();
  let targetEl = null;
  for (const task of pageTasks) {
    const card = buildTaskCard(task);
    if (targetTaskId != null && Number(task.id) === targetTaskId) {
      card.classList.add('task-card--target');
      targetEl = card;
    }
    frag.appendChild(card);
  }
  el.tasksContainer.replaceChildren(frag);
  renderPagination(total, totalPages, page);
  if (targetEl) {
    requestAnimationFrame(() => {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  } else if (opts.scrollTop) {
    scrollContentTop();
  }
}

function setSectionFilter(filter) {
  if (filter !== 'all' && filter !== 'todo' && filter !== 'err') return;
  if (state.filter === filter) return;
  state.filter = filter;
  state.page = 1;
  state.taskId = null;
  syncHash(true);
  renderTasksPage({ targetTaskId: null, scrollTop: true });
}

function goToPage(page) {
  if (!state.currentTasks || !state.currentSectionKey) return;
  const visibleTasks = getFilteredSectionTasks();
  const totalPages = Math.max(1, Math.ceil(visibleTasks.length / PAGE_SIZE));
  const next = Math.min(Math.max(1, Math.floor(Number(page)) || 1), totalPages);
  if (next === state.page && state.taskId === null) return;
  state.page = next;
  state.taskId = null;
  syncHash(true);
  renderTasksPage({ targetTaskId: null, scrollTop: true });
}

function getSearchIndex(sid) {
  const cached = state.searchIndexes.get(sid);
  if (cached && cached.docs) {
    state.searchIndexes.delete(sid);
    state.searchIndexes.set(sid, cached);
    return Promise.resolve(cached);
  }
  if (cached && cached.promise) return cached.promise;
  const entry = { docs: null, promise: null };
  entry.promise = (async () => {
    const raw = await loadDataFile('subjects/' + sid + '/search');
    if (!Array.isArray(raw)) throw new Error('Некорректный формат поискового индекса');
    const docs = raw.map((item) => {
      const name = String(item && item.n != null ? item.n : '');
      const text = String(item && item.t != null ? item.t : '');
      const hname = normalizeSearch(name);
      const htext = normalizeSearch(text);
      return { id: Number(item && item.i), name, text, sec: Number(item && item.s), hname, htext, hhay: hname + ' ' + htext };
    });
    entry.docs = docs;
    entry.promise = null;
    state.searchIndexes.delete(sid);
    state.searchIndexes.set(sid, entry);
    while (state.searchIndexes.size > SEARCH_INDEX_CACHE_LIMIT) {
      const oldest = state.searchIndexes.keys().next().value;
      state.searchIndexes.delete(oldest);
    }
    return entry;
  })();
  state.searchIndexes.set(sid, entry);
  entry.promise.catch(() => {
    if (state.searchIndexes.get(sid) === entry) state.searchIndexes.delete(sid);
  });
  return entry.promise;
}

function searchDocsByText(docs, query) {
  const qNorm = normalizeSearch(query);
  const tokens = Array.from(new Set(qNorm.split(' ').filter(Boolean)));
  if (!tokens.length) return { docs: [], tokens: [] };
  const matches = [];
  for (const doc of docs) {
    let ok = true;
    for (const token of tokens) {
      if (!doc.hhay.includes(token)) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    let score = 0;
    if (doc.hname.includes(qNorm)) score += 80;
    if (doc.htext.includes(qNorm)) score += 25;
    for (const token of tokens) {
      if (doc.hname.includes(token)) score += 6;
    }
    matches.push({ doc, score });
  }
  matches.sort((a, b) => b.score - a.score || a.doc.id - b.doc.id);
  return { docs: matches.map((m) => m.doc), tokens };
}

function computeSearchResults(entry, query) {
  const idQuery = parseIdQuery(query);
  if (idQuery !== null) {
    const found = entry.docs.find((doc) => doc.id === idQuery);
    if (found) return { type: 'id', docs: [found], tokens: [], idTarget: idQuery, idMiss: null, note: '' };
    const textResult = searchDocsByText(entry.docs, query);
    return {
      type: 'text',
      docs: textResult.docs,
      tokens: textResult.tokens,
      idTarget: null,
      idMiss: idQuery,
      note: 'Задача с ID ' + idQuery + ' не найдена. Показаны совпадения по тексту условия.'
    };
  }
  const result = searchDocsByText(entry.docs, query);
  return { type: 'text', docs: result.docs, tokens: result.tokens, idTarget: null, idMiss: null, note: '' };
}

function runSearch(query) {
  const q = String(query == null ? '' : query).trim();
  if (!state.sid || !q) return;
  const sid = state.sid;
  const token = ++state.search.token;
  state.q = q;
  const st = state.search;
  st.query = q;
  st.loading = true;
  st.error = null;
  st.results = [];
  st.tokens = [];
  st.type = 'text';
  st.note = '';
  st.idMiss = null;
  st.idTarget = null;
  st.shown = 0;
  showSearchView();
  if (!isNarrow()) el.content.scrollTop = 0;
  updateSearchStatus();
  renderSearchView();
  getSearchIndex(sid).then((entry) => {
    if (token !== state.search.token || state.sid !== sid || state.q !== q) return;
    const outcome = computeSearchResults(entry, q);
    st.loading = false;
    st.error = null;
    st.results = outcome.docs;
    st.tokens = outcome.tokens;
    st.type = outcome.type;
    st.note = outcome.note || '';
    st.idMiss = outcome.idMiss;
    st.idTarget = outcome.idTarget;
    st.shown = Math.min(SEARCH_BATCH, outcome.docs.length);
    updateSearchStatus();
    renderSearchView();
  }).catch((err) => {
    if (token !== state.search.token || state.sid !== sid || state.q !== q) return;
    console.error('Search index load error', err);
    st.loading = false;
    st.error = err instanceof Error ? err : new Error(String(err));
    st.results = [];
    st.shown = 0;
    updateSearchStatus();
    renderSearchView();
  });
}

function highlightText(text, tokens) {
  const raw = String(text == null ? '' : text);
  const list = (tokens || []).filter(Boolean);
  if (!list.length) return escapeHtml(raw);
  const pattern = list
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((token) => token.split('').map((ch) => (ch === 'е' || ch === 'ё' ? '[еёЕЁ]' : escapeRegExp(ch))).join(''))
    .join('|');
  let re;
  try {
    re = new RegExp('(' + pattern + ')', 'gi');
  } catch (err) {
    return escapeHtml(raw);
  }
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(raw)) !== null) {
    if (!m[0].length) {
      re.lastIndex++;
      continue;
    }
    out += escapeHtml(raw.slice(last, m.index)) + '<mark>' + escapeHtml(m[0]) + '</mark>';
    last = m.index + m[0].length;
  }
  return out + escapeHtml(raw.slice(last));
}

function makeSnippet(text, tokens) {
  const raw = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  const maxLen = 210;
  const lower = raw.toLowerCase().replace(/ё/g, 'е');
  let pos = -1;
  if (tokens && tokens.length) {
    for (const token of tokens) {
      const p = lower.indexOf(token);
      if (p >= 0 && (pos < 0 || p < pos)) pos = p;
    }
  }
  let start = 0;
  let end = raw.length;
  if (raw.length > maxLen) {
    if (pos >= 0) {
      start = Math.max(0, pos - 65);
      end = Math.min(raw.length, start + maxLen);
      if (end - start < maxLen) start = Math.max(0, end - maxLen);
    } else {
      end = maxLen;
    }
  }
  const snippet = raw.slice(start, end).trim();
  let result = highlightText(snippet, tokens);
  if (start > 0) result = '… ' + result;
  if (end < raw.length) result += ' …';
  return result;
}

function searchItemHtml(doc, index, tokens) {
  const path = getPathLabel(doc.sec);
  const nameHtml = doc.name ? '<span class="search-item-name">' + highlightText(doc.name, tokens) + '</span>' : '';
  const snippet = makeSnippet(doc.text, tokens);
  return '<article class="search-item"><button type="button" class="search-item-btn" data-search-index="' + index + '">' +
    '<span class="search-item-top"><span class="task-id">ID ' + escapeHtml(String(doc.id)) + '</span>' + nameHtml + '</span>' +
    '<span class="search-item-path">' + escapeHtml(path) + '</span>' +
    (snippet ? '<span class="search-item-snippet">' + snippet + '</span>' : '') +
    '</button></article>';
}

function renderSearchMore() {
  const st = state.search;
  const remaining = st.results.length - st.shown;
  if (remaining <= 0) {
    el.searchMore.innerHTML = '';
    return;
  }
  el.searchMore.innerHTML = '<button type="button" class="load-more-btn" data-more-search>Показать ещё ' + Math.min(SEARCH_BATCH, remaining) + '</button>';
}

function renderSearchView() {
  const st = state.search;
  showSearchView();
  const query = st.query || state.q;
  let extra;
  if (st.loading) extra = 'Загружаю индекс поиска…';
  else if (st.error) extra = 'Индекс поиска не загружен.';
  else if (st.type === 'id' && st.idTarget != null) extra = 'Точное совпадение по ID ' + st.idTarget + '.';
  else if (st.note) extra = st.note;
  else if (st.results.length) extra = 'Найдено ' + fmt(st.results.length) + ' ' + plural(st.results.length, ['совпадение', 'совпадения', 'совпадений']) + ' по запросу «' + query + '». Поиск учитывает ID, название и текст условия.';
  else extra = 'По запросу «' + query + '» ничего не найдено. Проверьте ID или попробуйте другой фрагмент текста условия.';
  el.searchHeader.innerHTML = '<div class="overview-kicker">Поиск по предмету</div>' +
    '<h1 class="search-title">Результаты поиска: <span class="search-query">«' + escapeHtml(query) + '»</span></h1>' +
    '<p class="search-summary">' + escapeHtml(extra) + '</p>';

  if (st.loading) {
    el.searchResults.innerHTML = '<div class="loading-box"><div class="spinner"></div><div>Загружаю поисковый индекс предмета…</div><div class="loading-hint">Индекс загружается один раз за сессию и затем ищет мгновенно. Поиск идёт по ID и тексту условий всех тем и разделов.</div></div>';
    el.searchMore.innerHTML = '';
    return;
  }
  if (st.error) {
    el.searchResults.innerHTML = '<div class="error-state"><h3>Не удалось загрузить поисковый индекс</h3><p>' +
      escapeHtml(st.error.message || 'Ошибка сети') +
      '</p><button type="button" class="retry-btn" data-retry-search>Повторить</button></div>';
    el.searchMore.innerHTML = '';
    return;
  }
  if (!st.results.length) {
    const hint = st.idMiss != null
      ? 'Задача с ID ' + st.idMiss + ' не найдена, и совпадений по тексту условия тоже нет.'
      : 'Проверьте ID или попробуйте другой фрагмент текста условия.';
    el.searchResults.innerHTML = '<div class="empty-state"><h3>Ничего не найдено</h3><p>' + escapeHtml(hint) + '</p></div>';
    el.searchMore.innerHTML = '';
    return;
  }
  const shown = Math.min(st.shown, st.results.length);
  el.searchResults.innerHTML = st.results.slice(0, shown).map((doc, index) => searchItemHtml(doc, index, st.tokens)).join('');
  renderSearchMore();
}

function appendMoreSearch() {
  const st = state.search;
  if (st.loading || st.error) return;
  const start = st.shown;
  const end = Math.min(st.results.length, start + SEARCH_BATCH);
  if (end <= start) return;
  const wrap = document.createElement('div');
  wrap.innerHTML = st.results.slice(start, end).map((doc, i) => searchItemHtml(doc, start + i, st.tokens)).join('');
  const frag = document.createDocumentFragment();
  while (wrap.firstChild) frag.appendChild(wrap.firstChild);
  el.searchResults.appendChild(frag);
  st.shown = end;
  renderSearchMore();
}

function openSearchResult(doc) {
  if (!doc) return;
  const tree = getTree();
  if (!tree || !tree.nodes.has(doc.sec)) {
    showToast('Раздел задачи не найден', 'error');
    return;
  }
  clearSearchUi();
  state.sectionId = doc.sec;
  state.page = 1;
  state.taskId = doc.id;
  state.filter = 'all';
  tree.expanded.add(doc.sec);
  ensureAncestorsExpanded(doc.sec);
  syncHash(true);
  renderTree();
  showSectionView();
  if (!isNarrow()) el.content.scrollTop = 0;
  loadCurrentSection({ highlightTask: doc.id });
}

function buildHash() {
  const params = new URLSearchParams();
  if (state.sid) {
    params.set('subject', String(state.sid));
    if (state.sectionId) params.set('section', String(state.sectionId));
    if (state.page > 1) params.set('page', String(state.page));
    if (state.taskId) params.set('task', String(state.taskId));
    if (state.q) params.set('q', state.q);
  }
  return params.toString();
}

function syncHash(push) {
  const hash = buildHash();
  const next = hash ? '#' + hash : '';
  if (push && next === (state.lastHash || '')) return;
  const base = location.pathname + location.search;
  const url = next ? base + next : base;
  try {
    if (push) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
  } catch (err) {
    console.warn('History update failed', err);
  }
  state.lastHash = next;
}

function parseHash(hash) {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  return {
    subject: toPositiveInt(params.get('subject')),
    section: toPositiveInt(params.get('section')),
    page: toPositiveInt(params.get('page')) || 1,
    task: toPositiveInt(params.get('task')),
    q: (params.get('q') || '').trim()
  };
}

function applyHash() {
  const h = parseHash(location.hash);
  const subject = h.subject ? state.subjects.get(h.subject) : null;
  clearTimeout(searchTimer);
  if (!subject) {
    clearSearchUi();
    state.sid = null;
    state.sectionId = null;
    state.page = 1;
    state.taskId = null;
    state.sectionLoadToken++;
    updateSubjectChrome();
    showWelcomeScreen();
    return;
  }
  const tree = state.trees.get(subject.id);
  const sectionId = h.section && tree && tree.nodes.has(h.section) ? h.section : null;
  state.sid = subject.id;
  state.sectionId = sectionId;
  state.page = h.page || 1;
  state.taskId = sectionId ? (h.task || null) : null;
  state.filter = 'all';
  state.q = h.q || '';
  el.searchInput.value = state.q;
  el.searchClear.hidden = !state.q;
  if (sectionId) {
    if (nodeHasVisibleChildren(tree.nodes.get(sectionId))) tree.expanded.add(sectionId);
    ensureAncestorsExpanded(sectionId);
  }
  ensureSubjectProgress(subject.id);
  showWorkspaceScreen();
  updateSubjectChrome();
  renderTree();
  if (state.q) {
    state.sectionLoadToken++;
    runSearch(state.q);
    return;
  }
  state.search.token++;
  state.search.query = '';
  state.search.loading = false;
  state.search.error = null;
  state.search.results = [];
  state.search.tokens = [];
  state.search.note = '';
  state.search.idMiss = null;
  state.search.idTarget = null;
  state.search.shown = 0;
  updateSearchStatus();
  if (sectionId) {
    if (!isNarrow()) el.content.scrollTop = 0;
    loadCurrentSection({ highlightTask: state.taskId });
  } else {
    state.sectionId = null;
    state.page = 1;
    state.taskId = null;
    renderSubjectOverview(subject);
    if (!isNarrow()) el.content.scrollTop = 0;
  }
}

function onLocationChange() {
  const hash = location.hash || '';
  if (hash === state.lastHash) return;
  state.lastHash = hash;
  applyHash();
}

function openSubject(sid, options) {
  const opts = options || {};
  const subject = state.subjects.get(sid);
  if (!subject) return;
  clearTimeout(searchTimer);
  clearSearchUi();
  state.sectionLoadToken++;
  state.sid = subject.id;
  state.sectionId = null;
  state.page = 1;
  state.taskId = null;
  state.filter = 'all';
  ensureSubjectProgress(subject.id);
  showWorkspaceScreen();
  updateSubjectChrome();
  renderTree();
  renderSubjectOverview(subject);
  if (!isNarrow()) el.content.scrollTop = 0;
  if (opts.push !== false) syncHash(true);
}

function openSubjectOverview(push) {
  const subject = getSubject();
  if (!subject) return;
  clearTimeout(searchTimer);
  clearSearchUi();
  state.sectionLoadToken++;
  state.sectionId = null;
  state.page = 1;
  state.taskId = null;
  state.filter = 'all';
  syncHash(push !== false);
  renderTree();
  showSectionView();
  renderSubjectOverview(subject);
  if (!isNarrow()) el.content.scrollTop = 0;
}

function selectSection(nodeId, options) {
  const opts = options || {};
  const push = opts.push !== false;
  const tree = getTree();
  if (!tree) return;
  const node = tree.nodes.get(nodeId);
  if (!node) {
    showToast('Раздел не найден', 'error');
    return;
  }
  clearTimeout(searchTimer);
  if (state.q) clearSearchUi();
  state.sectionId = node.id;
  state.page = 1;
  state.taskId = null;
  state.filter = 'all';
  if (nodeHasVisibleChildren(node)) tree.expanded.add(node.id);
  ensureAncestorsExpanded(node.id);
  syncHash(push);
  renderTree();
  showSectionView();
  if (!isNarrow()) el.content.scrollTop = 0;
  loadCurrentSection({ highlightTask: null });
}

function goHome() {
  clearTimeout(searchTimer);
  clearSearchUi();
  state.sectionLoadToken++;
  state.sid = null;
  state.sectionId = null;
  state.page = 1;
  state.taskId = null;
  state.filter = 'all';
  state.currentTasks = null;
  state.currentSectionKey = null;
  updateSubjectChrome();
  showWelcomeScreen();
  syncHash(true);
}

function commitSearchInput() {
  if (!state.sid) return;
  const raw = el.searchInput.value;
  const q = raw.trim();
  if (q === state.q) {
    el.searchClear.hidden = !raw;
    return;
  }
  const wasSearch = !!state.q;
  state.q = q;
  state.taskId = null;
  if (!wasSearch && q) {
    syncHash(true);
    runSearch(q);
    return;
  }
  if (wasSearch && q) {
    syncHash(false);
    runSearch(q);
    return;
  }
  el.searchClear.hidden = true;
  state.search.token++;
  state.search.query = '';
  state.search.loading = false;
  state.search.error = null;
  state.search.results = [];
  state.search.tokens = [];
  state.search.note = '';
  state.search.idMiss = null;
  state.search.idTarget = null;
  state.search.shown = 0;
  updateSearchStatus();
  syncHash(true);
  if (state.sectionId) {
    if (!isNarrow()) el.content.scrollTop = 0;
    loadCurrentSection({ highlightTask: null });
  } else {
    state.page = 1;
    const subject = getSubject();
    if (subject) renderSubjectOverview(subject);
    if (!isNarrow()) el.content.scrollTop = 0;
  }
}

function handleSearchInput() {
  el.searchClear.hidden = !el.searchInput.value;
  if (!state.sid) return;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(commitSearchInput, 200);
}

function clearSearchInput() {
  clearTimeout(searchTimer);
  el.searchInput.value = '';
  el.searchClear.hidden = true;
  if (!state.sid) return;
  commitSearchInput();
  el.searchInput.focus();
}

function attachListeners() {
  el.homeBtn.addEventListener('click', goHome);

  el.subjectSelect.addEventListener('change', () => {
    const sid = toPositiveInt(el.subjectSelect.value);
    if (sid) openSubject(sid, { push: true });
    else goHome();
  });

  el.welcomeCards.addEventListener('click', (event) => {
    const card = event.target instanceof Element ? event.target.closest('.subject-card[data-subject-id]') : null;
    if (!card) return;
    const sid = toPositiveInt(card.dataset.subjectId);
    if (sid) openSubject(sid, { push: true });
  });

  el.searchInput.addEventListener('input', handleSearchInput);
  el.searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      clearTimeout(searchTimer);
      commitSearchInput();
    } else if (event.key === 'Escape' && el.searchInput.value) {
      event.preventDefault();
      clearSearchInput();
    }
  });
  el.searchClear.addEventListener('click', clearSearchInput);

  el.content.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('[data-crumb-overview]')) {
      openSubjectOverview(true);
      return;
    }
    const crumbSection = target.closest('.crumb[data-section-id]');
    if (crumbSection) {
      const id = toPositiveInt(crumbSection.dataset.sectionId);
      if (id) selectSection(id, { push: true });
      return;
    }
    const card = target.closest('.overview-card[data-section-id]');
    if (card) {
      const id = toPositiveInt(card.dataset.sectionId);
      if (id) selectSection(id, { push: true });
    }
  });

  el.tasksContainer.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('[data-retry-section]')) {
      loadCurrentSection({ highlightTask: state.taskId });
      return;
    }
    const filterBtn = target.closest('[data-task-filter]');
    if (filterBtn) setSectionFilter(filterBtn.dataset.taskFilter);
  });

  el.progressPanel.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const filterBtn = target.closest('[data-task-filter]');
    if (filterBtn) {
      setSectionFilter(filterBtn.dataset.taskFilter);
      return;
    }
    if (target.closest('[data-reset-section]')) resetSectionProgress();
  });

  el.pagination.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('button[data-page]') : null;
    if (!target || target.disabled) return;
    const page = toPositiveInt(target.dataset.page);
    if (page) goToPage(page);
  });

  el.searchResults.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('[data-retry-search]')) {
      runSearch(state.q);
      return;
    }
    const item = target.closest('.search-item-btn[data-search-index]');
    if (!item) return;
    const index = Number(item.dataset.searchIndex);
    const doc = state.search.results[index];
    if (doc) openSearchResult(doc);
  });

  el.searchMore.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-more-search]') : null;
    if (target) appendMoreSearch();
  });

  window.addEventListener('popstate', onLocationChange);
  window.addEventListener('hashchange', onLocationChange);
}

async function init() {
  attachListeners();
  try {
    const index = await loadDataFile('index');
    if (!index || !Array.isArray(index.subjects)) throw new Error('Некорректный формат индексного файла данных');
    state.index = index;
    state.subjects.clear();
    state.stats.clear();
    state.trees.clear();
    for (const subject of index.subjects || []) {
      state.subjects.set(subject.id, subject);
    }
    for (const stat of index.stats || []) {
      state.stats.set(stat.id, stat);
    }
    for (const subject of state.subjects.values()) {
      state.trees.set(subject.id, buildTree(subject));
    }
    populateSubjectSelect();
    renderWelcome();
    state.lastHash = location.hash || '';
    applyHash();
  } catch (err) {
    console.error('Init error', err);
    el.welcomeCards.innerHTML = '<div class="error-state"><h3>Не удалось загрузить сайт</h3><p>' +
      escapeHtml(err && err.message ? err.message : 'Ошибка сети') +
      '</p><button type="button" class="retry-btn" data-reload-page>Обновить страницу</button></div>';
    const retry = el.welcomeCards.querySelector('[data-reload-page]');
    if (retry) retry.addEventListener('click', () => location.reload());
    el.welcomeNote.textContent = 'Проверьте, что папка tasks находится рядом с tasks.html и файлы данных не повреждены.';
    el.welcomeView.hidden = false;
    el.workspace.hidden = true;
  }
}

init();
