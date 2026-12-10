/* DevKit · 开发者工具箱
 * 纯前端、零依赖、离线优先。所有数据只存在本机 localStorage。
 */
(() => {
  'use strict';

  /* ============================================================
   * 基础工具函数
   * ============================================================ */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const store = {
    get(key, fallback = null) {
      try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 配额满忽略 */ }
    },
    remove(key) { try { localStorage.removeItem(key); } catch {} },
    clearAll() {
      try {
        Object.keys(localStorage)
          .filter(k => k.startsWith('devkit.'))
          .forEach(k => localStorage.removeItem(k));
      } catch {}
    },
  };

  const LS = {
    theme: 'devkit.theme',
    tool: 'devkit.tool',
    input: id => `devkit.input.${id}`,
  };

  const escapeHTML = s => String(s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function debounce(fn, ms = 250) {
    let t;
    return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  }

  async function writeClipboard(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch { return false; }
  }

  async function copyText(text) {
    if (!text) return toast('没有内容可复制', 'err');
    if (await writeClipboard(text)) return toast('已复制到剪贴板', 'ok');
    // 退化方案：旧浏览器 / 非安全上下文
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('已复制到剪贴板', 'ok'); }
    catch { toast('复制失败', 'err'); }
    ta.remove();
  }

  function toast(message, type = '', action = null) {
    const wrap = $('#toast-wrap');
    const node = document.createElement('div');
    node.className = `toast ${type}`;
    const label = document.createElement('span');
    label.textContent = message;
    node.appendChild(label);

    if (action) {
      const btn = document.createElement('button');
      btn.textContent = action.label;
      btn.addEventListener('click', () => { node.remove(); action.onClick(); });
      node.appendChild(btn);
    }

    wrap.appendChild(node);
    const life = action ? 9000 : 2200;
    setTimeout(() => {
      node.style.transition = 'opacity .2s, transform .2s';
      node.style.opacity = '0';
      node.style.transform = 'translateY(6px)';
      setTimeout(() => node.remove(), 220);
    }, life);
  }

  /* 输出区片段 */
  const outBlock = (label = '结果') => `
    <div class="out">
      <div class="out-head">
        <span>${escapeHTML(label)}</span>
        <button class="btn ghost sm" data-copy>复制</button>
      </div>
      <pre class="code out-body" data-out></pre>
    </div>`;

  const setOut = (root, text) => {
    const node = $('[data-out]', root);
    if (node) node.textContent = text ?? '';
  };

  const setStatus = (root, message, type = '') => {
    const node = $('[data-status]', root);
    if (!node) return;
    node.textContent = message || '';
    node.className = `status ${type}`;
  };

  /* 输入内容持久化到 localStorage（每个工具独立），最多 20 万字符 */
  function bindInput(root, id) {
    const ta = $('[data-input]', root);
    if (!ta) return null;
    ta.dataset.toolId = id;
    const saved = store.get(LS.input(id), '');
    if (saved && !ta.value) ta.value = saved;
    ta.addEventListener('input', debounce(() => store.set(LS.input(id), ta.value.slice(0, 200000)), 300));
    return ta;
  }

  /* 全局复制按钮代理 */
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-copy]');
    if (!btn) return;
    const scope = btn.closest('.out') || btn.closest('.panel') || document;
    const out = btn.dataset.copy ? $(btn.dataset.copy) : $('[data-out]', scope);
    if (out) copyText(out.textContent);
  });

  /* ============================================================
   * 工具 1 — JSON
   * ============================================================ */

  const jsonTool = {
    id: 'json',
    name: 'JSON 格式化',
    sub: '美化 / 压缩 / 校验 / 排序',
    glyph: '{ }',
    mount(root) {
      root.innerHTML = `
        <div class="page-head">
          <h1>JSON 格式化</h1>
          <p>美化、压缩、校验 JSON，或按键名排序 / 转义为字符串</p>
        </div>
        <div class="panel">
          <label class="field">
            <span>输入</span>
            <textarea class="code" data-input rows="10" spellcheck="false" placeholder='{"hello":"world","n":1}'></textarea>
          </label>
          <div class="row">
            <button class="btn primary" data-act="pretty">格式化</button>
            <button class="btn" data-act="minify">压缩</button>
            <button class="btn" data-act="sort">排序键名</button>
            <button class="btn" data-act="escape">转义为字符串</button>
            <button class="btn ghost" data-act="clear">清空</button>
          </div>
          <div class="status" data-status></div>
          ${outBlock('输出')}
        </div>`;

      const input = bindInput(root, this.id);

      const parse = () => {
        const raw = input.value.trim();
        if (!raw) throw new Error('输入为空');
        try {
          return JSON.parse(raw);
        } catch (err) {
          const m = /position (\d+)/.exec(err.message);
          if (!m) throw err;
          const pos = Number(m[1]);
          const before = input.value.slice(0, pos).split('\n');
          throw new Error(`${err.message.replace(/^JSON\.parse: /, '')}（第 ${before.length} 行，第 ${before[before.length - 1].length + 1} 列）`);
        }
      };

      const deepSort = value => {
        if (Array.isArray(value)) return value.map(deepSort);
        if (value && typeof value === 'object') {
          return Object.keys(value).sort().reduce((acc, key) => {
            acc[key] = deepSort(value[key]);
            return acc;
          }, {});
        }
        return value;
      };

      const actions = {
        pretty() {
          try {
            const data = parse();
            setOut(root, JSON.stringify(data, null, 2));
            setStatus(root, `✅ 合法 JSON · ${countNodes(data)} 个节点`, 'ok');
          } catch (err) { fail(err); }
        },
        minify() {
          try {
            setOut(root, JSON.stringify(parse()));
            setStatus(root, '✅ 已压缩', 'ok');
          } catch (err) { fail(err); }
        },
        sort() {
          try {
            setOut(root, JSON.stringify(deepSort(parse()), null, 2));
            setStatus(root, '✅ 已按键名排序', 'ok');
          } catch (err) { fail(err); }
        },
        escape() {
          const raw = input.value.trim();
          if (!raw) return fail(new Error('输入为空'));
          setOut(root, JSON.stringify(raw));
          setStatus(root, '✅ 已转义为 JSON 字符串字面量', 'ok');
        },
        clear() {
          input.value = '';
          store.remove(LS.input(input.dataset.toolId));
          setOut(root, '');
          setStatus(root, '');
        },
      };

      const fail = err => {
        setOut(root, '');
        setStatus(root, `❌ ${err.message}`, 'err');
      };

      const countNodes = data => {
        let n = 0;
        const walk = v => {
          n++;
          if (Array.isArray(v)) v.forEach(walk);
          else if (v && typeof v === 'object') Object.values(v).forEach(walk);
        };
        walk(data);
        return n;
      };

      root.addEventListener('click', e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act && actions[act]) actions[act]();
      });
    },
  };

  /* ============================================================
   * 工具 2 — Base64
   * ============================================================ */

  const b64Tool = {
    id: 'base64',
    name: 'Base64 编解码',
    sub: 'UTF-8 安全 / URL-safe',
    glyph: '64',
    mount(root) {
      root.innerHTML = `
        <div class="page-head">
          <h1>Base64 编解码</h1>
          <p>支持中文等 UTF-8 字符，可选 URL-safe 变体（- _ 替换 + /）</p>
        </div>
        <div class="panel">
          <label class="field">
            <span>输入</span>
            <textarea class="code" data-input rows="8" spellcheck="false" placeholder="要编码的文本，或要解码的 Base64"></textarea>
          </label>
          <div class="row">
            <button class="btn primary" data-act="encode">编码 →</button>
            <button class="btn" data-act="decode">← 解码</button>
            <label class="check"><input type="checkbox" data-opt="urlsafe"> URL-safe</label>
            <label class="check"><input type="checkbox" data-opt="strip"> 去除空白</label>
            <button class="btn ghost" data-act="clear">清空</button>
          </div>
          <div class="status" data-status></div>
          ${outBlock('输出')}
        </div>`;

      const input = bindInput(root, this.id);
      const opt = name => $(`[data-opt="${name}"]`, root).checked;

      const encode = () => {
        const text = input.value;
        if (!text) return setStatus(root, '输入为空', 'err');
        const bytes = new TextEncoder().encode(text);
        let bin = '';
        bytes.forEach(b => { bin += String.fromCharCode(b); });
        let out = btoa(bin);
        if (opt('urlsafe')) out = out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        setOut(root, out);
        setStatus(root, `✅ 编码完成 · ${bytes.length} 字节 → ${out.length} 字符`, 'ok');
      };

      const decode = () => {
        let raw = input.value.trim();
        if (!raw) return setStatus(root, '输入为空', 'err');
        if (opt('strip')) raw = raw.replace(/\s+/g, '');
        if (opt('urlsafe') || /[-_]/.test(raw)) raw = raw.replace(/-/g, '+').replace(/_/g, '/');
        raw = raw.replace(/\s+/g, '');
        raw = raw.padEnd(Math.ceil(raw.length / 4) * 4, '=');
        try {
          const bin = atob(raw);
          const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
          const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          setOut(root, text);
          setStatus(root, `✅ 解码完成 · ${bytes.length} 字节`, 'ok');
        } catch {
          setOut(root, '');
          setStatus(root, '❌ 不是合法的 Base64，或解码结果不是 UTF-8 文本', 'err');
        }
      };

      root.addEventListener('click', e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'encode') encode();
        else if (act === 'decode') decode();
        else if (act === 'clear') {
          input.value = '';
          store.remove(LS.input(input.dataset.toolId));
          setOut(root, '');
          setStatus(root, '');
        }
      });
    },
  };

  /* ============================================================
   * 工具 3 — URL
   * ============================================================ */

  const urlTool = {
    id: 'url',
    name: 'URL 编解码',
    sub: '转义 / 解析 query',
    glyph: '%',
    mount(root) {
      root.innerHTML = `
        <div class="page-head">
          <h1>URL 编解码</h1>
          <p>URI 转义与还原，并自动把 query 参数拆成表格</p>
        </div>
        <div class="panel">
          <label class="field">
            <span>输入</span>
            <textarea class="code" data-input rows="6" spellcheck="false" placeholder="https://example.com/?q=你好&page=2"></textarea>
          </label>
          <div class="row">
            <button class="btn primary" data-act="encode">编码</button>
            <button class="btn" data-act="decode">解码</button>
            <button class="btn" data-act="encodeAll">整条 URL 编码</button>
            <button class="btn ghost" data-act="clear">清空</button>
          </div>
          <div class="status" data-status></div>
          ${outBlock('输出')}
        </div>
        <div class="panel">
          <div class="panel-head"><h2>Query 参数</h2><p>从输入中解析出的键值对</p></div>
          <div data-query><p class="hint">在没有可解析的查询参数的上方输入框里粘贴一条 URL</p></div>
        </div>`;

      const input = bindInput(root, this.id);

      const renderQuery = () => {
        const box = $('[data-query]', root);
        const raw = input.value.trim();
        let search = '';
        try {
          search = new URL(/^https?:\/\//i.test(raw) ? raw : `https://x.local/${raw.replace(/^\//, '')}`).search;
        } catch { search = raw.includes('?') ? raw.slice(raw.indexOf('?')) : ''; }

        const params = new URLSearchParams(search);
        const entries = Array.from(params.entries());
        if (!entries.length) {
          box.innerHTML = '<p class="hint">没有可解析的查询参数</p>';
          return;
        }
        box.innerHTML = `<dl class="kv">${entries
          .map(([k, v]) => `<dt>${escapeHTML(k)}</dt><dd>${escapeHTML(v)}</dd>`)
          .join('')}</dl>`;
      };

      const onInput = debounce(renderQuery, 200);
      input.addEventListener('input', onInput);

      const actions = {
        encode() { setOut(root, encodeURIComponent(input.value)); setStatus(root, '✅ 已编码', 'ok'); },
        decode() {
          try {
            setOut(root, decodeURIComponent(input.value));
            setStatus(root, '✅ 已解码', 'ok');
          } catch {
            setOut(root, '');
            setStatus(root, '❌ 不是合法的编码序列', 'err');
          }
        },
        encodeAll() { setOut(root, encodeURI(input.value)); setStatus(root, '✅ 整条 URL 已编码（保留 :/?#& 等分隔符）', 'ok'); },
        clear() {
          input.value = '';
          store.remove(LS.input(input.dataset.toolId));
          setOut(root, '');
          setStatus(root, '');
          renderQuery();
        },
      };

      root.addEventListener('click', e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act && actions[act]) actions[act]();
      });

      renderQuery();
    },
  };

  /* ============================================================
   * 工具 4 — 时间戳
   * ============================================================ */

  const timeTool = {
    id: 'time',
    name: '时间戳转换',
    sub: '秒 / 毫秒 / 日期',
    glyph: '⏱',
    mount(root) {
      root.innerHTML = `
        <div class="page-head">
          <h1>时间戳转换</h1>
          <p>Unix 时间戳与日期互转，自动识别秒 / 毫秒</p>
        </div>
        <div class="panel">
          <div class="row" style="margin-top:0">
            <button class="btn primary" data-act="now">使用当前时间</button>
            <span class="hint" style="margin:0">当前：<code data-live>--</code></span>
          </div>
          <label class="field">
            <span>时间戳（秒或毫秒）</span>
            <input class="code" data-input type="text" inputmode="numeric" placeholder="1735689600 或 1735689600000">
          </label>
          <div class="row">
            <button class="btn" data-act="parse-ts">时间戳 → 日期</button>
          </div>
          <label class="field">
            <span>日期字符串</span>
            <input class="code" data-input2 type="text" placeholder="2025-01-01 08:00:00">
          </label>
          <div class="row">
            <button class="btn" data-act="parse-date">日期 → 时间戳</button>
          </div>
          <div class="status" data-status></div>
          <div data-out-box></div>
        </div>`;

      const tsInput = bindInput(root, this.id);
      const dateInput = $('[data-input2]', root);

      const liveEl = $('[data-live]', root);

      const tick = () => {
        const now = Date.now();
        liveEl.textContent = `${Math.floor(now / 1000)} s / ${now} ms`;
      };
      tick();
      const timer = setInterval(tick, 1000);

      const pad = n => String(n).padStart(2, '0');
      const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

      const relative = ms => {
        const diff = ms - Date.now();
        const abs = Math.abs(diff);
        const units = [['年', 31536e6], ['月', 2592e6], ['天', 864e5], ['小时', 36e5], ['分钟', 6e4], ['秒', 1000]];
        for (const [label, size] of units) {
          if (abs >= size) {
            const v = Math.floor(abs / size);
            return diff < 0 ? `${v} ${label}前` : `${v} ${label}后`;
          }
        }
        return '就是现在';
      };

      const render = ms => {
        const d = new Date(ms);
        if (Number.isNaN(d.getTime())) {
          $('[data-out-box]', root).innerHTML = '';
          setStatus(root, '❌ 无效的时间', 'err');
          return;
        }
        const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
        $('[data-out-box]', root).innerHTML = `
          <dl class="kv">
            <dt>本地时间</dt><dd>${fmt(d)} ${week}</dd>
            <dt>UTC 时间</dt><dd>${d.toISOString()}</dd>
            <dt>秒级时间戳</dt><dd>${Math.floor(ms / 1000)}</dd>
            <dt>毫秒时间戳</dt><dd>${ms}</dd>
            <dt>相对现在</dt><dd>${relative(ms)}</dd>
            <dt>ISO 8601</dt><dd>${d.toISOString()}</dd>
            <dt>RSS / HTTP</dt><dd>${d.toUTCString()}</dd>
          </dl>`;
        setStatus(root, '✅ 已转换', 'ok');
      };

      const actions = {
        now() {
          const now = Date.now();
          tsInput.value = String(Math.floor(now / 1000));
          render(now);
        },
        'parse-ts'() {
          const raw = tsInput.value.trim();
          if (!raw) return setStatus(root, '请输入时间戳', 'err');
          if (!/^-?\d+(\.\d+)?$/.test(raw)) return setStatus(root, '❌ 时间戳只能是数字', 'err');
          const num = Number(raw);
          const ms = raw.replace('-', '').length <= 10 ? num * 1000 : num;
          render(ms);
        },
        'parse-date'() {
          const raw = dateInput.value.trim();
          if (!raw) return setStatus(root, '请输入日期字符串', 'err');
          // 兼容 "2025-01-01 08:00:00" 这种 Safari 不认的格式
          const normalized = raw.replace(' ', 'T');
          let d = new Date(normalized);
          if (Number.isNaN(d.getTime())) d = new Date(raw);
          if (Number.isNaN(d.getTime())) return setStatus(root, '❌ 无法解析这个日期', 'err');
          tsInput.value = String(Math.floor(d.getTime() / 1000));
          render(d.getTime());
        },
      };

      root.addEventListener('click', e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act && actions[act]) actions[act]();
      });
      tsInput.addEventListener('keydown', e => { if (e.key === 'Enter') actions['parse-ts'](); });
      dateInput.addEventListener('keydown', e => { if (e.key === 'Enter') actions['parse-date'](); });

      return () => clearInterval(timer);
    },
  };

  /* ============================================================
   * 工具 5 — UUID
   * ============================================================ */

  const uuidTool = {
    id: 'uuid',
    name: 'UUID 生成',
    sub: 'v4 随机 / 批量',
    glyph: 'ID',
    mount(root) {
      root.innerHTML = `
        <div class="page-head">
          <h1>UUID 生成</h1>
          <p>批量生成 RFC 4122 v4 随机 UUID</p>
        </div>
        <div class="panel">
          <div class="grid-2">
            <label class="field">
              <span>数量</span>
              <input class="code" data-count type="number" min="1" max="200" value="5">
            </label>
            <div style="display:flex;align-items:flex-end;gap:14px;padding-bottom:9px">
              <label class="check"><input type="checkbox" data-opt="upper"> 大写</label>
              <label class="check"><input type="checkbox" data-opt="nodash"> 无连字符</label>
            </div>
          </div>
          <div class="row">
            <button class="btn primary" data-act="gen">生成</button>
          </div>
          <div class="status" data-status></div>
          ${outBlock('UUID 列表')}
          <p class="hint">使用 <code>crypto.randomUUID()</code>，不可用时回退到 <code>crypto.getRandomValues()</code>。</p>
        </div>`;

      const out = () => $('[data-out]', root);

      const uuidV4 = () => {
        if (crypto.randomUUID) return crypto.randomUUID();
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      };

      const generate = () => {
        const count = Math.max(1, Math.min(200, Number($('[data-count]', root).value) || 1));
        const upper = $('[data-opt="upper"]', root).checked;
        const nodash = $('[data-opt="nodash"]', root).checked;
        const list = Array.from({ length: count }, () => {
          let id = uuidV4();
          if (nodash) id = id.replace(/-/g, '');
          if (upper) id = id.toUpperCase();
          return id;
        });
        out().textContent = list.join('\n');
        setStatus(root, `✅ 生成 ${count} 个`, 'ok');
      };

      root.addEventListener('click', e => {
        if (e.target.closest('[data-act="gen"]')) generate();
      });

      generate();
    },
  };

  /* ============================================================
   * 工具 6 — 哈希
   * ============================================================ */

  const hashTool = {
    id: 'hash',
    name: '哈希计算',
    sub: 'SHA-1 / 256 / 384 / 512',
    glyph: '#',
    mount(root) {
      root.innerHTML = `
        <div class="page-head">
          <h1>哈希计算</h1>
          <p>文本摘要，基于浏览器原生 Web Crypto，结果不会发往任何服务器</p>
        </div>
        <div class="panel">
          <label class="field">
            <span>输入文本</span>
            <textarea class="code" data-input rows="6" spellcheck="false" placeholder="要计算摘要的文本"></textarea>
          </label>
          <label class="field" style="max-width:220px">
            <span>算法</span>
            <select class="code" data-alg>
              <option value="SHA-256">SHA-256</option>
              <option value="SHA-1">SHA-1</option>
              <option value="SHA-384">SHA-384</option>
              <option value="SHA-512">SHA-512</option>
            </select>
          </label>
          <div class="row">
            <button class="btn primary" data-act="run">计算</button>
            <button class="btn ghost" data-act="clear">清空</button>
          </div>
          <div class="status" data-status></div>
          <div data-out-box></div>
          <p class="hint">Web Crypto 不提供 MD5（已被认为不安全），如有老系统兼容需求请使用 <code>SHA-1</code> 或自建实现。</p>
        </div>`;

      const input = bindInput(root, this.id);
      const algSelect = $('[data-alg]', root);

      const run = async () => {
        const text = input.value;
        if (!text) return setStatus(root, '请输入文本', 'err');
        const alg = algSelect.value;
        if (!crypto?.subtle) return setStatus(root, '❌ 当前环境不支持 Web Crypto（需要 HTTPS）', 'err');

        const bytes = new TextEncoder().encode(text);
        const digest = await crypto.subtle.digest(alg, bytes);
        const array = new Uint8Array(digest);
        const hex = Array.from(array, b => b.toString(16).padStart(2, '0')).join('');
        const b64 = btoa(String.fromCharCode(...array));

        $('[data-out-box]', root).innerHTML = `
          <div class="out">
            <div class="out-head"><span>${alg} · HEX</span><button class="btn ghost sm" data-copy="[data-hex]">复制</button></div>
            <pre class="code out-body" data-hex></pre>
          </div>
          <div class="out">
            <div class="out-head"><span>${alg} · Base64</span><button class="btn ghost sm" data-copy="[data-b64]">复制</button></div>
            <pre class="code out-body" data-b64></pre>
          </div>`;
        $('[data-hex]', root).textContent = hex;
        $('[data-b64]', root).textContent = b64;
        setStatus(root, `✅ ${alg} · 输入 ${bytes.length} 字节`, 'ok');
      };

      root.addEventListener('click', e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'run') run();
        else if (act === 'clear') {
          input.value = '';
          store.remove(LS.input(input.dataset.toolId));
          $('[data-out-box]', root).innerHTML = '';
          setStatus(root, '');
        }
      });
      input.addEventListener('input', debounce(() => { if (input.value.trim()) run(); }, 400));
      if (input.value.trim()) run();
    },
  };

  /* ============================================================
   * 工具 7 — 颜色
   * ============================================================ */

  const colorTool = {
    id: 'color',
    name: '颜色转换',
    sub: 'HEX / RGB / HSL',
    glyph: '◐',
    mount(root) {
      root.innerHTML = `
        <div class="page-head">
          <h1>颜色转换</h1>
          <p>HEX、RGB、HSL 互转，并查看对比度</p>
        </div>
        <div class="panel">
          <label class="field">
            <span>颜色值</span>
            <input class="code" data-input placeholder="#6b7fd7 / rgb(107,127,215) / hsl(228,55%,63%)">
          </label>
          <div class="row">
            <input type="color" data-picker value="#6b7fd7" style="width:52px;height:38px;padding:0;border:1px solid var(--border);border-radius:9px;background:var(--surface);cursor:pointer">
            <button class="btn primary" data-act="run">转换</button>
            <button class="btn ghost" data-act="clear">清空</button>
          </div>
          <div class="status" data-status></div>
          <div data-out-box></div>
        </div>`;

      const input = bindInput(root, this.id);
      const picker = $('[data-picker]', root);

      const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

      const parseColor = raw => {
        const s = raw.trim().toLowerCase();
        let m;
        if ((m = /^#?([0-9a-f]{3})$/.exec(s))) {
          const [r, g, b] = m[1].split('').map(c => parseInt(c + c, 16));
          return { r, g, b };
        }
        if ((m = /^#?([0-9a-f]{6})$/.exec(s))) {
          return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16) };
        }
        if ((m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(s))) {
          return { r: clamp(Math.round(+m[1]), 0, 255), g: clamp(Math.round(+m[2]), 0, 255), b: clamp(Math.round(+m[3]), 0, 255) };
        }
        if ((m = /^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/.exec(s))) {
          return hslToRgb(+m[1] % 360, +m[2] / 100, +m[3] / 100);
        }
        return null;
      };

      const rgbToHsl = ({ r, g, b }) => {
        const rn = r / 255, gn = g / 255, bn = b / 255;
        const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
        const l = (max + min) / 2;
        const d = max - min;
        if (!d) return { h: 0, s: 0, l: l * 100 };
        const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        let h;
        if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0));
        else if (max === gn) h = (bn - rn) / d + 2;
        else h = (rn - gn) / d + 4;
        return { h: h * 60, s: s * 100, l: l * 100 };
      };

      function hslToRgb(h, s, l) {
        const c = (1 - Math.abs(2 * l - 1)) * s;
        const hp = ((h % 360) + 360) % 360 / 60;
        const x = c * (1 - Math.abs((hp % 2) - 1));
        let rgb = [0, 0, 0];
        if (hp < 1) rgb = [c, x, 0];
        else if (hp < 2) rgb = [x, c, 0];
        else if (hp < 3) rgb = [0, c, x];
        else if (hp < 4) rgb = [0, x, c];
        else if (hp < 5) rgb = [x, 0, c];
        else rgb = [c, 0, x];
        const m = l - c / 2;
        return { r: Math.round((rgb[0] + m) * 255), g: Math.round((rgb[1] + m) * 255), b: Math.round((rgb[2] + m) * 255) };
      }

      const luminance = ({ r, g, b }) => {
        const [rl, gl, bl] = [r, g, b].map(v => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
      };

      const contrast = (a, b) => {
        const la = luminance(a), lb = luminance(b);
        return ((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05));
      };

      const render = color => {
        const { r, g, b } = color;
        const hsl = rgbToHsl(color);
        const hex = '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
        const vsWhite = contrast(color, { r: 255, g: 255, b: 255 });
        const vsBlack = contrast(color, { r: 0, g: 0, b: 0 });
        const grade = ratio => ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'AA Large' : '不达标';

        $('[data-out-box]', root).innerHTML = `
          <div class="swatch" style="background:${hex};margin-bottom:12px"></div>
          <dl class="kv">
            <dt>HEX</dt><dd>${hex}</dd>
            <dt>HEX (短)</dt><dd>${(r % 17 === 0 && g % 17 === 0 && b % 17 === 0) ? '#' + [r, g, b].map(v => (v / 17).toString(16)).join('') : '—'}</dd>
            <dt>RGB</dt><dd>rgb(${r}, ${g}, ${b})</dd>
            <dt>HSL</dt><dd>hsl(${Math.round(hsl.h)}, ${Math.round(hsl.s)}%, ${Math.round(hsl.l)}%)</dd>
            <dt>CSS 变量</dt><dd>--color: ${hex};</dd>
            <dt>对比白字</dt><dd>${vsWhite.toFixed(2)}:1 · ${grade(vsWhite)}</dd>
            <dt>对比黑字</dt><dd>${vsBlack.toFixed(2)}:1 · ${grade(vsBlack)}</dd>
          </dl>`;
        setStatus(root, '✅ 已转换', 'ok');
        picker.value = hex;
      };

      const run = () => {
        const color = parseColor(input.value);
        if (!color) {
          $('[data-out-box]', root).innerHTML = '';
          setStatus(root, '❌ 无法识别，请输入 HEX / RGB / HSL', 'err');
          return;
        }
        render(color);
      };

      root.addEventListener('click', e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'run') run();
        else if (act === 'clear') {
          input.value = '';
          store.remove(LS.input(input.dataset.toolId));
          $('[data-out-box]', root).innerHTML = '';
          setStatus(root, '');
        }
      });
      input.addEventListener('input', debounce(run, 250));
      picker.addEventListener('input', () => { input.value = picker.value; run(); });
      if (input.value.trim()) run();
    },
  };

  /* ============================================================
   * 工具 8 — 正则
   * ============================================================ */

  const regexTool = {
    id: 'regex',
    name: '正则测试',
    sub: '匹配高亮 / 捕获组',
    glyph: '.*',
    mount(root) {
      root.innerHTML = `
        <div class="page-head">
          <h1>正则测试</h1>
          <p>实时匹配、高亮结果，并列出捕获组</p>
        </div>
        <div class="panel">
          <div class="grid-2">
            <label class="field">
              <span>表达式（直接写 /pattern/flags 也可）</span>
              <input class="code" data-pattern placeholder="\\d{3,4}">
            </label>
            <label class="field">
              <span>标志</span>
              <input class="code" data-flags placeholder="gimsuy" value="g">
            </label>
          </div>
          <label class="field">
            <span>测试文本</span>
            <textarea class="code" data-input rows="7" spellcheck="false" placeholder="在这里粘贴要匹配的文本"></textarea>
          </label>
          <div class="status" data-status></div>
          <div data-out-box></div>
        </div>`;

      const patternInput = $('[data-pattern]', root);
      const flagsInput = $('[data-flags]', root);
      const textarea = bindInput(root, this.id);

      const run = () => {
        const box = $('[data-out-box]', root);
        let pattern = patternInput.value;
        let flags = flagsInput.value.trim();

        const literal = /^\/(.*)\/([gimsuy]*)$/s.exec(pattern);
        if (literal) {
          pattern = literal[1];
          flags = literal[2];
          flagsInput.value = flags;
        }
        if (!pattern) {
          box.innerHTML = '';
          setStatus(root, '');
          return;
        }

        let re;
        try {
          re = new RegExp(pattern, flags);
        } catch (err) {
          box.innerHTML = '';
          setStatus(root, `❌ ${err.message}`, 'err');
          return;
        }

        const text = textarea.value;
        const matches = [];
        if (re.global) {
          let m;
          re.lastIndex = 0;
          let guard = 0;
          while ((m = re.exec(text)) && guard++ < 5000) {
            matches.push(m);
            if (m[0] === '') re.lastIndex++;
          }
        } else {
          const m = re.exec(text);
          if (m) matches.push(m);
        }

        // 高亮
        let html = '';
        let cursor = 0;
        matches.forEach(m => {
          if (m.index < cursor) return;
          html += escapeHTML(text.slice(cursor, m.index));
          html += `<mark class="hl">${escapeHTML(m[0])}</mark>`;
          cursor = m.index + m[0].length;
        });
        html += escapeHTML(text.slice(cursor));

        const groupRows = matches.slice(0, 50).map((m, i) => {
          const groups = m.slice(1).map((g, gi) => `<dt>组 ${gi + 1}</dt><dd>${escapeHTML(g ?? 'undefined')}</dd>`).join('');
          const named = m.groups ? Object.entries(m.groups).map(([k, v]) => `<dt>${escapeHTML(k)}</dt><dd>${escapeHTML(v ?? 'undefined')}</dd>`).join('') : '';
          return `<dt>#${i + 1} @${m.index}</dt><dd>${escapeHTML(m[0]) || '(空字符串)'}</dd>${groups}${named}`;
        }).join('');

        box.innerHTML = `
          <div class="out">
            <div class="out-head"><span>高亮结果</span></div>
            <pre class="code out-body">${html || '<span style="opacity:.6">（空）</span>'}</pre>
          </div>
          ${matches.length ? `<div class="out">
            <div class="out-head"><span>匹配明细 · 共 ${matches.length} 处</span></div>
            <div style="max-height:40vh;overflow:auto"><dl class="kv">${groupRows}</dl></div>
          </div>` : ''}`;

        setStatus(root, matches.length ? `✅ 匹配到 ${matches.length} 处` : '没有匹配到内容', matches.length ? 'ok' : '');
      };

      [patternInput, flagsInput, textarea].forEach(el => el.addEventListener('input', debounce(run, 180)));
      run();
    },
  };

  /* ============================================================
   * 工具 9 — 文本
   * ============================================================ */

  const textTool = {
    id: 'text',
    name: '文本工具',
    sub: '统计 / 大小写 / 排序去重',
    glyph: '¶',
    mount(root) {
      root.innerHTML = `
        <div class="page-head">
          <h1>文本工具</h1>
          <p>字数统计、大小写与命名风格转换、行排序去重</p>
        </div>
        <div class="panel">
          <label class="field">
            <span>输入</span>
            <textarea class="code" data-input rows="9" spellcheck="false" placeholder="在这里输入文本"></textarea>
          </label>
          <div class="status" data-status></div>
          ${outBlock('结果')}
        </div>
        <div class="panel">
          <div class="panel-head"><h2>转换</h2><p>结果输出到上方结果框</p></div>
          <div class="row" style="margin-top:0">
            <button class="btn sm" data-act="upper">全部大写</button>
            <button class="btn sm" data-act="lower">全部小写</button>
            <button class="btn sm" data-act="title">首字母大写</button>
            <button class="btn sm" data-act="camel">camelCase</button>
            <button class="btn sm" data-act="snake">snake_case</button>
            <button class="btn sm" data-act="kebab">kebab-case</button>
            <button class="btn sm" data-act="trimLines">去首尾空格</button>
            <button class="btn sm" data-act="removeEmpty">删空行</button>
            <button class="btn sm" data-act="sortAsc">行排序 ↑</button>
            <button class="btn sm" data-act="sortDesc">行排序 ↓</button>
            <button class="btn sm" data-act="unique">去除重复行</button>
            <button class="btn sm" data-act="reverse">反转行序</button>
            <button class="btn sm" data-act="stripSpace">删除所有空白</button>
            <button class="btn sm" data-act="replace">替换到输入框</button>
          </div>
        </div>`;

      const input = bindInput(root, this.id);

      const words = s => (s.match(/[\u4e00-\u9fa5]/g)?.length || 0) + (s.match(/[A-Za-z0-9_'’-]+/g)?.length || 0);

      const stats = () => {
        const s = input.value;
        const lines = s ? s.split('\n') : [];
        const bytes = new TextEncoder().encode(s).length;
        const statsText = [
          `字符数（含空格）  ${[...s].length}`,
          `字符数（不含空格）${[...s.replace(/\s/g, '')].length}`,
          `词数              ${words(s)}`,
          `行数              ${lines.length}`,
          `非空行数          ${lines.filter(l => l.trim()).length}`,
          `UTF-8 字节数      ${bytes}`,
        ].join('\n');
        setOut(root, statsText);
        setStatus(root, '✅ 统计完成', 'ok');
      };

      const toWords = s => s
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .split(/[^A-Za-z0-9\u4e00-\u9fa5]+/)
        .filter(Boolean);

      const actions = {
        upper: () => setOut(root, input.value.toUpperCase()),
        lower: () => setOut(root, input.value.toLowerCase()),
        title: () => setOut(root, input.value.replace(/\b([a-zA-Z])/g, (m, c) => c.toUpperCase())),
        camel: () => setOut(root, toWords(input.value).map((w, i) =>
          i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()).join('')),
        snake: () => setOut(root, toWords(input.value).map(w => w.toLowerCase()).join('_')),
        kebab: () => setOut(root, toWords(input.value).map(w => w.toLowerCase()).join('-')),
        trimLines: () => setOut(root, input.value.split('\n').map(l => l.trim()).join('\n')),
        removeEmpty: () => setOut(root, input.value.split('\n').filter(l => l.trim()).join('\n')),
        sortAsc: () => setOut(root, input.value.split('\n').sort((a, b) => a.localeCompare(b, 'zh')).join('\n')),
        sortDesc: () => setOut(root, input.value.split('\n').sort((a, b) => b.localeCompare(a, 'zh')).join('\n')),
        unique: () => setOut(root, [...new Set(input.value.split('\n'))].join('\n')),
        reverse: () => setOut(root, input.value.split('\n').reverse().join('\n')),
        stripSpace: () => setOut(root, input.value.replace(/\s+/g, '')),
        replace() {
          const out = $('[data-out]', root).textContent;
          if (!out) return toast('结果为空', 'err');
          input.value = out;
          store.set(LS.input(input.dataset.toolId), out.slice(0, 200000));
          toast('已写回输入框', 'ok');
        },
      };

      input.addEventListener('input', debounce(stats, 250));
      root.addEventListener('click', e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act && actions[act]) actions[act]();
      });

      stats();
    },
  };

  /* ============================================================
   * 工具 10 — JWT
   * ============================================================ */

  const jwtTool = {
    id: 'jwt',
    name: 'JWT 解析',
    sub: 'Header / Payload / 过期',
    glyph: 'JWT',
    mount(root) {
      root.innerHTML = `
        <div class="page-head">
          <h1>JWT 解析</h1>
          <p>在本地解码 JWT 的 Header 与 Payload，并检查是否过期</p>
        </div>
        <div class="panel">
          <label class="field">
            <span>Token</span>
            <textarea class="code" data-input rows="5" spellcheck="false" placeholder="eyJhbGciOiJIUzI1NiIs..."></textarea>
          </label>
          <div class="row">
            <button class="btn primary" data-act="run">解析</button>
            <button class="btn ghost" data-act="clear">清空</button>
          </div>
          <div class="status" data-status></div>
          <div data-out-box></div>
          <p class="hint">⚠️ 仅解码，不校验签名。不要把真实生产环境的 token 粘贴到不可信的网页里。</p>
        </div>`;

      const input = bindInput(root, this.id);

      const b64urlDecode = part => {
        let s = part.replace(/-/g, '+').replace(/_/g, '/');
        s = s.padEnd(Math.ceil(s.length / 4) * 4, '=');
        const bin = atob(s);
        const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
        return new TextDecoder().decode(bytes);
      };

      const timeRow = (label, value) => {
        if (typeof value !== 'number') return '';
        const d = new Date(value * 1000);
        return `<dt>${label}</dt><dd>${d.toLocaleString()}（${value}）</dd>`;
      };

      const run = () => {
        const box = $('[data-out-box]', root);
        const token = input.value.trim();
        if (!token) { box.innerHTML = ''; setStatus(root, ''); return; }

        const parts = token.split('.');
        if (parts.length < 2) {
          box.innerHTML = '';
          setStatus(root, '❌ 不是合法的 JWT（至少需要两段）', 'err');
          return;
        }

        let header, payload;
        try {
          header = JSON.parse(b64urlDecode(parts[0]));
          payload = JSON.parse(b64urlDecode(parts[1]));
        } catch (err) {
          box.innerHTML = '';
          setStatus(root, `❌ 解码失败：${err.message}`, 'err');
          return;
        }

        let expNote = '';
        let expired = false;
        if (typeof payload.exp === 'number') {
          expired = payload.exp * 1000 < Date.now();
          expNote = expired ? '已过期' : '未过期';
        }

        box.innerHTML = `
          <div class="out">
            <div class="out-head"><span>Header</span><button class="btn ghost sm" data-copy="[data-header]">复制</button></div>
            <pre class="code out-body" data-header>${escapeHTML(JSON.stringify(header, null, 2))}</pre>
          </div>
          <div class="out">
            <div class="out-head"><span>Payload</span><button class="btn ghost sm" data-copy="[data-payload]">复制</button></div>
            <pre class="code out-body" data-payload>${escapeHTML(JSON.stringify(payload, null, 2))}</pre>
          </div>
          ${(timeRow('签发时间 iat', payload.iat) || timeRow('过期时间 exp', payload.exp) || timeRow('生效时间 nbf', payload.nbf)) ? `
          <dl class="kv" style="margin-top:12px">
            <dt>算法</dt><dd>${escapeHTML(String(header.alg ?? '—'))}</dd>
            ${timeRow('签发时间 iat', payload.iat)}
            ${timeRow('过期时间 exp', payload.exp)}
            ${timeRow('生效时间 nbf', payload.nbf)}
            ${expNote ? `<dt>状态</dt><dd>${expNote}</dd>` : ''}
          </dl>` : ''}`;

        setStatus(root, expNote === '已过期'
          ? '⚠️ 该 token 已过期'
          : '✅ 解析完成（未校验签名）', expNote === '已过期' ? '' : 'ok');
      };

      root.addEventListener('click', e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'run') run();
        else if (act === 'clear') {
          input.value = '';
          store.remove(LS.input(input.dataset.toolId));
          $('[data-out-box]', root).innerHTML = '';
          setStatus(root, '');
        }
      });
      input.addEventListener('input', debounce(run, 300));
      if (input.value.trim()) run();
    },
  };

  /* ============================================================
   * 工具 11 — 进制转换
   * ============================================================ */

  const radixTool = {
    id: 'radix',
    name: '进制转换',
    sub: '2 / 8 / 10 / 16 / 36',
    glyph: '01',
    mount(root) {
      root.innerHTML = `
        <div class="page-head">
          <h1>进制转换</h1>
          <p>支持 2 ~ 36 进制大整数（用 BigInt，不受 2^53 限制）</p>
        </div>
        <div class="panel">
          <div class="grid-2">
            <label class="field">
              <span>数值（支持 0x / 0b / 0o 前缀）</span>
              <input class="code" data-input placeholder="0xff">
            </label>
            <label class="field">
              <span>输入进制（自动 = 依据前缀或常见格式）</span>
              <select class="code" data-from>
                <option value="auto" selected>自动识别</option>
                <option value="2">2</option><option value="8">8</option>
                <option value="10">10</option>
                <option value="16">16</option><option value="36">36</option>
              </select>
            </label>
          </div>
          <div class="status" data-status></div>
          <div data-out-box></div>
        </div>`;

      const input = bindInput(root, this.id);
      const fromSelect = $('[data-from]', root);

      const detectBase = raw => {
        if (/^-?0[xX]/.test(raw)) return 16;
        if (/^-?0[bB]/.test(raw)) return 2;
        if (/^-?0[oO]/.test(raw)) return 8;
        if (/^-?\d+$/.test(raw)) return 10;
        if (/^[0-9a-fA-F]+$/.test(raw)) return 16;
        return 10;
      };

      const stripPrefix = raw => raw.replace(/^-?0[xXbBoO]/, m => (m.startsWith('-') ? '-' : ''));

      const run = () => {
        const box = $('[data-out-box]', root);
        const raw = input.value.trim();
        if (!raw) { box.innerHTML = ''; setStatus(root, ''); return; }

        const base = fromSelect.value === 'auto' ? detectBase(raw) : Number(fromSelect.value);
        const negative = raw.startsWith('-');
        const digits = stripPrefix(negative ? raw.slice(1) : raw).replace(/[_\s]/g, '');

        let value;
        try {
          if (!/^[0-9a-zA-Z]+$/.test(digits)) throw new Error('包含非法字符');
          let acc = 0n;
          const b = BigInt(base);
          for (const ch of digits.toLowerCase()) {
            const d = parseInt(ch, 36);
            if (Number.isNaN(d) || d >= base) throw new Error(`字符 "${ch}" 不属于 ${base} 进制`);
            acc = acc * b + BigInt(d);
          }
          value = negative ? -acc : acc;
        } catch (err) {
          box.innerHTML = '';
          setStatus(root, `❌ ${err.message}`, 'err');
          return;
        }

        const out = [2, 8, 10, 16, 36].map(b => {
          const text = (value < 0n ? -value : value).toString(b).toUpperCase();
          return `<dt>${b} 进制</dt><dd>${value < 0n ? '-' : ''}${text}</dd>`;
        }).join('');

        box.innerHTML = `<dl class="kv">${out}
          <dt>位数</dt><dd>${(value < 0n ? -value : value).toString(2).length} bit</dd>
        </dl>`;
        setStatus(root, `✅ 按 ${base} 进制解析`, 'ok');
      };

      input.addEventListener('input', debounce(run, 200));
      fromSelect.addEventListener('change', run);
      if (input.value.trim()) run();
    },
  };

  /* ============================================================
   * 工具 12 — 密码生成与管理
   * ============================================================ */

  const VAULT_STORE_KEY = 'devkit.vault';
  const VAULT_ITERATIONS = 310000;   // OWASP 2023 建议值（PBKDF2-SHA256）
  const AUTO_CLEAR_MS = 20000;       // 复制密码后清空剪贴板的延迟

  const bytesToB64 = buf => {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  };
  const b64ToBytes = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));

  async function deriveVaultKey(master, salt, iterations = VAULT_ITERATIONS) {
    const baseKey = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(master), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      baseKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function encryptVault(key, plaintext) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext));
    return { iv: bytesToB64(iv), ct: bytesToB64(ct) };
  }

  async function decryptVault(key, ivB64, ctB64) {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(ivB64) }, key, b64ToBytes(ctB64));
    return new TextDecoder().decode(pt);
  }

  /* --- 密码强度评估（zxcvbn-lite：熵 + 常见模式惩罚）--- */

  const COMMON_PATTERNS = [
    'password', '123456', '123456789', 'qwerty', '111111', '123123', 'abc123',
    'admin', 'letmein', 'welcome', 'monkey', 'dragon', 'iloveyou', '000000',
    '666666', '888888', 'woaini', '5201314', 'p@ssw0rd', 'passw0rd', 'qwertyuiop',
  ];

  function estimateStrength(pw) {
    if (!pw) return { bits: 0, score: 0, label: '空' };
    let pool = 0;
    if (/[a-z]/.test(pw)) pool += 26;
    if (/[A-Z]/.test(pw)) pool += 26;
    if (/[0-9]/.test(pw)) pool += 10;
    if (/[^A-Za-z0-9]/.test(pw)) pool += 33;

    let bits = pw.length * Math.log2(pool || 1);
    const lower = pw.toLowerCase();
    if (COMMON_PATTERNS.some(p => lower.includes(p))) bits = Math.min(bits, 18);

    const repeats = pw.length - new Set(pw).size;
    bits -= repeats * 2;

    if (/(?:0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef|qwer|asdf|zxcv)/i.test(pw)) bits -= 12;

    bits = Math.max(0, Math.min(bits, 200));
    const rounded = Math.round(bits);
    const score = rounded < 28 ? 0 : rounded < 40 ? 1 : rounded < 60 ? 2 : rounded < 80 ? 3 : 4;
    return { bits: rounded, score, label: ['很弱', '弱', '中等', '强', '很强'][score] };
  }

  /* --- 生成器 --- */

  const CHARSETS = {
    lower: 'abcdefghijklmnopqrstuvwxyz',
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    digits: '0123456789',
    symbols: '!@#$%^&*()-_=+[]{};:,.?/',
  };
  const AMBIGUOUS = new Set('Il1O0o|`\'"');

  // 无取模偏差的随机整数
  function randomInt(max) {
    const limit = Math.floor(0x100000000 / max) * max;
    const buf = new Uint32Array(1);
    let v;
    do { crypto.getRandomValues(buf); v = buf[0]; } while (v >= limit);
    return v % max;
  }

  const randomPick = str => str[randomInt(str.length)];

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // 256 个短词，每个词 8 bit 熵
  const WORDS = ('acorn amber anchor apple apron archer arrow aspen atlas autumn badge bamboo banana barrel basket beacon beetle bison blanket blossom bolt bonus border bottle boulder branch breeze bridge bronze brook bubble bucket buffet bundle butter cabin cactus camera candle canvas canyon carbon cargo carpet castle cedar cello chalk charm cherry chess chimney cider cinema circle citrus clarity cliff cloak cloud clover cobalt cocoa comet compass copper coral cosmos cotton cove crane crater crimson crystal cube cumin curl cypress dawn delta denim desert dial diamond diesel dolphin domain domino donut dove drift drum dune dusk eagle easel echo eclipse ember emerald engine envoy ether falcon fable feather fence fern ferry fiber field finch flame flint flora foam forest forge fossil fountain fox frost galaxy garden garnet gecko ginger glacier glade glass gleam globe glove granite grape gravel grove guitar harbor hazel helix heron hickory hollow honey horizon hotel hound iceberg igloo indigo ink inlet iris iron island ivory ivy jacket jade jaguar jasmine jasper jelly jewel jigsaw journey judge jungle juniper kayak kettle keystone kite koala ladder lagoon lantern larch laser latch lattice lava leaf ledge lemon lens lever lilac lily linen lion lizard lobby locket lotus lunar lynx magnet mango mantle maple marble marin meadow melody mica midnight mill mint mirror mist mole moon moss mountain murky nectar needle nickel nimbus noble north nugget oak oasis obsidian ocean ocher olive onyx opal orbit orchid otter owl pace paddle page palm panda paper parrot path pebble pelican pepper petal piano pier pine plank plasma plum plume pocket polar pond poppy portal prairie prism pulse quartz quill quiver rabbit radar raft rainbow raven reef relay relic ribbon ridge river robe rocket rose rover ruby ruffle saddle saffron sage sail salmon sand sapphire scarlet scout sedan shade shell shore signal silk silver sketch slate sleet slip slope solar sparrow sphere spice spiral spring spruce squid star steel stone storm summit sunset surf swan swift syrup tablet talon tapestry teak tempo thistle thunder tide timber topaz torch trail tulip tundra turtle twig umber umber unity urban valley vapor velvet vertex vessel violet vista vivid walnut wave whale wheat willow window winter wisp wolf wren yarn yarrow yellow zephyr zinc zone').split(' ');

  // 解析法算熵：长度 × log2(字符池大小)
  function entropyOfCharset(opts) {
    const pool = charsetPool(opts);
    if (!pool.length) return 0;
    return opts.length * Math.log2(pool.length);
  }

  function charsetPool(opts) {
    const { lower, upper, digits, symbols, noAmbiguous } = opts;
    let sets = [];
    if (lower) sets.push(CHARSETS.lower);
    if (upper) sets.push(CHARSETS.upper);
    if (digits) sets.push(CHARSETS.digits);
    if (symbols) sets.push(CHARSETS.symbols);
    if (!sets.length) sets = [CHARSETS.lower];
    if (noAmbiguous) {
      sets = sets.map(x => [...x].filter(c => !AMBIGUOUS.has(c)).join('')).filter(Boolean);
      if (!sets.length) sets = [[...CHARSETS.lower].filter(c => !AMBIGUOUS.has(c)).join('')];
    }
    return sets.join('');
  }

  function generateChars(opts) {
    const { length, upper, lower, digits, symbols, noAmbiguous, requireEach } = opts;
    let sets = [];
    if (lower) sets.push(CHARSETS.lower);
    if (upper) sets.push(CHARSETS.upper);
    if (digits) sets.push(CHARSETS.digits);
    if (symbols) sets.push(CHARSETS.symbols);
    if (!sets.length) sets = [CHARSETS.lower];

    if (noAmbiguous) {
      sets = sets.map(s => [...s].filter(c => !AMBIGUOUS.has(c)).join('')).filter(Boolean);
      if (!sets.length) sets = [...CHARSETS.lower].filter(c => !AMBIGUOUS.has(c));
    }

    const pool = sets.join('');
    const chars = [];

    if (requireEach) sets.forEach(set => chars.push(randomPick(set)));
    while (chars.length < length) chars.push(randomPick(pool));

    return shuffle(chars.slice(0, Math.max(length, chars.length))).join('').slice(0, length);
  }

  function generatePassphrase(opts) {
    const { words, separator } = opts;
    const picked = Array.from({ length: words }, () => WORDS[randomInt(WORDS.length)]);
    if (opts.capitalize) picked[0] = picked[0][0].toUpperCase() + picked[0].slice(1);
    if (opts.addNumber) {
      const idx = randomInt(picked.length);
      picked[idx] += String(randomInt(100));
    }
    return picked.join(separator);
  }

  /* --- 工具定义 --- */

  const passwordTool = {
    id: 'password',
    name: '密码生成',
    sub: '强密码 / 加密密码库',
    glyph: '🔑',
    mount(root) {
      const state = {
        tab: 'gen',
        key: null,
        vault: null,
        meta: store.get(VAULT_STORE_KEY, null),
        editing: null,
        revealed: new Set(),
        query: '',
        lastPassword: '',
        autoLockMs: 5 * 60 * 1000,
        idleTimer: null,
        pendingImport: null,
      };

      root.innerHTML = `
        <div class="page-head">
          <h1>密码生成与管理</h1>
          <p>生成强随机密码，或用主密码加密保存密码库 —— 全部在本机运算，不上传任何数据</p>
        </div>
        <div class="tabs">
          <button class="tab active" data-tab="gen">生成器</button>
          <button class="tab" data-tab="vault">密码库<span class="tab-badge" data-count hidden></span></button>
        </div>
        <div data-pane="gen"></div>
        <div data-pane="vault" hidden></div>`;

      const paneGen = $('[data-pane="gen"]', root);
      const paneVault = $('[data-pane="vault"]', root);
      const countBadge = $('[data-count]', root);

      /* ---------- 空闲自动锁定 ---------- */

      const resetIdle = () => {
        clearTimeout(state.idleTimer);
        if (!state.key || !state.autoLockMs) return;
        state.idleTimer = setTimeout(() => {
          lockVault();
          toast('密码库已自动锁定', '');
        }, state.autoLockMs);
      };

      const onActivity = () => resetIdle();
      root.addEventListener('pointerdown', onActivity);
      root.addEventListener('keydown', onActivity);

      /* ---------- 界面切换 ---------- */

      function switchTab(tab) {
        state.tab = tab;
        $$('.tab', root).forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
        paneGen.hidden = tab !== 'gen';
        paneVault.hidden = tab !== 'vault';
        if (tab === 'vault') renderVault();
      }

      function updateBadge() {
        const n = state.vault?.entries.length || 0;
        countBadge.hidden = !(state.key && n);
        countBadge.textContent = n ? String(n) : '';
      }

      /* ---------- 生成器 ---------- */

      paneGen.innerHTML = `
        <div class="panel">
          <div class="pw-out" data-pw aria-live="polite">点「生成」创建密码</div>
          <div class="strength" data-strength hidden>
            <div class="strength-bars" data-bars></div>
            <div class="strength-text" data-strength-text></div>
          </div>
          <div class="row">
            <button class="btn primary" data-act="gen">生成</button>
            <button class="btn" data-act="copy">复制</button>
            <button class="btn ghost" data-act="save">存入密码库</button>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h2>选项</h2><p>密码长度越长、字符集越多，熵越高</p></div>
          <div class="row" style="margin-top:0">
            <label class="check"><input type="radio" name="pwmode" value="chars" checked> 随机字符</label>
            <label class="check"><input type="radio" name="pwmode" value="words"> 易记短语</label>
          </div>

          <div data-mode="chars">
            <label class="field">
              <span>长度：<b data-len-label>20</b></span>
              <input type="range" min="8" max="64" value="20" data-len>
            </label>
            <div class="row">
              <label class="check"><input type="checkbox" data-opt="lower" checked> 小写 a-z</label>
              <label class="check"><input type="checkbox" data-opt="upper" checked> 大写 A-Z</label>
              <label class="check"><input type="checkbox" data-opt="digits" checked> 数字 0-9</label>
              <label class="check"><input type="checkbox" data-opt="symbols" checked> 符号 !@#$</label>
            </div>
            <div class="row">
              <label class="check"><input type="checkbox" data-opt="noAmbiguous"> 排除易混淆 Il1O0o</label>
              <label class="check"><input type="checkbox" data-opt="requireEach" checked> 每类至少一个</label>
            </div>
          </div>

          <div data-mode="words" hidden>
            <label class="field">
              <span>词数：<b data-words-label>5</b></span>
              <input type="range" min="3" max="10" value="5" data-words>
            </label>
            <div class="row">
              <label class="field" style="max-width:130px;margin:0">
                <span>分隔符</span>
                <input class="code" data-sep value="-" maxlength="3">
              </label>
              <label class="check"><input type="checkbox" data-opt="capitalize"> 首词大写</label>
              <label class="check"><input type="checkbox" data-opt="addNumber" checked> 随机加数字</label>
            </div>
          </div>

          <p class="hint">使用 <code>crypto.getRandomValues</code> 生成，带取模偏差消除。</p>
        </div>`;

      const pwOut = $('[data-pw]', paneGen);
      const strengthBox = $('[data-strength]', paneGen);
      const bars = $('[data-bars]', paneGen);
      const strengthText = $('[data-strength-text]', paneGen);
      const lenInput = $('[data-len]', paneGen);
      const lenLabel = $('[data-len-label]', paneGen);
      const wordsInput = $('[data-words]', paneGen);
      const wordsLabel = $('[data-words-label]', paneGen);
      const sepInput = $('[data-sep]', paneGen);

      bars.innerHTML = '<i></i><i></i><i></i><i></i>';

      const mode = () => $('input[name="pwmode"]:checked', paneGen).value;
      const opt = name => $(`[data-opt="${name}"]`, paneGen)?.checked;

      const scoreOfBits = bits => (bits < 28 ? 0 : bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4);
      const labelOfScore = score => ['很弱', '弱', '中等', '强', '很强'][score];

      function setStrength(pw, bits) {
        // 生成出来的密码用解析法算熵（短语按词库大小计），手输的才用启发式估算
        const b = typeof bits === 'number' ? Math.round(bits) : estimateStrength(pw).bits;
        const score = scoreOfBits(b);
        strengthBox.hidden = false;
        $$('i', bars).forEach((bar, i) => {
          bar.className = i < Math.max(1, score + 1) ? `on s${score}` : '';
        });
        strengthText.textContent = `${labelOfScore(score)} · 约 ${b} bit 熵`;
      }

      function generate() {
        const isWords = mode() === 'words';
        let pw, bits;

        if (isWords) {
          const words = Number(wordsInput.value);
          // 256 个词 = 8 bit/词；追加数字再 +log2(100)
          bits = words * 8 + (opt('addNumber') ? Math.log2(100) : 0);
          pw = generatePassphrase({
            words,
            separator: sepInput.value,
            capitalize: opt('capitalize'),
            addNumber: opt('addNumber'),
            wordCount: WORDS.length,
          });
        } else {
          const length = Number(lenInput.value);
          bits = entropyOfCharset({
            length,
            lower: opt('lower'), upper: opt('upper'),
            digits: opt('digits'), symbols: opt('symbols'),
            noAmbiguous: opt('noAmbiguous'),
          });
          pw = generateChars({
            length,
            lower: opt('lower'), upper: opt('upper'),
            digits: opt('digits'), symbols: opt('symbols'),
            noAmbiguous: opt('noAmbiguous'),
            requireEach: opt('requireEach'),
          });
        }

        state.lastPassword = pw;
        pwOut.textContent = pw;
        pwOut.classList.add('filled');
        setStrength(pw, bits);
        resetIdle();
      }

      function copySecret(text, label = '密码') {
        if (!text) return toast('还没有可复制的内容', 'err');
        writeClipboard(text).then(ok => {
          if (!ok) return toast('复制失败', 'err');
          toast(`${label}已复制，${AUTO_CLEAR_MS / 1000} 秒后自动清空剪贴板`, 'ok');
          setTimeout(async () => {
            try {
              const current = await navigator.clipboard.readText();
              if (current === text) await navigator.clipboard.writeText('');
            } catch { /* 没权限就跳过，不强行覆盖用户剪贴板 */ }
          }, AUTO_CLEAR_MS);
        });
      }

      paneGen.addEventListener('click', e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'gen') generate();
        else if (act === 'copy') copySecret(state.lastPassword);
        else if (act === 'save') {
          if (!state.key) {
            toast('请先在「密码库」里解锁或创建密码库', 'err');
            switchTab('vault');
            return;
          }
          if (!state.lastPassword) return toast('请先生成一个密码', 'err');
          state.editing = { id: '', title: '', username: '', password: state.lastPassword, url: '', note: '' };
          switchTab('vault');
          renderVault();
        }
      });

      paneGen.addEventListener('input', e => {
        if (e.target === lenInput) lenLabel.textContent = lenInput.value;
        if (e.target === wordsInput) wordsLabel.textContent = wordsInput.value;
      });

      paneGen.addEventListener('change', e => {
        if (e.target.name === 'pwmode') {
          const isWords = mode() === 'words';
          $('[data-mode="chars"]', paneGen).hidden = isWords;
          $('[data-mode="words"]', paneGen).hidden = !isWords;
          generate();
        }
      });

      $$('.tab', root).forEach(tab =>
        tab.addEventListener('click', () => switchTab(tab.dataset.tab)));

      /* ---------- 密码库 ---------- */

      const emptyVault = () => ({ v: 1, salt: '', entries: [], hint: '', createdAt: Date.now() });

      async function persist() {
        const { iv, ct } = await encryptVault(state.key, JSON.stringify({
          entries: state.vault.entries,
          hint: state.vault.hint,
          createdAt: state.vault.createdAt,
        }));
        const record = {
          v: 1,
          salt: state.vault.salt,
          iter: VAULT_ITERATIONS,
          iv, ct,
          updated: Date.now(),
        };
        store.set(VAULT_STORE_KEY, record);
        state.meta = record;
        updateBadge();
      }

      function lockVault() {
        state.key = null;
        state.vault = null;
        state.editing = null;
        state.revealed.clear();
        clearTimeout(state.idleTimer);
        updateBadge();
        if (state.tab === 'vault') renderVault();
      }

      async function createVault(master, hint, iterations) {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const key = await deriveVaultKey(master, salt, iterations);
        state.key = key;
        state.saltBytes = salt;
        state.vault = {
          ...emptyVault(),
          salt: bytesToB64(salt),
          hint,
          createdAt: Date.now(),
        };
        await persist();
        resetIdle();
      }

      async function unlockVault(master) {
        const meta = state.meta;
        const key = await deriveVaultKey(master, b64ToBytes(meta.salt), meta.iter || VAULT_ITERATIONS);
        const json = await decryptVault(key, meta.iv, meta.ct);   // 错误主密码在此抛出
        const data = JSON.parse(json);
        state.key = key;
        state.vault = {
          ...emptyVault(),
          salt: meta.salt,
          entries: Array.isArray(data.entries) ? data.entries : [],
          hint: data.hint || '',
          createdAt: data.createdAt || Date.now(),
        };
        resetIdle();
      }

      const strengthLabel = pw => {
        const s = estimateStrength(pw);
        return { cls: `s${s.score}`, text: `${s.label} · ${s.bits} bit` };
      };

      function renderVault() {
        if (!state.meta) return renderSetup();
        if (!state.key) return renderUnlock();
        return renderUnlocked();
      }

      /* ---- 首次创建 ---- */

      function renderSetup() {
        paneVault.innerHTML = `
          <div class="panel">
            <div class="panel-head"><h2>创建密码库</h2><p>设置一个主密码，用它加密整库条目</p></div>
            <label class="field">
              <span>主密码</span>
              <input class="code" type="password" data-master autocomplete="new-password" spellcheck="false">
            </label>
            <div class="strength" data-mstrength hidden>
              <div class="strength-bars" data-mbars><i></i><i></i><i></i><i></i></div>
              <div class="strength-text" data-mtext></div>
            </div>
            <label class="field" style="margin-top:10px">
              <span>再输一次</span>
              <input class="code" type="password" data-master2 autocomplete="new-password" spellcheck="false">
            </label>
            <label class="field" style="margin-top:10px">
              <span>提示语（可选，明文展示，别写主密码本身）</span>
              <input class="code" data-hint placeholder="例如：常用那句话的首字母">
            </label>
            <div class="row">
              <label class="check"><input type="checkbox" data-fast> 使用较快派生参数（低端设备提速约 4 倍）</label>
            </div>
            <div class="row"><button class="btn primary" data-act="create">创建密码库</button></div>
            <div class="status" data-status></div>
            <p class="hint">
              🔐 加密方式：PBKDF2-SHA256（${VAULT_ITERATIONS.toLocaleString()} 次）派生密钥 + AES-GCM-256 加密。
              主密码<strong>不会被保存</strong>，忘记了就无法恢复，请务必记牢或写进你信任的密码管理器。
            </p>
          </div>`;

        const m1 = $('[data-master]', paneVault);
        const m2 = $('[data-master2]', paneVault);
        const hintInput = $('[data-hint]', paneVault);
        const status = $('[data-status]', paneVault);
        const mBox = $('[data-mstrength]', paneVault);
        const mBars = $('[data-mbars]', paneVault);
        const mText = $('[data-mtext]', paneVault);

        m1.addEventListener('input', () => {
          const s = estimateStrength(m1.value);
          mBox.hidden = !m1.value;
          $$('i', mBars).forEach((bar, i) => { bar.className = i < Math.max(1, s.score + 1) ? `on s${s.score}` : ''; });
          mText.textContent = `${s.label} · 约 ${s.bits} bit 熵`;
        });

        $('[data-act="create"]', paneVault).addEventListener('click', async () => {
          const pw = m1.value;
          const s = estimateStrength(pw);
          if (pw.length < 8) return (status.textContent = '主密码至少 8 位', status.className = 'status err');
          if (s.bits < 40) return (status.textContent = `主密码太弱（${s.bits} bit），建议 50 bit 以上`, status.className = 'status err');
          if (pw !== m2.value) return (status.textContent = '两次输入不一致', status.className = 'status err');

          status.textContent = '正在加密创建…';
          status.className = 'status';
          try {
            await createVault(pw, hintInput.value.trim(),
              $('[data-fast]', paneVault).checked ? 100000 : VAULT_ITERATIONS);
            toast('密码库已创建', 'ok');
            renderVault();
          } catch (err) {
            status.textContent = `创建失败：${err.message}`;
            status.className = 'status err';
          }
        });
      }

      /* ---- 解锁 ---- */

      function renderUnlock() {
        const hint = state.meta?.hint;
        paneVault.innerHTML = `
          <div class="panel">
            <div class="panel-head"><h2>解锁密码库</h2><p>需要主密码才能解密内容</p></div>
            ${hint ? `<p class="hint" style="margin-top:0">💡 提示：${escapeHTML(hint)}</p>` : ''}
            <label class="field">
              <span>主密码</span>
              <input class="code" type="password" data-master autocomplete="current-password" spellcheck="false">
            </label>
            <div class="row"><button class="btn primary" data-act="unlock">解锁</button></div>
            <div class="status" data-status></div>
            <p class="hint">连续输错不会锁定账号，但每次尝试都需要完整跑一遍密钥派生（约 0.3~1 秒）。</p>
          </div>`;

        const input = $('[data-master]', paneVault);
        const status = $('[data-status]', paneVault);

        const doUnlock = async () => {
          if (!input.value) return;
          status.textContent = '正在解密…';
          status.className = 'status';
          try {
            await unlockVault(input.value);
            status.textContent = '';
            renderVault();
          } catch {
            status.textContent = '主密码错误';
            status.className = 'status err';
            input.select();
          }
        };

        $('[data-act="unlock"]', paneVault).addEventListener('click', doUnlock);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') doUnlock(); });
        input.focus();
      }

      /* ---- 条目列表 / 编辑 ---- */

      function renderUnlocked() {
        if (state.editing) return renderEditor();

        const entries = state.vault.entries;
        const q = state.query.trim().toLowerCase();
        const list = (q
          ? entries.filter(en => [en.title, en.username, en.url, en.note]
              .some(v => (v || '').toLowerCase().includes(q)))
          : entries
        ).slice().sort((a, b) => (b.updated || 0) - (a.updated || 0));

        paneVault.innerHTML = `
          <div data-vroot>
          <div class="panel">
            <div class="row" style="margin-top:0">
              <input class="code" data-search placeholder="搜索标题 / 用户名 / 网址" value="${escapeHTML(state.query)}" style="flex:1;min-width:160px">
              <button class="btn primary" data-act="new">新建</button>
              <button class="btn ghost" data-act="lock">锁定</button>
            </div>
            <div class="row" style="margin:6px 0 0">
              <label class="check">自动锁定
                <select class="code" data-autolock style="padding:4px 8px">
                  <option value="60000">1 分钟</option>
                  <option value="300000" selected>5 分钟</option>
                  <option value="900000">15 分钟</option>
                  <option value="0">不自动锁定</option>
                </select>
              </label>
              <span style="flex:1"></span>
              <button class="btn ghost sm" data-act="export">导出加密备份</button>
              <button class="btn ghost sm" data-act="import">导入备份</button>
            </div>
            <div data-import-box></div>
          </div>

          ${list.length ? `<div class="panel" style="padding:8px">
            <div class="entry-list">
              ${list.map(en => renderEntryRow(en)).join('')}
            </div>
          </div>` : `<div class="panel"><p class="hint" style="margin:0">
            ${entries.length ? '没有匹配的条目' : '密码库还是空的，点「新建」或回「生成器」生成一个密码再存进来'}
          </p></div>`}
          </div>`;

        const search = $('[data-search]', paneVault);
        search.addEventListener('input', debounce(() => {
          state.query = search.value;
          renderVault();
          const again = $('[data-search]', paneVault);
          again.focus();
          again.setSelectionRange(again.value.length, again.value.length);
        }, 180));

        $('[data-autolock]', paneVault).addEventListener('change', e => {
          state.autoLockMs = Number(e.target.value);
          resetIdle();
          toast(state.autoLockMs ? '已设置自动锁定' : '已关闭自动锁定', 'ok');
        });

        // 监听挂在每次重建的 data-vroot 上，避免在 paneVault 上无限累积
        $('[data-vroot]', paneVault).addEventListener('click', handleVaultClick);
      }

      function renderEntryRow(en) {
        const shown = state.revealed.has(en.id);
        const s = strengthLabel(en.password);
        return `
          <div class="entry" data-id="${escapeHTML(en.id)}">
            <div class="entry-main">
              <div class="entry-title">${escapeHTML(en.title || '(未命名)')}</div>
              <div class="entry-sub">
                ${en.username ? `<span>${escapeHTML(en.username)}</span>` : ''}
                <code class="entry-pw">${shown ? escapeHTML(en.password) : '••••••••'}</code>
                <span class="badge ${s.cls}">${s.text}</span>
              </div>
            </div>
            <div class="entry-actions">
              <button class="btn ghost sm" data-entry-act="reveal" title="显示/隐藏">${shown ? '隐藏' : '显示'}</button>
              <button class="btn ghost sm" data-entry-act="copy-pw">复制密码</button>
              ${en.username ? '<button class="btn ghost sm" data-entry-act="copy-user">复制账号</button>' : ''}
              <button class="btn ghost sm" data-entry-act="edit">编辑</button>
              <button class="btn ghost sm" data-entry-act="delete">删除</button>
            </div>
          </div>`;
      }

      function renderEditor() {
        const en = state.editing;
        const isNew = !en.id;
        paneVault.innerHTML = `
          <div data-vroot>
          <div class="panel">
            <div class="panel-head"><h2>${isNew ? '新建条目' : '编辑条目'}</h2><p>保存后立即加密写入本机</p></div>
            <div class="grid-2">
              <label class="field">
                <span>标题</span>
                <input class="code" data-f="title" value="${escapeHTML(en.title || '')}" placeholder="例如：GitHub">
              </label>
              <label class="field">
                <span>用户名 / 邮箱</span>
                <input class="code" data-f="username" value="${escapeHTML(en.username || '')}" placeholder="me@example.com" autocomplete="off" spellcheck="false">
              </label>
            </div>
            <label class="field" style="margin-top:12px">
              <span>密码</span>
              <input class="code" type="text" data-f="password" value="${escapeHTML(en.password || '')}" autocomplete="off" spellcheck="false">
            </label>
            <div class="strength" data-estrength hidden>
              <div class="strength-bars" data-ebars><i></i><i></i><i></i><i></i></div>
              <div class="strength-text" data-etext></div>
            </div>
            <div class="row">
              <button class="btn ghost sm" data-act="gen-here">生成一个强密码</button>
              <button class="btn ghost sm" data-act="copy-edit-pw">复制</button>
            </div>
            <div class="grid-2" style="margin-top:4px">
              <label class="field">
                <span>网址</span>
                <input class="code" data-f="url" value="${escapeHTML(en.url || '')}" placeholder="https://github.com" autocomplete="off" spellcheck="false">
              </label>
              <label class="field">
                <span>备注</span>
                <input class="code" data-f="note" value="${escapeHTML(en.note || '')}" placeholder="可选">
              </label>
            </div>
            <div class="row">
              <button class="btn primary" data-act="save-entry">保存</button>
              <button class="btn ghost" data-act="cancel-edit">取消</button>
            </div>
            <div class="status" data-status></div>
          </div>
          </div>`;

        const field = name => $(`[data-f="${name}"]`, paneVault);
        const pwField = field('password');
        const eBox = $('[data-estrength]', paneVault);
        const eBars = $('[data-ebars]', paneVault);
        const eText = $('[data-etext]', paneVault);

        const paintStrength = () => {
          const s = estimateStrength(pwField.value);
          eBox.hidden = !pwField.value;
          $$('i', eBars).forEach((bar, i) => { bar.className = i < Math.max(1, s.score + 1) ? `on s${s.score}` : ''; });
          eText.textContent = `${s.label} · 约 ${s.bits} bit 熵`;
        };
        pwField.addEventListener('input', paintStrength);
        paintStrength();

        const status = $('[data-status]', paneVault);

        const saveEntry = async () => {
          const title = field('title').value.trim();
          const password = field('password').value;
          if (!title) return (status.textContent = '标题不能为空', status.className = 'status err');
          if (!password) return (status.textContent = '密码不能为空', status.className = 'status err');

          const entry = {
            id: en.id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()),
            title,
            username: field('username').value.trim(),
            password,
            url: field('url').value.trim(),
            note: field('note').value.trim(),
            updated: Date.now(),
          };

          const idx = state.vault.entries.findIndex(x => x.id === entry.id);
          if (idx >= 0) state.vault.entries[idx] = entry;
          else state.vault.entries.push(entry);

          status.textContent = '正在加密保存…';
          status.className = 'status';
          try {
            await persist();
            state.editing = null;
            resetIdle();
            renderVault();
            toast('已保存', 'ok');
          } catch (err) {
            status.textContent = `保存失败：${err.message}`;
            status.className = 'status err';
          }
        };

        $('[data-vroot]', paneVault).addEventListener('click', e => {
          const act = e.target.closest('[data-act]')?.dataset.act;
          if (act === 'save-entry') saveEntry();
          else if (act === 'cancel-edit') { state.editing = null; renderVault(); }
          else if (act === 'gen-here') {
            pwField.value = generateChars({ length: 20, lower: true, upper: true, digits: true, symbols: true, requireEach: true });
            paintStrength();
          }
          else if (act === 'copy-edit-pw') copySecret(pwField.value);
        });

        field('title').focus();
      }

      function handleVaultClick(e) {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'new') {
          state.editing = { id: '', title: '', username: '', password: '', url: '', note: '' };
          renderVault();
          return;
        }
        if (act === 'lock') { lockVault(); toast('已锁定', 'ok'); return; }
        if (act === 'export') { exportBackup(); return; }
        if (act === 'import') { openImport(); return; }

        const entryAct = e.target.closest('[data-entry-act]')?.dataset.entryAct;
        if (!entryAct) return;
        const row = e.target.closest('[data-id]');
        const entry = state.vault.entries.find(x => x.id === row.dataset.id);
        if (!entry) return;

        if (entryAct === 'reveal') {
          if (state.revealed.has(entry.id)) state.revealed.delete(entry.id);
          else state.revealed.add(entry.id);
          renderVault();
        }
        if (entryAct === 'copy-pw') copySecret(entry.password);
        if (entryAct === 'copy-user') copySecret(entry.username, '账号');
        if (entryAct === 'edit') { state.editing = { ...entry }; renderVault(); }
        if (entryAct === 'delete') {
          if (!confirm(`删除「${entry.title}」？此操作不可撤销。`)) return;
          state.vault.entries = state.vault.entries.filter(x => x.id !== entry.id);
          persist().then(() => { renderVault(); toast('已删除', 'ok'); });
        }
      }

      /* ---- 备份导出 / 导入 ---- */

      function exportBackup() {
        const meta = state.meta;
        if (!meta) return;
        const payload = JSON.stringify({
          app: 'devkit', kind: 'password-vault', version: 1,
          salt: meta.salt, iter: meta.iter, iv: meta.iv, ct: meta.ct,
          exportedAt: new Date().toISOString(),
        }, null, 2);

        const blob = new Blob([payload], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `devkit-vault-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast('已导出加密备份（仍需主密码才能解开）', 'ok');
      }

      function openImport() {
        const box = $('[data-import-box]', paneVault);
        if (!box) return;
        box.innerHTML = `
          <div class="import-box">
            <input type="file" accept="application/json,.json" data-import-file hidden>
            <div class="row" style="margin:10px 0 0">
              <button class="btn sm" data-act="pick-file">选择备份文件</button>
              <span class="hint" style="margin:0" data-import-name>未选择文件</span>
            </div>
            <div class="row" data-import-pw hidden>
              <input class="code" type="password" data-import-master placeholder="该备份的主密码" autocomplete="off" style="flex:1;min-width:160px">
              <button class="btn primary sm" data-act="do-import">解密并合并</button>
            </div>
          </div>`;

        const fileInput = $('[data-import-file]', box);
        const nameEl = $('[data-import-name]', box);
        const pwRow = $('[data-import-pw]', box);

        box.addEventListener('click', async e => {
          const act = e.target.closest('[data-act]')?.dataset.act;
          if (act === 'pick-file') fileInput.click();
          if (act === 'do-import') {
            if (!state.pendingImport) return;
            const master = $('[data-import-master]', box).value;
            if (!master) return toast('请输入该备份的主密码', 'err');
            try {
              const f = state.pendingImport;
              const key = await deriveVaultKey(master, b64ToBytes(f.salt), f.iter || VAULT_ITERATIONS);
              const json = await decryptVault(key, f.iv, f.ct);
              const data = JSON.parse(json);
              const incoming = Array.isArray(data.entries) ? data.entries : [];

              let added = 0, updated = 0;
              incoming.forEach(en => {
                const idx = state.vault.entries.findIndex(x => x.id === en.id);
                if (idx >= 0) { state.vault.entries[idx] = en; updated++; }
                else { state.vault.entries.push(en); added++; }
              });
              await persist();
              state.pendingImport = null;
              renderVault();
              toast(`导入完成：新增 ${added} 条，覆盖 ${updated} 条`, 'ok');
            } catch {
              toast('解密失败：主密码不对或文件已损坏', 'err');
            }
          }
        });

        fileInput.addEventListener('change', async () => {
          const file = fileInput.files?.[0];
          if (!file) return;
          nameEl.textContent = file.name;
          try {
            const parsed = JSON.parse(await file.text());
            if (parsed.kind !== 'password-vault' || !parsed.salt || !parsed.iv || !parsed.ct) {
              throw new Error('不是 DevKit 密码库备份');
            }
            state.pendingImport = parsed;
            pwRow.hidden = false;
            $('[data-import-master]', box).focus();
          } catch (err) {
            state.pendingImport = null;
            pwRow.hidden = true;
            toast(err.message, 'err');
          }
        });
      }

      /* ---------- 启动 ---------- */

      updateBadge();
      generate();

      return () => {
        clearTimeout(state.idleTimer);
        state.key = null;
        state.vault = null;
      };
    },
  };

  /* ============================================================
   * 关于 / 设置
   * ============================================================ */

  const aboutTool = {
    id: 'about',
    name: '关于与设置',
    sub: '安装 / 缓存 / 数据',
    glyph: '⚙',
    hiddenInNav: true,
    mount(root) {
      const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
      const storageUsed = () => {
        let chars = 0;
        Object.keys(localStorage).filter(k => k.startsWith('devkit.')).forEach(k => {
          chars += (localStorage.getItem(k) || '').length;
        });
        return chars;
      };

      root.innerHTML = `
        <div class="page-head">
          <h1>关于与设置</h1>
          <p>DevKit —— 一个装进浏览器的开发者工具箱</p>
        </div>

        <div class="panel">
          <div class="panel-head"><h2>安装为应用</h2><p>离线可用，像原生 App 一样从桌面启动</p></div>
          <div class="row" style="margin-top:0">
            <button class="btn primary" data-act="install">安装到桌面</button>
            <span class="hint" style="margin:0" data-install-state></span>
          </div>
          <p class="hint">
            <strong>iOS / iPadOS：</strong>Safari 中点击「分享」→「添加到主屏幕」。<br>
            <strong>Android：</strong>Chrome 菜单 →「安装应用」或「添加到主屏幕」。<br>
            <strong>桌面 Chrome / Edge：</strong>点击地址栏右侧的安装图标。
          </p>
        </div>

        <div class="panel">
          <div class="panel-head"><h2>本地数据</h2><p>所有内容都只保存在这台设备的浏览器里</p></div>
          <dl class="kv">
            <dt>占用</dt><dd data-storage>—</dd>
            <dt>运行模式</dt><dd>${standalone ? '独立应用（已安装）' : '浏览器标签页'}</dd>
            <dt>网络</dt><dd data-net>—</dd>
            <dt>Service Worker</dt><dd data-sw>—</dd>
          </dl>
          <div class="row">
            <button class="btn danger" data-act="wipe">清除所有本地数据</button>
          </div>
          <p class="hint">清除后各工具的输入草稿与主题设置将全部重置。</p>
        </div>

        <div class="panel">
          <div class="panel-head"><h2>关于</h2><p>版本 1.0.0 · 纯前端 · 零依赖</p></div>
          <p class="hint">
            DevKit 是一个可安装的 PWA：断网也能用，数据不上传。<br>
            技术栈：原生 HTML / CSS / JavaScript + Service Worker，无框架、无构建步骤。<br>
            仓库：<a href="https://github.com/passionlove/passionlove.github.io" target="_blank" rel="noopener">GitHub</a>
            · 站点：<a href="/">篮球记分</a> · <a href="/writer/">墨境写作</a>
          </p>
        </div>`;

      $('[data-storage]', root).textContent = `${(storageUsed() / 1024).toFixed(1)} KB`;
      $('[data-net]', root).textContent = navigator.onLine ? '在线' : '离线';
      $('[data-sw]', root).textContent = 'serviceWorker' in navigator
        ? (navigator.serviceWorker.controller ? '已启用' : '未激活')
        : '不支持';

      const stateEl = $('[data-install-state]', root);
      const updateState = () => {
        stateEl.textContent = standalone
          ? '✅ 已安装'
          : (window.__devkitInstallPrompt ? '检测到可安装' : '通过浏览器菜单安装');
      };
      updateState();

      const onInstallAvailable = () => updateState();
      window.addEventListener('devkit:installable', onInstallAvailable);

      root.addEventListener('click', e => {
        const act = e.target.closest('[data-act]')?.dataset.act;
        if (act === 'install') {
          if (window.__devkitInstall()) toast('已发起安装', 'ok');
          else toast('请用浏览器菜单「安装应用」', '');
        }
        if (act === 'wipe') {
          if (confirm('确定清除 DevKit 的所有本地数据？\n\n这会同时删除加密密码库，且无法恢复（没有主密码备份就永久丢失）。')) {
            store.clearAll();
            toast('已清除，正在重载…', 'ok');
            setTimeout(() => location.reload(), 600);
          }
        }
      });

      return () => window.removeEventListener('devkit:installable', onInstallAvailable);
    },
  };

  /* ============================================================
   * 工具注册表
   * ============================================================ */

  const TOOLS = [
    jsonTool, b64Tool, urlTool, timeTool, uuidTool, hashTool,
    colorTool, regexTool, textTool, jwtTool, radixTool, passwordTool, aboutTool,
  ];

  /* ============================================================
   * 外壳：导航、主题、路由
   * ============================================================ */

  const view = $('#view');
  const grid = $('#grid');
  const searchInput = $('#search');
  const drawer = $('#drawer');
  const menuBtn = $('#menu-btn');
  const toolNameEl = $('#tool-name');
  const toolGlyphEl = $('#tool-glyph');

  let currentTool = null;
  let cleanup = null;

  const visibleTools = () => TOOLS.filter(t => !t.hiddenInNav);

  /* ---------- 抽屉 ---------- */

  function openDrawer() {
    drawer.hidden = false;
    document.body.classList.add('drawer-open');
    menuBtn.setAttribute('aria-expanded', 'true');
    renderGrid(searchInput.value);
    requestAnimationFrame(() => {
      searchInput.focus();
      searchInput.select();
    });
  }

  function closeDrawer() {
    drawer.hidden = true;
    document.body.classList.remove('drawer-open');
    menuBtn.setAttribute('aria-expanded', 'false');
  }

  menuBtn.addEventListener('click', () => {
    if (drawer.hidden) openDrawer();
    else closeDrawer();
  });

  drawer.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) closeDrawer();
  });

  /* ---------- 工具网格 ---------- */

  function renderGrid(keyword = '') {
    const kw = keyword.trim().toLowerCase();
    const list = visibleTools().filter(t =>
      !kw || t.name.toLowerCase().includes(kw) || t.sub.toLowerCase().includes(kw) || t.id.includes(kw));

    grid.innerHTML = list.length
      ? list.map(t => `
        <button class="tool-card ${currentTool?.id === t.id ? 'active' : ''}" data-tool="${t.id}">
          <span class="tool-card-glyph">${escapeHTML(t.glyph)}</span>
          <span class="tool-card-body">
            <b>${escapeHTML(t.name)}</b>
            <small>${escapeHTML(t.sub)}</small>
          </span>
        </button>`).join('')
      : '<p class="grid-empty">没有匹配的工具</p>';
  }

  function openTool(id, { remember = true } = {}) {
    const tool = TOOLS.find(t => t.id === id) || TOOLS[0];
    if (cleanup) { try { cleanup(); } catch (e) { console.warn(e); } }
    cleanup = null;

    currentTool = tool;
    view.innerHTML = '';
    $('#main').scrollTop = 0;
    window.scrollTo(0, 0);

    const host = document.createElement('div');
    view.appendChild(host);

    try {
      const maybeCleanup = tool.mount(host);
      if (typeof maybeCleanup === 'function') cleanup = maybeCleanup;
    } catch (err) {
      host.innerHTML = `<div class="panel"><div class="panel-head"><h2>出错了</h2><p>${escapeHTML(err.message)}</p></div></div>`;
      console.error(err);
    }

    // 顶栏是唯一的标题来源，去掉页面里重复的 h1
    host.querySelector('.page-head h1')?.remove();

    toolNameEl.textContent = tool.name;
    toolGlyphEl.textContent = tool.glyph;
    document.title = `${tool.name} · DevKit`;

    renderGrid(searchInput.value);
    if (remember) store.set(LS.tool, tool.id);

    const url = new URL(location.href);
    if (tool.id === 'about') url.searchParams.delete('tool');
    else url.searchParams.set('tool', tool.id);
    history.replaceState(null, '', url);
  }

  grid.addEventListener('click', e => {
    const btn = e.target.closest('[data-tool]');
    if (!btn) return;
    openTool(btn.dataset.tool);
    closeDrawer();
  });

  searchInput.addEventListener('input', debounce(() => renderGrid(searchInput.value), 120));
  searchInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const first = grid.querySelector('[data-tool]');
      if (first) { openTool(first.dataset.tool); closeDrawer(); }
    }
    if (e.key === 'Escape') {
      if (searchInput.value) { searchInput.value = ''; renderGrid(); }
      else closeDrawer();
    }
  });

  document.addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openDrawer();
      return;
    }
    if (e.key === '/' && !typing && drawer.hidden) {
      e.preventDefault();
      openDrawer();
      return;
    }
    if (e.key === 'Escape' && !drawer.hidden) closeDrawer();
  });

  /* 主题 */
  const themeBtn = $('#theme-btn');
  const metaTheme = $('#meta-theme');

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    metaTheme.setAttribute('content', theme === 'light' ? '#f6f7fb' : '#0f1117');
    themeBtn.textContent = theme === 'light' ? '☀️' : '🌙';
    store.set(LS.theme, theme);
  }

  themeBtn.addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  });

  $('#about-btn').addEventListener('click', () => openTool('about', { remember: false }));

  applyTheme(store.get(LS.theme, 'dark'));

  /* 网络状态 */
  const netDot = $('#net-dot');
  function updateNet() {
    const online = navigator.onLine;
    netDot.classList.toggle('offline', !online);
    netDot.title = online ? '在线' : '离线（使用缓存版本）';
  }
  window.addEventListener('online', updateNet);
  window.addEventListener('offline', updateNet);
  updateNet();

  /* ============================================================
   * PWA：安装 + Service Worker
   * ============================================================ */

  const installBtn = $('#install-btn');
  let deferredPrompt = null;

  window.__devkitInstall = async () => {
    if (!deferredPrompt) return false;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    installBtn.hidden = true;
    if (outcome === 'accepted') toast('安装中…', 'ok');
    return true;
  };

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    installBtn.hidden = false;
    window.dispatchEvent(new Event('devkit:installable'));
  });

  installBtn.addEventListener('click', () => {
    if (!window.__devkitInstall()) toast('请用浏览器菜单「安装应用」或「添加到主屏幕」');
  });

  window.addEventListener('appinstalled', () => {
    installBtn.hidden = true;
    deferredPrompt = null;
    toast('已安装到桌面 🎉', 'ok');
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });

        const promptUpdate = worker => {
          toast('有新版本可用', 'ok', {
            label: '立即更新',
            onClick: () => worker.postMessage({ type: 'SKIP_WAITING' }),
          });
        };

        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(worker);
          });
        });

        if (registration.waiting && navigator.serviceWorker.controller) promptUpdate(registration.waiting);

        let reloading = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (reloading) return;
          reloading = true;
          location.reload();
        });
      } catch (err) {
        console.warn('Service Worker 注册失败：', err);
      }
    });
  }

  /* ============================================================
   * 启动
   * ============================================================ */

  const fromURL = new URL(location.href).searchParams.get('tool');
  const initial = TOOLS.some(t => t.id === fromURL) && fromURL !== 'about'
    ? fromURL
    : store.get(LS.tool, 'json');

  renderGrid();
  openTool(initial);
})();
