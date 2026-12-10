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

  async function copyText(text) {
    if (!text) return toast('没有内容可复制', 'err');
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制到剪贴板', 'ok');
    } catch {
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
            · 站点：<a href="/writer/">墨境写作</a>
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
          if (confirm('确定清除 DevKit 的所有本地数据？此操作不可撤销。')) {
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
    colorTool, regexTool, textTool, jwtTool, radixTool, aboutTool,
  ];

  /* ============================================================
   * 外壳：导航、主题、路由
   * ============================================================ */

  const view = $('#view');
  const nav = $('#nav');
  const searchInput = $('#search');

  let currentTool = null;
  let cleanup = null;

  const visibleTools = () => TOOLS.filter(t => !t.hiddenInNav);

  function renderNav(keyword = '') {
    const kw = keyword.trim().toLowerCase();
    const list = visibleTools().filter(t =>
      !kw || t.name.toLowerCase().includes(kw) || t.sub.toLowerCase().includes(kw) || t.id.includes(kw));

    nav.innerHTML = list.length
      ? list.map(t => `
        <button class="nav-item ${currentTool?.id === t.id ? 'active' : ''}" data-tool="${t.id}">
          <span class="nav-glyph">${escapeHTML(t.glyph)}</span>
          <span>${escapeHTML(t.name)}</span>
        </button>`).join('')
      : '<p class="nav-empty">没有匹配的工具</p>';
  }

  function openTool(id, { remember = true } = {}) {
    const tool = TOOLS.find(t => t.id === id) || TOOLS[0];
    if (cleanup) { try { cleanup(); } catch (e) { console.warn(e); } }
    cleanup = null;

    currentTool = tool;
    view.innerHTML = '';
    view.scrollTop = 0;
    $('#main').scrollTop = 0;

    const host = document.createElement('div');
    view.appendChild(host);

    try {
      const maybeCleanup = tool.mount(host);
      if (typeof maybeCleanup === 'function') cleanup = maybeCleanup;
    } catch (err) {
      host.innerHTML = `<div class="panel"><div class="panel-head"><h2>出错了</h2><p>${escapeHTML(err.message)}</p></div></div>`;
      console.error(err);
    }

    renderNav(searchInput.value);
    if (remember) store.set(LS.tool, tool.id);

    // 移动端横向导航：把当前工具滚到可见处
    const activeChip = nav.querySelector('.nav-item.active');
    if (activeChip && window.innerWidth <= 780) {
      activeChip.scrollIntoView({ inline: 'center', block: 'nearest' });
    }

    const url = new URL(location.href);
    if (tool.id === 'about') url.searchParams.delete('tool');
    else url.searchParams.set('tool', tool.id);
    history.replaceState(null, '', url);
  }

  nav.addEventListener('click', e => {
    const btn = e.target.closest('[data-tool]');
    if (btn) openTool(btn.dataset.tool);
  });

  searchInput.addEventListener('input', debounce(() => renderNav(searchInput.value), 120));
  searchInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      const first = nav.querySelector('[data-tool]');
      if (first) { openTool(first.dataset.tool); searchInput.blur(); }
    }
    if (e.key === 'Escape') { searchInput.value = ''; renderNav(); searchInput.blur(); }
  });

  document.addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
      return;
    }
    if (e.key === '/' && !typing) {
      e.preventDefault();
      searchInput.focus();
    }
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

  renderNav();
  openTool(initial);
})();
