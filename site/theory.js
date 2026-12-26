const DATA_BASE = 'theory';
const SECTION_CACHE_LIMIT = 6;

const ICONS = {
  caret: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>'
};

const SUBJECT_STYLES = {
  1: { color: '#e8590c', grad: 'linear-gradient(135deg, #ff8a3d, #e64c12)', icon: '∑' },
  2: { color: '#2f5bea', grad: 'linear-gradient(135deg, #5b86ff, #2f5bea)', icon: 'Аа' },
  4: { color: '#0f8a7d', grad: 'linear-gradient(135deg, #2bb6a6, #0b7a6e)', icon: '⚛' }
};

const el = {
  homeBtn: document.getElementById('homeBtn'),
  subjectSelect: document.getElementById('subjectSelect'),
  topbarInfo: document.getElementById('topbarInfo'),
  welcomeView: document.getElementById('welcomeView'),
  welcomeCards: document.getElementById('welcomeCards'),
  welcomeNote: document.getElementById('welcomeNote'),
  workspace: document.getElementById('workspace'),
  sidebarTitle: document.getElementById('sidebarTitle'),
  sidebarSummary: document.getElementById('sidebarSummary'),
  tree: document.getElementById('tree'),
  content: document.getElementById('content'),
  contentInner: document.getElementById('contentInner'),
  theoryHeader: document.getElementById('theoryHeader'),
  theoryBody: document.getElementById('theoryBody'),
  theoryPager: document.getElementById('theoryPager'),
  toast: document.getElementById('toast')
};

const state = {
  index: null,
  subjects: new Map(),
  stats: new Map(),
  maps: new Map(),
  sid: null,
  themeId: null,
  sectionId: null,
  expanded: new Set(),
  sectionCache: new Map(),
  sectionPending: new Map(),
  sectionLoadToken: 0,
  currentSection: null,
  toastTimer: null,
  toastHideTimer: null,
  lastHash: ''
};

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
      finish(new Error('Некорректный формат файла теории: ' + relPath));
    };
    script.onerror = () => {
      finish(new Error('Не удалось загрузить файл теории: ' + relPath));
    };
    script.src = DATA_BASE + '/' + relPath + '.js';
    document.head.appendChild(script);
  });
}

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

function toPositiveInt(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const i = Math.floor(n);
  return i > 0 ? i : null;
}

function toInt(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback || 0;
  return Math.floor(n);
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

function safeImageUrl(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw) return '';
  if (/^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i.test(raw)) return raw;
  return safeUrl(raw, false);
}

function isNarrow() {
  return window.matchMedia('(max-width: 900px)').matches;
}

function scrollContentTop() {
  if (isNarrow()) el.content.scrollIntoView({ behavior: 'smooth', block: 'start' });
  else el.content.scrollTo({ top: 0, behavior: 'smooth' });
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

const TEX_SYMBOLS = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
  theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', omicron: 'ο',
  pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'φ',
  varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ',
  Psi: 'Ψ', Omega: 'Ω',
  cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', ast: '∗', star: '⋆', circ: '°', degree: '°',
  approx: '≈', sim: '∼', simeq: '≃', cong: '≅', equiv: '≡', ne: '≠', neq: '≠', ge: '≥', geq: '≥',
  le: '≤', leq: '≤', ll: '≪', gg: '≫', propto: '∝', infty: '∞', partial: '∂', nabla: '∇',
  rightarrow: '→', to: '→', leftarrow: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐',
  Leftrightarrow: '⇔', mapsto: '↦', uparrow: '↑', downarrow: '↓',
  in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇',
  cup: '∪', cap: '∩', emptyset: '∅', varnothing: '∅', setminus: '∖',
  sum: '∑', prod: '∏', int: '∫', oint: '∮', sqrt: '√',
  ldots: '…', cdots: '⋯', dots: '…', vdots: '⋮', ddots: '⋱', prime: '′',
  angle: '∠', measuredangle: '∡', triangle: '△', perp: '⊥', parallel: '∥', mid: '∣', nmid: '∤',
  langle: '⟨', rangle: '⟩', lbrace: '{', rbrace: '}', lvert: '|', rvert: '|', vert: '|', Vert: '‖',
  quad: ' ', qquad: ' ', ldots: '…', therefore: '∴', because: '∵', forall: '∀', exists: '∃',
  neg: '¬', land: '∧', lor: '∨', oplus: '⊕', otimes: '⊗', perp: '⊥', top: '⊤', bot: '⊥'
};

const TEX_OPS = new Set([
  'sin', 'cos', 'tan', 'cot', 'tg', 'ctg', 'sec', 'csc', 'arcsin', 'arccos', 'arctan',
  'log', 'ln', 'lg', 'exp', 'lim', 'max', 'min', 'sup', 'inf', 'det', 'gcd', 'deg', 'dim'
]);

function renderTex(source) {
  const s = String(source == null ? '' : source).replace(/\r/g, '').trim();
  const len = s.length;
  let pos = 0;

  function skipSpaces() {
    while (pos < len && /\s/.test(s[pos])) pos++;
  }

  function parseCommand() {
    pos++;
    if (pos >= len) return '';
    let name;
    if (/[A-Za-z]/.test(s[pos])) {
      const start = pos;
      while (pos < len && /[A-Za-z]/.test(s[pos])) pos++;
      name = s.slice(start, pos);
    } else {
      name = s[pos++];
    }
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
      const num = parseArg();
      const den = parseArg();
      return '<span class="tex-frac"><span class="tex-frac-num">' + num + '</span><span class="tex-frac-den">' + den + '</span></span>';
    }
    if (name === 'sqrt') {
      skipSpaces();
      let index = '';
      if (s[pos] === '[') {
        let depth = 0;
        pos++;
        const start = pos;
        while (pos < len) {
          if (s[pos] === '[') depth++;
          else if (s[pos] === ']') {
            if (depth === 0) break;
            depth--;
          }
          pos++;
        }
        const rawIndex = s.slice(start, pos);
        if (s[pos] === ']') pos++;
        index = renderTex(rawIndex);
      }
      const body = parseArg();
      return '<span class="tex-sqrt">' +
        (index ? '<span class="tex-sqrt-index">' + index + '</span>' : '') +
        '<span class="tex-sqrt-sign">√</span>' +
        '<span class="tex-sqrt-body">' + body + '</span>' +
        '</span>';
    }
    if (name === 'text' || name === 'textrm' || name === 'mbox') {
      skipSpaces();
      let content = '';
      if (s[pos] === '{') {
        let depth = 0;
        pos++;
        const start = pos;
        while (pos < len) {
          if (s[pos] === '{') depth++;
          else if (s[pos] === '}') {
            if (depth === 0) break;
            depth--;
          }
          pos++;
        }
        content = s.slice(start, pos);
        if (s[pos] === '}') pos++;
      } else if (pos < len) {
        content = s[pos++];
      }
      return '<span class="tex-text">' + escapeHtml(content) + '</span>';
    }
    if (name === 'mathrm' || name === 'mathbf' || name === 'mathit' || name === 'mathsf' || name === 'mathtt') {
      const arg = parseArg();
      const cls = name === 'mathbf' ? ' tex-text--bold' : (name === 'mathit' ? ' tex-text--italic' : '');
      return '<span class="tex-text' + cls + '">' + arg + '</span>';
    }
    if (name === 'vec' || name === 'overline' || name === 'bar' || name === 'hat' || name === 'widehat') {
      const arg = parseArg();
      let cls;
      if (name === 'vec') cls = 'tex-vec';
      else if (name === 'hat' || name === 'widehat') cls = 'tex-accent tex-accent--hat';
      else if (name === 'bar') cls = 'tex-accent tex-accent--bar';
      else cls = 'tex-accent tex-accent--overline';
      return '<span class="' + cls + '"><span class="tex-vec-base">' + arg + '</span></span>';
    }
    if (name === 'left' || name === 'right') {
      skipSpaces();
      if (pos >= len) return '';
      if (s[pos] === '\\') {
        const delim = parseCommand();
        return delim === '.' ? '' : delim;
      }
      const ch = s[pos++];
      return ch === '.' ? '' : escapeHtml(ch);
    }
    if (name === 'quad') return '<span class="tex-gap tex-gap--quad"></span>';
    if (name === 'qquad') return '<span class="tex-gap tex-gap--qquad"></span>';
    if (name === ';' || name === ':' || name === '>' || name === ' ') return '<span class="tex-gap tex-gap--thick"></span>';
    if (name === ',') return '<span class="tex-gap tex-gap--thin"></span>';
    if (name === '!') return '';
    if (name === '{' || name === '}' || name === '|') return escapeHtml(name);
    if (name === '\\') return ' ';
    if (TEX_OPS.has(name)) return '<span class="tex-op">' + name + '</span>';
    if (name === 'circ') return '°';
    if (Object.prototype.hasOwnProperty.call(TEX_SYMBOLS, name)) return TEX_SYMBOLS[name];
    if (name === 'limits' || name === 'displaystyle' || name === 'textstyle' || name === 'scriptscriptstyle' || name === 'scriptstyle' || name === '!') return '';
    return escapeHtml(name);
  }

  function parseArg() {
    skipSpaces();
    if (pos >= len) return '';
    if (s[pos] === '{') {
      pos++;
      const inner = parseExpression(true);
      if (s[pos] === '}') pos++;
      return inner;
    }
    if (s[pos] === '\\') return parseCommand();
    return escapeHtml(s[pos++]);
  }

  function applyScripts(base) {
    let sup = null;
    let sub = null;
    while (pos < len) {
      if (s[pos] === '^') {
        pos++;
        sup = parseArg();
      } else if (s[pos] === '_') {
        pos++;
        sub = parseArg();
      } else {
        break;
      }
    }
    if (sub == null && sup == null) return base;
    if (sup != null && sub != null) {
      return base + '<span class="tex-script tex-script--both"><span class="tex-sup">' + sup + '</span><span class="tex-sub">' + sub + '</span></span>';
    }
    if (sup != null) {
      return base + '<span class="tex-script tex-script--sup"><span class="tex-sup">' + sup + '</span></span>';
    }
    return base + '<span class="tex-script tex-script--sub"><span class="tex-sub">' + sub + '</span></span>';
  }

  function parseExpression(stopAtBrace) {
    let out = '';
    while (pos < len) {
      const ch = s[pos];
      if (stopAtBrace && ch === '}') break;
      if (ch === '}') {
        pos++;
        continue;
      }
      if (/\s/.test(ch)) {
        while (pos < len && /\s/.test(s[pos])) pos++;
        out += ' ';
        continue;
      }
      if (ch === '{') {
        pos++;
        const inner = parseExpression(true);
        if (s[pos] === '}') pos++;
        out += applyScripts(inner);
        continue;
      }
      if (ch === '^' || ch === '_') {
        out += applyScripts('');
        continue;
      }
      if (ch === '\\') {
        out += applyScripts(parseCommand());
        continue;
      }
      pos++;
      out += applyScripts(escapeHtml(ch));
    }
    return out;
  }

  return parseExpression(false).replace(/[ \t\n\r]+/g, ' ').trim();
}

function renderMarkdown(raw) {
  const tokens = [];
  function addToken(html) {
    tokens.push(html);
    return '\uE000' + (tokens.length - 1) + '\uE001';
  }
  function restore(text) {
    return String(text).replace(/\uE000(\d+)\uE001/g, (match, index) => tokens[Number(index)] || '');
  }
  function renderInline(input) {
    let text = String(input == null ? '' : input);
    text = text.replace(/\\\(([\s\S]*?)\\\)/g, (match, tex) => addToken('<span class="tex-math">' + renderTex(tex) + '</span>'));
    text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (match, alt, url) => {
      const safe = safeImageUrl(url);
      if (!safe) return '';
      return addToken('<img class="theory-md-img" src="' + escapeHtml(safe) + '" alt="' + escapeHtml(alt) + '" loading="eager" decoding="async" referrerpolicy="no-referrer">');
    });
    text = escapeHtml(text);
    text = text.replace(/`([^`]+)`/g, '<code>$1</code>');
    text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    text = text.replace(/\*([^*\n]+)\*/g, (match, inner) => {
      if (!inner || /^\s|\s$/.test(inner)) return match;
      return '<em>' + inner + '</em>';
    });
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
      const safe = safeUrl(url, true);
      if (!safe) return label;
      return '<a href="' + escapeHtml(safe) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
    });
    return text;
  }

  let text = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n');
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (match, tex) => {
    return '\n\n' + addToken('<div class="tex-display">' + renderTex(tex) + '</div>') + '\n\n';
  });

  const lines = text.split('\n');
  const out = [];
  let i = 0;
  const unorderedRe = /^\s*[-*+]\s+/;
  const orderedRe = /^\s*\d+\.\s+/;
  const headingRe = /^(#{1,6})\s+(.*)$/;
  const hrRe = /^(?:---+|\*\*\*+|___+)$/;
  const standaloneRe = /^(\uE000\d+\uE001)+$/;

  function isListLine(line, ordered) {
    return (ordered ? orderedRe : unorderedRe).test(line);
  }
  function listContent(line, ordered) {
    return line.replace(ordered ? orderedRe : unorderedRe, '');
  }

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i++;
      continue;
    }
    if (standaloneRe.test(trimmed)) {
      out.push(trimmed);
      i++;
      continue;
    }
    const headingTrim = trimmed.match(headingRe);
    if (headingTrim) {
      const level = headingTrim[1].length;
      out.push('<h' + level + '>' + renderInline(headingTrim[2].trim()) + '</h' + level + '>');
      i++;
      continue;
    }
    if (hrRe.test(trimmed)) {
      out.push('<hr>');
      i++;
      continue;
    }
    const ordered = isListLine(line, true);
    const unordered = !ordered && isListLine(line, false);
    if (ordered || unordered) {
      const tag = ordered ? 'ol' : 'ul';
      const startNum = ordered ? Number((line.match(/^\s*(\d+)\./) || [])[1] || 1) : 1;
      const startAttr = ordered && startNum > 1 ? ' start="' + startNum + '"' : '';
      const items = [];
      let j = i;
      while (j < lines.length) {
        const cur = lines[j];
        if (isListLine(cur, ordered)) {
          let item = renderInline(listContent(cur, ordered).trim());
          j++;
          while (j < lines.length && lines[j].trim() && !isListLine(lines[j], ordered) && !headingRe.test(lines[j].trim()) && !standaloneRe.test(lines[j].trim())) {
            item += ' ' + renderInline(lines[j].trim());
            j++;
          }
          items.push('<li>' + item + '</li>');
          let k = j;
          while (k < lines.length && !lines[k].trim()) k++;
          if (k < lines.length && isListLine(lines[k], ordered)) {
            j = k;
          } else {
            j = k;
            break;
          }
        } else if (!cur.trim()) {
          let k = j;
          while (k < lines.length && !lines[k].trim()) k++;
          if (k < lines.length && isListLine(lines[k], ordered)) {
            j = k;
            continue;
          }
          break;
        } else {
          break;
        }
      }
      out.push('<' + tag + startAttr + '>' + items.join('') + '</' + tag + '>');
      i = j;
      continue;
    }

    const para = [];
    while (i < lines.length && lines[i].trim()) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (headingRe.test(curTrim) || standaloneRe.test(curTrim) || isListLine(cur, true) || isListLine(cur, false) || hrRe.test(curTrim)) break;
      para.push(cur);
      i++;
    }
    if (!para.length) {
      i++;
      continue;
    }
    let phtml = '';
    let prevHard = false;
    for (let k = 0; k < para.length; k++) {
      const rawLine = para[k];
      const hard = /  $/.test(rawLine);
      const content = rawLine.replace(/\s+$/, '').trim();
      if (k > 0) phtml += prevHard ? '<br>' : ' ';
      phtml += renderInline(content);
      prevHard = hard;
    }
    if (phtml.trim()) out.push('<p>' + phtml + '</p>');
  }

  return restore(out.join('\n'));
}

const ALLOWED_TAGS = new Set([
  'p', 'br', 'div', 'span', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
  'colgroup', 'col', 'ul', 'ol', 'li', 'b', 'strong', 'i', 'em', 'u', 's', 'sub', 'sup',
  'blockquote', 'pre', 'code', 'hr', 'a', 'figure', 'figcaption', 'h1', 'h2', 'h3', 'h4',
  'h5', 'h6', 'center', 'small', 'big', 'dl', 'dt', 'dd', 'caption'
]);

const DROP_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select',
  'textarea', 'meta', 'link', 'noscript', 'svg', 'math', 'template', 'audio', 'video',
  'source', 'canvas', 'base', 'menclose', 'mfrac', 'mi', 'mn', 'mo', 'mover', 'mpadded',
  'mphantom', 'mroot', 'mrow', 'mspace', 'msqrt', 'mstyle', 'msub', 'msubsup', 'msup',
  'mtable', 'mtd', 'mtext', 'mtr', 'munder', 'semantics', 'annotation', 'annotation-xml'
]);

const GLOBAL_ATTRS = new Set([
  'class', 'style', 'dir', 'title', 'id', 'role', 'aria-hidden', 'tabindex', 'align', 'valign'
]);

const TAG_ATTRS = {
  img: new Set(['src', 'alt', 'width', 'height']),
  a: new Set(['href']),
  td: new Set(['colspan', 'rowspan', 'width', 'height', 'border']),
  th: new Set(['colspan', 'rowspan', 'width', 'height', 'border']),
  table: new Set(['border', 'cellspacing', 'cellpadding', 'width']),
  col: new Set(['width', 'span']),
  colgroup: new Set(['width', 'span']),
  ol: new Set(['start', 'type']),
  li: new Set(['value'])
};

const THEORY_STYLE_PROPS = new Set([
  'color', 'background', 'background-color', 'background-image', 'background-origin',
  'background-position', 'background-repeat', 'background-size', 'background-clip',
  'text-align', 'vertical-align', 'white-space', 'font-weight', 'font-style', 'font-family',
  'font-size', 'font-variant', 'text-decoration', 'text-indent', 'text-transform',
  'letter-spacing', 'line-height', 'word-break', 'word-wrap', 'overflow-wrap', 'hyphens',
  'list-style-type', 'list-style', 'border-collapse', 'border-spacing', 'table-layout',
  'border', 'border-color', 'border-style', 'border-width', 'border-radius',
  'border-top', 'border-right', 'border-bottom', 'border-left', 'border-image',
  'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius',
  'border-bottom-right-radius', 'border-top-color', 'border-right-color',
  'border-bottom-color', 'border-left-color', 'border-top-style', 'border-right-style',
  'border-bottom-style', 'border-left-style', 'border-top-width', 'border-right-width',
  'border-bottom-width', 'border-left-width', 'border-bottom-left-radius',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'width', 'min-width', 'max-width', 'height', 'min-height', 'max-height',
  'display', 'position', 'top', 'right', 'bottom', 'left', 'float', 'clear',
  'align-items', 'justify-content', 'flex-direction', 'flex-wrap', 'align-self',
  'flex', 'flex-grow', 'flex-shrink', 'flex-basis', 'gap', 'row-gap', 'column-gap',
  'overflow', 'overflow-x', 'overflow-y', 'box-sizing', 'opacity', 'visibility',
  'text-underline-offset', 'text-decoration-color', 'text-decoration-line',
  'text-decoration-style', 'outline', 'cursor', 'z-index'
]);

const STYLE_BAD_RE = /url\s*\(|image-set\s*\(|cross-fade\s*\(|element\s*\(|expression\s*\(|javascript\s*:|@import|behavior\s*:|-moz-binding|\\|[<>{}]|\/\*|\*\//i;
const STYLE_CTRL_RE = /[\u0000-\u001f\u007f]/;

function sanitizeTheoryStyle(value) {
  const out = [];
  for (const part of String(value || '').split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (!val || val.length > 400) continue;
    if (!THEORY_STYLE_PROPS.has(prop) && !/^--[a-z0-9-]+$/i.test(prop)) continue;
    if (STYLE_BAD_RE.test(val) || STYLE_CTRL_RE.test(val)) continue;
    if (prop === 'position' && /^(?:fixed|sticky)$/i.test(val)) continue;
    out.push(prop + ':' + val);
  }
  return out.join(';');
}

const ALIGN_RE = /^(left|right|center|justify)$/i;
const VALIGN_RE = /^(top|middle|bottom|baseline)$/i;
const htmlParser = new DOMParser();

function buildSanitizedElement(src, tag) {
  const out = document.createElement(tag);
  const extra = TAG_ATTRS[tag];
  for (const attr of Array.from(src.attributes)) {
    const name = attr.name.toLowerCase();
    const value = attr.value;
    if (name.startsWith('on')) continue;
    if (name === 'data-mathml') continue;
    if (name.startsWith('data-')) {
      if (/^data-[a-z0-9-]{1,40}$/.test(name) && value.length <= 200 && !/[<>]/.test(value)) out.setAttribute(name, value);
      continue;
    }
    if (!GLOBAL_ATTRS.has(name) && !(extra && extra.has(name))) continue;
    if (name === 'class') {
      const cls = value.replace(/\s+/g, ' ').trim().slice(0, 500);
      if (cls) out.setAttribute('class', cls);
    } else if (name === 'style') {
      const css = sanitizeTheoryStyle(value);
      if (css) out.setAttribute('style', css);
    } else if (name === 'dir') {
      if (/^(ltr|rtl|auto)$/i.test(value.trim())) out.setAttribute('dir', value.trim().toLowerCase());
    } else if (name === 'title') {
      out.setAttribute('title', value.slice(0, 500));
    } else if (name === 'id') {
      if (/^[A-Za-z][\w:-]{0,120}$/.test(value.trim())) out.setAttribute('id', value.trim());
    } else if (name === 'role') {
      if (/^[A-Za-z][\w-]{0,40}$/.test(value.trim())) out.setAttribute('role', value.trim());
    } else if (name === 'aria-hidden') {
      if (/^(true|false)$/i.test(value.trim())) out.setAttribute('aria-hidden', value.trim().toLowerCase());
    } else if (name === 'tabindex') {
      if (/^-?\d{1,3}$/.test(value.trim())) out.setAttribute('tabindex', value.trim());
    } else if (name === 'align') {
      if (ALIGN_RE.test(value.trim())) out.setAttribute('align', value.trim().toLowerCase());
    } else if (name === 'valign') {
      if (VALIGN_RE.test(value.trim())) out.setAttribute('valign', value.trim().toLowerCase());
    } else if (name === 'src') {
      const url = safeImageUrl(value);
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
      if (/^\d{1,5}(px|%)?$/i.test(v)) out.setAttribute(name, v);
    } else if (name === 'colspan' || name === 'rowspan' || name === 'span' || name === 'start' || name === 'value') {
      const v = value.trim();
      if (/^-?\d{1,4}$/.test(v)) out.setAttribute(name, v);
    } else if (name === 'border' || name === 'cellspacing' || name === 'cellpadding') {
      const v = value.trim();
      if (/^\d{1,4}%?$/.test(v)) out.setAttribute(name, v);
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
    clean.setAttribute('loading', 'eager');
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

function sanitizeTheoryFragment(raw) {
  const frag = document.createDocumentFragment();
  if (!raw) return frag;
  try {
    const doc = htmlParser.parseFromString('<!DOCTYPE html><html><body>' + raw + '</body></html>', 'text/html');
    if (!doc || !doc.body) return frag;
    for (const child of Array.from(doc.body.childNodes)) appendSanitized(child, frag);
  } catch (err) {
    console.warn('Не удалось очистить HTML теории', err);
  }
  return frag;
}

function scopeTexCss(css, sessionId) {
  const sid = String(sessionId == null ? '' : sessionId).replace(/\D/g, '');
  if (!sid) return '';
  let scoped = String(css || '')
    .replace(/<\/?style[^>]*>/gi, '')
    .replace(/@import[^;]*(;|$)/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/behavior\s*:[^;}]*/gi, '')
    .replace(/-moz-binding\s*:[^;}]*/gi, '')
    .replace(/url\s*\([^)]*\)/gi, 'none');
  scoped = scoped
    .replace(/^([^/\s])/gm, '.tex-render__' + sid + ' $1')
    .replace(/font-size:\s?66%;/g, 'font-size:100%;')
    .replace(/font-size:\s?50%;/g, 'font-size:100%;');
  scoped += '\n.tex-render__' + sid + ' table:not([border="0"]), .tex-render__' + sid + ' table:not([border="0"]) td, .tex-render__' + sid + ' table:not([border="0"]) th { border: 1px solid var(--border-strong); }';
  return scoped;
}

function buildMaps(subject) {
  const themes = new Map();
  const sections = new Map();
  for (const theme of subject.themes || []) {
    themes.set(theme.id, theme);
    for (const section of theme.sections || []) {
      sections.set(section.id, { section, theme });
    }
  }
  return { themes, sections };
}

function getSubject() {
  return state.sid ? state.subjects.get(state.sid) || null : null;
}

function getMaps() {
  return state.sid ? state.maps.get(state.sid) || null : null;
}

function getTheme(themeId) {
  const maps = getMaps();
  return maps ? maps.themes.get(themeId) || null : null;
}

function getSectionInfo(sectionId) {
  const maps = getMaps();
  return maps ? maps.sections.get(sectionId) || null : null;
}

function updateSubjectChrome() {
  const subject = getSubject();
  if (!subject) {
    el.subjectSelect.value = '';
    el.topbarInfo.innerHTML = '';
    el.sidebarTitle.textContent = 'Темы и справки';
    el.sidebarSummary.textContent = '';
    document.title = 'Теория ЕГЭ — Школково';
    return;
  }
  el.subjectSelect.value = String(subject.id);
  el.sidebarTitle.textContent = subject.label || subject.name || 'Темы';
  const stat = state.stats.get(subject.id) || {};
  const themes = stat.themes != null ? stat.themes : (subject.themes || []).length;
  const sections = stat.sections != null ? stat.sections : (subject.section_count || 0);
  const images = stat.images != null ? stat.images : (subject.image_count || 0);
  el.sidebarSummary.textContent = fmt(themes) + ' ' + plural(themes, ['тема', 'темы', 'тем']) + ' · ' +
    fmt(sections) + ' ' + plural(sections, ['справка', 'справки', 'справок']);
  el.topbarInfo.innerHTML =
    '<span class="stat-chip"><b>' + fmt(themes) + '</b> ' + plural(themes, ['тема', 'темы', 'тем']) + '</span>' +
    '<span class="stat-chip"><b>' + fmt(sections) + '</b> ' + plural(sections, ['справка', 'справки', 'справок']) + '</span>' +
    '<span class="stat-chip"><b>' + fmt(images) + '</b> ' + plural(images, ['изображение', 'изображения', 'изображений']) + '</span>';
  document.title = (subject.label || subject.name || 'Предмет') + ' — Теория ЕГЭ — Школково';
}

function populateSubjectSelect() {
  const options = ['<option value="">Выберите предмет</option>'];
  for (const subject of state.subjects.values()) {
    options.push('<option value="' + subject.id + '">' + escapeHtml(subject.label || subject.name || 'Предмет') + '</option>');
  }
  el.subjectSelect.innerHTML = options.join('');
}

function renderWelcome() {
  const subjects = Array.from(state.subjects.values());
  el.welcomeCards.innerHTML = subjects.map((subject) => {
    const style = SUBJECT_STYLES[subject.id] || { color: '#ee641f', grad: 'linear-gradient(135deg, #ff8a3d, #e64c12)', icon: 'Т' };
    const stat = state.stats.get(subject.id) || {};
    const themes = stat.themes != null ? stat.themes : (subject.themes || []).length;
    const sections = stat.sections != null ? stat.sections : (subject.section_count || 0);
    const images = stat.images != null ? stat.images : (subject.image_count || 0);
    return '<button type="button" class="subject-card" data-subject-id="' + subject.id + '" style="--card-color:' + style.color + ';--card-grad:' + style.grad + '">' +
      '<span class="subject-card-top"><span class="subject-badge">' + escapeHtml(style.icon) + '</span>' +
      '<span><span class="subject-card-name">' + escapeHtml(subject.label || subject.name || 'Предмет') + '</span>' +
      '<span class="subject-card-sub">' + escapeHtml(subject.name || '') + '</span></span></span>' +
      '<span class="subject-card-stats">' +
      '<span class="subject-stat"><b>' + fmt(themes) + '</b> ' + plural(themes, ['тема', 'темы', 'тем']) + '</span>' +
      '<span class="subject-stat"><b>' + fmt(sections) + '</b> ' + plural(sections, ['справка', 'справки', 'справок']) + '</span>' +
      '<span class="subject-stat"><b>' + fmt(images) + '</b> ' + plural(images, ['изображение', 'изображения', 'изображений']) + '</span>' +
      '</span>' +
      '<span class="subject-card-cta"><span>Открыть теорию</span><span class="arrow">→</span></span>' +
      '</button>';
  }).join('');
  const totalThemes = subjects.reduce((sum, subject) => {
    const stat = state.stats.get(subject.id) || {};
    return sum + (stat.themes != null ? stat.themes : (subject.themes || []).length);
  }, 0);
  const totalSections = subjects.reduce((sum, subject) => {
    const stat = state.stats.get(subject.id) || {};
    return sum + (stat.sections != null ? stat.sections : (subject.section_count || 0));
  }, 0);
  el.welcomeNote.textContent = 'В подборке ' + fmt(totalSections) + ' теоретических справок по ' + fmt(totalThemes) + ' темам для ' + subjects.length + ' предметов. Материалы сгруппированы по темам, открываются по одной справке и работают без сборки — в том числе при открытии сайта с диска.';
}

function showWelcomeScreen() {
  el.welcomeView.hidden = false;
  el.workspace.hidden = true;
  document.body.classList.remove('is-workspace');
  el.subjectSelect.value = '';
  el.topbarInfo.innerHTML = '';
  el.sidebarTitle.textContent = 'Темы и справки';
  el.sidebarSummary.textContent = '';
  el.tree.innerHTML = '';
  el.theoryHeader.innerHTML = '';
  el.theoryBody.innerHTML = '';
  el.theoryPager.innerHTML = '';
  el.theoryPager.hidden = true;
  window.scrollTo(0, 0);
}

function showWorkspaceScreen() {
  const wasWelcome = !el.welcomeView.hidden;
  el.welcomeView.hidden = true;
  el.workspace.hidden = false;
  document.body.classList.add('is-workspace');
  if (wasWelcome) window.scrollTo(0, 0);
}

function breadcrumbsHtml(theme, section) {
  const subject = getSubject();
  if (!subject) return '';
  const parts = ['<button type="button" class="crumb" data-crumb-subject>' + escapeHtml(subject.label || subject.name || 'Предмет') + '</button>'];
  if (theme) {
    parts.push('<span class="crumb-sep" aria-hidden="true">/</span>');
    if (section) parts.push('<button type="button" class="crumb" data-crumb-theme="' + theme.id + '">' + escapeHtml(theme.name || ('Тема ' + theme.id)) + '</button>');
    else parts.push('<span class="crumb-current">' + escapeHtml(theme.name || ('Тема ' + theme.id)) + '</span>');
  }
  if (section) {
    parts.push('<span class="crumb-sep" aria-hidden="true">/</span>');
    parts.push('<span class="crumb-current">' + escapeHtml(section.name || ('Справка ' + section.id)) + '</span>');
  }
  return '<nav class="breadcrumbs" aria-label="Навигация по теории">' + parts.join('') + '</nav>';
}

function renderSubjectOverview(subject) {
  state.currentSection = null;
  el.theoryPager.innerHTML = '';
  el.theoryPager.hidden = true;
  const stat = state.stats.get(subject.id) || {};
  const themes = subject.themes || [];
  const sections = stat.sections != null ? stat.sections : (subject.section_count || 0);
  const images = stat.images != null ? stat.images : (subject.image_count || 0);
  const statsHtml = [
    [fmt(themes.length), plural(themes.length, ['тема', 'темы', 'тем'])],
    [fmt(sections), plural(sections, ['справка', 'справки', 'справок'])],
    [fmt(images), plural(images, ['изображение', 'изображения', 'изображений'])]
  ].map((item) => '<div class="overview-stat"><b>' + item[0] + '</b><span>' + item[1] + '</span></div>').join('');
  el.theoryHeader.innerHTML = '<section class="overview-hero theory-hero">' +
    '<div class="overview-kicker">' + escapeHtml(subject.name || 'Предмет') + '</div>' +
    '<h1 class="overview-title">' + escapeHtml(subject.label || subject.name || 'Предмет') + '</h1>' +
    '<p class="overview-desc">Выберите тему теории в списке слева или в сетке ниже. Внутри темы собраны теоретические справки в порядке программы Школково: формулы, определения, правила и иллюстрации.</p>' +
    '<div class="overview-stats">' + statsHtml + '</div>' +
    '</section>';

  if (!themes.length) {
    el.theoryBody.innerHTML = '<div class="empty-state"><h3>В предмете нет тем теории</h3><p>Попробуйте выбрать другой предмет.</p></div>';
    return;
  }
  const cards = themes.map((theme) => {
    const count = (theme.sections || []).length;
    const themeImages = (theme.sections || []).reduce((sum, section) => sum + toInt(section.image_count), 0);
    return '<button type="button" class="overview-card theory-theme-card" data-theme-open="' + theme.id + '">' +
      '<span class="overview-card-name">' + escapeHtml(theme.name || ('Тема ' + theme.id)) + '</span>' +
      '<span class="overview-card-meta">' +
      '<span><b>' + fmt(count) + '</b> ' + plural(count, ['справка', 'справки', 'справок']) + '</span>' +
      (themeImages ? '<span><b>' + fmt(themeImages) + '</b> ' + plural(themeImages, ['изображение', 'изображения', 'изображений']) + '</span>' : '') +
      '</span></button>';
  }).join('');
  el.theoryBody.innerHTML = '<div class="overview-section-title">Темы теории</div><div class="overview-grid theory-theme-grid">' + cards + '</div>';
}

function renderThemeOverview(theme) {
  state.currentSection = null;
  el.theoryPager.innerHTML = '';
  el.theoryPager.hidden = true;
  const sections = theme.sections || [];
  const images = sections.reduce((sum, section) => sum + toInt(section.image_count), 0);
  const references = sections.reduce((sum, section) => sum + toInt(section.reference_count, 1), 0);
  const statsHtml = [
    [fmt(sections.length), plural(sections.length, ['справка', 'справки', 'справок'])],
    [fmt(references), plural(references, ['материал', 'материала', 'материалов'])],
    [fmt(images), plural(images, ['изображение', 'изображения', 'изображений'])]
  ].map((item) => '<div class="overview-stat"><b>' + item[0] + '</b><span>' + item[1] + '</span></div>').join('');
  el.theoryHeader.innerHTML = breadcrumbsHtml(theme, null) +
    '<section class="overview-hero theory-hero">' +
    '<div class="overview-kicker">Тема теории</div>' +
    '<h1 class="overview-title">' + escapeHtml(theme.name || ('Тема ' + theme.id)) + '</h1>' +
    '<p class="overview-desc">Выберите теоретическую справку ниже или в списке слева. Справки открываются по одной и сохраняют порядок Школково.</p>' +
    '<div class="overview-stats">' + statsHtml + '</div>' +
    '</section>';

  if (!sections.length) {
    el.theoryBody.innerHTML = '<div class="empty-state"><h3>В теме пока нет справок</h3><p>Выберите другую тему в списке слева.</p></div>';
    return;
  }
  const cards = sections.map((section, index) => {
    const imgs = toInt(section.image_count);
    return '<button type="button" class="overview-card theory-section-card" data-section-open="' + section.id + '" data-section-theme="' + theme.id + '">' +
      '<span class="theory-card-top"><span class="theory-card-num">' + String(index + 1).padStart(2, '0') + '</span>' +
      '<span class="overview-card-name">' + escapeHtml(section.name || ('Справка ' + section.id)) + '</span></span>' +
      '<span class="overview-card-meta">' +
      '<span>Справка <b>#' + escapeHtml(String(section.id)) + '</b></span>' +
      (imgs ? '<span><b>' + fmt(imgs) + '</b> ' + plural(imgs, ['изображение', 'изображения', 'изображений']) + '</span>' : '') +
      '</span></button>';
  }).join('');
  el.theoryBody.innerHTML = '<div class="overview-section-title">Теоретические справки</div><div class="overview-grid">' + cards + '</div>';
}

function renderSectionSkeleton(meta, theme) {
  el.theoryHeader.innerHTML = breadcrumbsHtml(theme, meta) +
    '<h1 class="section-title">' + escapeHtml(meta.name || ('Справка ' + meta.id)) + '</h1>' +
    '<div class="section-meta"><span class="meta-pill"><span class="spinner" style="width:12px;height:12px;border-width:2px"></span> Загружаю справку…</span></div>';
  el.theoryBody.innerHTML = '<div class="loading-box"><div class="spinner"></div><div>Загружаю теоретический материал…</div><div class="loading-hint">Большие справочники с формулами могут открываться пару секунд.</div></div>';
  el.theoryPager.innerHTML = '';
  el.theoryPager.hidden = true;
}

function renderSectionError(meta, theme, err) {
  el.theoryHeader.innerHTML = breadcrumbsHtml(theme, meta) +
    '<h1 class="section-title">' + escapeHtml(meta.name || ('Справка ' + meta.id)) + '</h1>' +
    '<div class="section-meta"><span class="meta-pill">Справка <b>#' + escapeHtml(String(meta.id)) + '</b></span></div>';
  el.theoryBody.innerHTML = '<div class="error-state"><h3>Не удалось загрузить справку</h3><p>' +
    escapeHtml(err && err.message ? err.message : 'Ошибка сети') +
    '</p><button type="button" class="retry-btn" data-retry-section>Повторить</button></div>';
  el.theoryPager.innerHTML = '';
  el.theoryPager.hidden = true;
}

function renderSectionPager(theme, sectionId) {
  const sections = theme.sections || [];
  const idx = sections.findIndex((item) => item.id === sectionId);
  if (idx < 0) {
    el.theoryPager.innerHTML = '';
    el.theoryPager.hidden = true;
    return;
  }
  const prev = idx > 0 ? sections[idx - 1] : null;
  const next = idx < sections.length - 1 ? sections[idx + 1] : null;
  if (!prev && !next) {
    el.theoryPager.innerHTML = '';
    el.theoryPager.hidden = true;
    return;
  }
  const parts = [];
  if (prev) {
    parts.push('<button type="button" class="theory-pager-btn theory-pager-btn--prev" data-section-open="' + prev.id + '" data-section-theme="' + theme.id + '">' +
      '<span class="theory-pager-kicker">← Предыдущая справка</span>' +
      '<span class="theory-pager-title">' + escapeHtml(prev.name || ('Справка ' + prev.id)) + '</span></button>');
  } else {
    parts.push('<span class="theory-pager-spacer" aria-hidden="true"></span>');
  }
  if (next) {
    parts.push('<button type="button" class="theory-pager-btn theory-pager-btn--next" data-section-open="' + next.id + '" data-section-theme="' + theme.id + '">' +
      '<span class="theory-pager-kicker">Следующая справка →</span>' +
      '<span class="theory-pager-title">' + escapeHtml(next.name || ('Справка ' + next.id)) + '</span></button>');
  } else {
    parts.push('<span class="theory-pager-spacer" aria-hidden="true"></span>');
  }
  el.theoryPager.innerHTML = parts.join('');
  el.theoryPager.hidden = false;
}

function renderSectionArticle(data, meta, theme) {
  const refs = Array.isArray(data.references) ? data.references : [];
  const sectionMeta = Object.assign({}, meta, {
    id: data.id != null ? data.id : meta.id,
    name: data.name || meta.name,
    image_count: data.image_count != null ? data.image_count : meta.image_count
  });
  const images = toInt(sectionMeta.image_count);
  const refsCount = refs.length;
  const metas = [
    '<span class="meta-pill">Теоретическая справка <b>#' + escapeHtml(String(sectionMeta.id)) + '</b></span>'
  ];
  if (refsCount > 1) metas.push('<span class="meta-pill"><b>' + fmt(refsCount) + '</b> ' + plural(refsCount, ['материал', 'материала', 'материалов']) + '</span>');
  if (images > 0) metas.push('<span class="meta-pill"><b>' + fmt(images) + '</b> ' + plural(images, ['изображение', 'изображения', 'изображений']) + '</span>');
  el.theoryHeader.innerHTML = breadcrumbsHtml(theme, sectionMeta) +
    '<h1 class="section-title">' + escapeHtml(sectionMeta.name || ('Справка ' + sectionMeta.id)) + '</h1>' +
    '<div class="section-meta">' + metas.join('') + '</div>';

  const article = document.createElement('article');
  article.className = 'theory-article';
  let rendered = 0;

  function appendReference(ref) {
    if (!ref) return;
    const html = ref.html ? String(ref.html) : '';
    if (!html.trim()) return;
    const sessionId = String(toInt(ref.tex_session_id != null ? ref.tex_session_id : data.tex_session_id));
    const wrapper = document.createElement('div');
    wrapper.className = 'theory-ref tex-render__' + sessionId;
    if (ref.is_mathjax) {
      wrapper.classList.add('theory-ref--markdown');
      wrapper.innerHTML = renderMarkdown(html);
    } else {
      wrapper.appendChild(sanitizeTheoryFragment(html));
    }
    article.appendChild(wrapper);
    if (ref.css) {
      const styleEl = document.createElement('style');
      styleEl.textContent = scopeTexCss(ref.css, sessionId);
      article.appendChild(styleEl);
    }
    rendered++;
  }

  if (refs.length) {
    for (const ref of refs) appendReference(ref);
  }
  if (!rendered && data.block_html) {
    appendReference({
      html: data.block_html,
      tex_session_id: data.tex_session_id,
      css: '',
      is_mathjax: false
    });
  }
  if (!rendered) {
    article.innerHTML = '<div class="empty-state"><h3>Материал справки пуст</h3><p>Попробуйте открыть другую справку.</p></div>';
  }
  el.theoryBody.replaceChildren(article);
  renderSectionPager(theme, sectionMeta.id);
}

function getSectionData(sid, themeId, sectionId) {
  const key = sid + ':' + themeId + ':' + sectionId;
  if (state.sectionCache.has(key)) {
    const data = state.sectionCache.get(key);
    state.sectionCache.delete(key);
    state.sectionCache.set(key, data);
    return Promise.resolve(data);
  }
  if (state.sectionPending.has(key)) return state.sectionPending.get(key);
  const promise = (async () => {
    const data = await loadDataFile('subjects/' + sid + '/themes/' + themeId + '/sections/' + sectionId);
    if (!data || typeof data !== 'object') throw new Error('Некорректный формат файла справки');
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

async function loadCurrentSection() {
  const sid = state.sid;
  const themeId = state.themeId;
  const sectionId = state.sectionId;
  const subject = getSubject();
  if (!subject) {
    showWelcomeScreen();
    return;
  }
  if (!themeId || !sectionId) {
    if (themeId) {
      const theme = getTheme(themeId);
      if (theme) renderThemeOverview(theme);
      else renderSubjectOverview(subject);
    } else {
      renderSubjectOverview(subject);
    }
    return;
  }
  const info = getSectionInfo(sectionId);
  const theme = info ? info.theme : getTheme(themeId);
  if (!info || !theme || theme.id !== themeId) {
    showToast('Теоретическая справка не найдена', 'error');
    state.sectionId = null;
    syncHash(false);
    renderTree();
    if (theme) renderThemeOverview(theme);
    else renderSubjectOverview(subject);
    return;
  }
  const token = ++state.sectionLoadToken;
  state.currentSection = null;
  renderSectionSkeleton(info.section, theme);
  if (!isNarrow()) el.content.scrollTop = 0;
  let data;
  try {
    data = await getSectionData(sid, themeId, sectionId);
  } catch (err) {
    if (token !== state.sectionLoadToken || state.sid !== sid || state.themeId !== themeId || state.sectionId !== sectionId) return;
    console.error('Theory section load error', err);
    renderSectionError(info.section, theme, err);
    return;
  }
  if (token !== state.sectionLoadToken || state.sid !== sid || state.themeId !== themeId || state.sectionId !== sectionId) return;
  state.currentSection = data;
  renderSectionArticle(data, info.section, theme);
}

function scrollActiveTreeNode() {
  const active = el.tree.querySelector('.tree-row.is-active');
  if (!active) return;
  const navRect = el.tree.getBoundingClientRect();
  const rect = active.getBoundingClientRect();
  if (rect.top < navRect.top + 8) el.tree.scrollTop -= navRect.top + 8 - rect.top;
  else if (rect.bottom > navRect.bottom - 8) el.tree.scrollTop += rect.bottom - navRect.bottom + 8;
}

function renderTree() {
  const subject = getSubject();
  if (!subject) {
    el.tree.innerHTML = '';
    return;
  }
  const themes = subject.themes || [];
  if (!themes.length) {
    el.tree.innerHTML = '<div class="empty-inline">Темы не найдены</div>';
    return;
  }
  const parts = ['<ul class="tree-root theory-tree-root">'];
  for (const theme of themes) {
    const key = subject.id + ':' + theme.id;
    const expanded = state.expanded.has(key);
    const sections = theme.sections || [];
    const activeTheme = !state.sectionId && state.themeId === theme.id;
    parts.push('<li class="tree-node theory-theme-node">');
    parts.push('<div class="tree-row' + (activeTheme ? ' is-active' : '') + '">');
    parts.push('<button type="button" class="tree-caret" data-tree-toggle="' + theme.id + '" aria-expanded="' + (expanded ? 'true' : 'false') + '" aria-label="' + (expanded ? 'Свернуть справки темы' : 'Показать справки темы') + '" title="' + (expanded ? 'Свернуть' : 'Показать') + ' справки">' + ICONS.caret + '</button>');
    parts.push('<button type="button" class="tree-label" data-theme-open="' + theme.id + '" title="Открыть тему"><span class="tree-label-text">' + escapeHtml(theme.name || ('Тема ' + theme.id)) + '</span><span class="tree-count">' + fmt(sections.length) + '</span></button>');
    parts.push('</div>');
    if (expanded) {
      parts.push('<ul class="tree-children theory-section-tree">');
      for (const section of sections) {
        const activeSection = state.sectionId === section.id;
        parts.push('<li class="tree-node"><div class="tree-row' + (activeSection ? ' is-active' : '') + '">' +
          '<span class="tree-caret-spacer"></span>' +
          '<button type="button" class="tree-label" data-section-open="' + section.id + '" data-section-theme="' + theme.id + '" title="Открыть справку"><span class="tree-label-text">' + escapeHtml(section.name || ('Справка ' + section.id)) + '</span></button>' +
          '</div></li>');
      }
      parts.push('</ul>');
    }
    parts.push('</li>');
  }
  parts.push('</ul>');
  el.tree.innerHTML = parts.join('');
  requestAnimationFrame(scrollActiveTreeNode);
}

function buildHash() {
  const params = new URLSearchParams();
  if (state.sid) {
    params.set('subject', String(state.sid));
    if (state.themeId) params.set('theme', String(state.themeId));
    if (state.sectionId) params.set('section', String(state.sectionId));
  }
  return params.toString();
}

function syncHash(push) {
  const hash = buildHash();
  const next = hash ? '#' + hash : '';
  if (!push && next === (state.lastHash || '')) return;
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
    theme: toPositiveInt(params.get('theme')),
    section: toPositiveInt(params.get('section'))
  };
}

function applyHash() {
  const h = parseHash(location.hash);
  const subject = h.subject ? state.subjects.get(h.subject) : null;
  if (!subject) {
    state.sid = null;
    state.themeId = null;
    state.sectionId = null;
    state.sectionLoadToken++;
    state.currentSection = null;
    updateSubjectChrome();
    showWelcomeScreen();
    return;
  }
  state.sid = subject.id;
  const maps = state.maps.get(subject.id);
  let themeId = h.theme && maps.themes.has(h.theme) ? h.theme : null;
  let sectionId = h.section && maps.sections.has(h.section) ? h.section : null;
  if (sectionId) {
    const info = maps.sections.get(sectionId);
    if (themeId && info.theme.id !== themeId) {
      sectionId = null;
    } else {
      themeId = info.theme.id;
    }
  }
  if (!themeId) sectionId = null;
  state.themeId = themeId;
  state.sectionId = sectionId;
  state.sectionLoadToken++;
  if (themeId) state.expanded.add(subject.id + ':' + themeId);
  showWorkspaceScreen();
  updateSubjectChrome();
  renderTree();
  if (sectionId) {
    loadCurrentSection();
  } else if (themeId) {
    renderThemeOverview(maps.themes.get(themeId));
    if (!isNarrow()) el.content.scrollTop = 0;
  } else {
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
  state.sid = subject.id;
  state.themeId = null;
  state.sectionId = null;
  state.sectionLoadToken++;
  state.currentSection = null;
  showWorkspaceScreen();
  updateSubjectChrome();
  renderTree();
  renderSubjectOverview(subject);
  if (!isNarrow()) el.content.scrollTop = 0;
  if (opts.push !== false) syncHash(true);
  else syncHash(false);
}

function selectTheme(themeId, options) {
  const opts = options || {};
  const subject = getSubject();
  const maps = getMaps();
  const theme = subject && maps ? maps.themes.get(themeId) : null;
  if (!subject || !theme) {
    showToast('Тема не найдена', 'error');
    return;
  }
  state.themeId = theme.id;
  state.sectionId = null;
  state.sectionLoadToken++;
  state.currentSection = null;
  state.expanded.add(subject.id + ':' + theme.id);
  if (opts.push !== false) syncHash(true);
  else syncHash(false);
  renderTree();
  renderThemeOverview(theme);
  if (!isNarrow()) el.content.scrollTop = 0;
}

function selectSection(themeId, sectionId, options) {
  const opts = options || {};
  const subject = getSubject();
  const maps = getMaps();
  const info = subject && maps ? maps.sections.get(sectionId) : null;
  const theme = subject && maps ? maps.themes.get(themeId) : null;
  if (!subject || !info || !theme || info.theme.id !== theme.id) {
    showToast('Теоретическая справка не найдена', 'error');
    return;
  }
  state.themeId = theme.id;
  state.sectionId = info.section.id;
  state.expanded.add(subject.id + ':' + theme.id);
  if (opts.push !== false) syncHash(true);
  else syncHash(false);
  renderTree();
  if (isNarrow()) {
    requestAnimationFrame(() => el.content.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }
  loadCurrentSection();
}

function goHome() {
  state.sectionLoadToken++;
  state.sid = null;
  state.themeId = null;
  state.sectionId = null;
  state.currentSection = null;
  updateSubjectChrome();
  showWelcomeScreen();
  syncHash(true);
}

function toggleTheme(themeId) {
  const subject = getSubject();
  if (!subject) return;
  const key = subject.id + ':' + themeId;
  if (state.expanded.has(key)) state.expanded.delete(key);
  else state.expanded.add(key);
  renderTree();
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

  el.tree.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    const toggle = target.closest('[data-tree-toggle]');
    if (toggle) {
      const id = toPositiveInt(toggle.dataset.treeToggle);
      if (id) toggleTheme(id);
      return;
    }
    const themeBtn = target.closest('[data-theme-open]');
    if (themeBtn) {
      const id = toPositiveInt(themeBtn.dataset.themeOpen);
      if (id) selectTheme(id, { push: true });
      return;
    }
    const sectionBtn = target.closest('[data-section-open]');
    if (sectionBtn) {
      const id = toPositiveInt(sectionBtn.dataset.sectionOpen);
      const themeId = toPositiveInt(sectionBtn.dataset.sectionTheme) || state.themeId;
      if (id && themeId) selectSection(themeId, id, { push: true });
    }
  });

  el.contentInner.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('[data-crumb-subject]')) {
      if (state.sid) openSubject(state.sid, { push: true });
      return;
    }
    const crumbTheme = target.closest('[data-crumb-theme]');
    if (crumbTheme) {
      const id = toPositiveInt(crumbTheme.dataset.crumbTheme);
      if (id) selectTheme(id, { push: true });
      return;
    }
    if (target.closest('[data-retry-section]')) {
      loadCurrentSection();
      return;
    }
    const sectionBtn = target.closest('[data-section-open]');
    if (sectionBtn) {
      const id = toPositiveInt(sectionBtn.dataset.sectionOpen);
      const themeId = toPositiveInt(sectionBtn.dataset.sectionTheme) || state.themeId;
      if (id && themeId) selectSection(themeId, id, { push: true });
      return;
    }
    const themeBtn = target.closest('[data-theme-open]');
    if (themeBtn) {
      const id = toPositiveInt(themeBtn.dataset.themeOpen);
      if (id) selectTheme(id, { push: true });
    }
  });

  el.theoryPager.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-section-open]') : null;
    if (!target) return;
    const id = toPositiveInt(target.dataset.sectionOpen);
    const themeId = toPositiveInt(target.dataset.sectionTheme) || state.themeId;
    if (id && themeId) selectSection(themeId, id, { push: true });
  });

  window.addEventListener('popstate', onLocationChange);
  window.addEventListener('hashchange', onLocationChange);
}

async function init() {
  attachListeners();
  try {
    const index = await loadDataFile('index');
    if (!index || !Array.isArray(index.subjects)) throw new Error('Некорректный формат индексного файла теории');
    state.index = index;
    state.subjects.clear();
    state.stats.clear();
    state.maps.clear();
    for (const subject of index.subjects || []) {
      state.subjects.set(subject.id, subject);
      state.maps.set(subject.id, buildMaps(subject));
    }
    for (const stat of index.stats || []) {
      state.stats.set(stat.id, stat);
    }
    populateSubjectSelect();
    renderWelcome();
    state.lastHash = location.hash || '';
    applyHash();
  } catch (err) {
    console.error('Theory init error', err);
    el.welcomeCards.innerHTML = '<div class="error-state"><h3>Не удалось загрузить теорию</h3><p>' +
      escapeHtml(err && err.message ? err.message : 'Ошибка сети') +
      '</p><button type="button" class="retry-btn" data-reload-page>Обновить страницу</button></div>';
    const retry = el.welcomeCards.querySelector('[data-reload-page]');
    if (retry) retry.addEventListener('click', () => location.reload());
    el.welcomeNote.textContent = 'Проверьте, что папка theory находится рядом с theory.html и файлы теории не повреждены.';
    el.welcomeView.hidden = false;
    el.workspace.hidden = true;
  }
}

init();
