/* 篮球记分牌 · Baller
 * 纯前端、零依赖、离线可用。所有比赛数据只存本机 localStorage。
 */
(() => {
  'use strict';

  /* ============================================================
   * 基础工具
   * ============================================================ */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const escapeHTML = s => String(s ?? '').replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

  function debounce(fn, ms = 200) {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }

  function toast(message, type = '') {
    const wrap = $('#toast-wrap');
    const node = document.createElement('div');
    node.className = `toast ${type}`;
    node.textContent = message;
    wrap.appendChild(node);
    setTimeout(() => {
      node.style.transition = 'opacity .2s';
      node.style.opacity = '0';
      setTimeout(() => node.remove(), 220);
    }, 1800);
  }

  /* ============================================================
   * 规则预设
   * ============================================================ */

  const PRESETS = {
    fiba: {
      label: 'FIBA 4×10′', periods: 4, periodMinutes: 10, overtimeMinutes: 5,
      shotClock: 24, foulOut: 5, teamFoulLimit: 5, timeouts: 2,
    },
    nba: {
      label: 'NBA 4×12′', periods: 4, periodMinutes: 12, overtimeMinutes: 5,
      shotClock: 24, foulOut: 6, teamFoulLimit: 5, timeouts: 7,
    },
    x3: {
      label: '3×3 10′', periods: 1, periodMinutes: 10, overtimeMinutes: 1,
      shotClock: 12, foulOut: 5, teamFoulLimit: 6, timeouts: 1,
    },
    custom: {
      label: '自定义', periods: 4, periodMinutes: 10, overtimeMinutes: 5,
      shotClock: 24, foulOut: 5, teamFoulLimit: 5, timeouts: 2,
    },
  };

  const FOUL_TYPES = [
    { id: 'p', label: '普通犯规', short: '普通' },
    { id: 't', label: '技术犯规', short: '技术' },
    { id: 'u', label: '违体犯规', short: '违体' },
    { id: 'd', label: '取消资格', short: '夺权' },
  ];

  const TEAM_IDS = ['home', 'away'];

  /* ============================================================
   * 状态
   * ============================================================ */

  const GAME_KEY = 'baller.game';
  const HISTORY_LIMIT = 60;

  let game = null;
  let history = [];
  let rafId = null;
  let lastTs = 0;
  let wakeLock = null;
  let boardEl = null;

  const ui = {
    selected: { home: null, away: null },
    picker: null,          // { kind, team, playerId }
    summaryOpen: false,
    boardOpen: false,
  };

  /* ---------- 持久化 ---------- */

  const save = () => {
    try {
      localStorage.setItem(GAME_KEY, JSON.stringify({
        ...game,
        running: false,      // 刷新后一律暂停，避免时钟跑飞
      }));
    } catch { /* 配额满忽略 */ }
  };

  const saveDebounced = debounce(save, 180);

  function loadGame() {
    try {
      const raw = localStorage.getItem(GAME_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || !data.teams || !data.config) return null;
      data.running = false;
      return data;
    } catch { return null; }
  }

  /* ---------- 构造 ---------- */

  function makePlayer(number = '', name = '') {
    return { id: uid(), number, name, onCourt: false, score: 0, fouls: 0, seconds: 0 };
  }

  function makeTeam(id, name, color) {
    return {
      id, name, color,
      score: 0,
      periodScores: [],
      teamFouls: [],
      timeoutsLeft: 0,
      players: [],
    };
  }

  function newGame(config, homeName, awayName) {
    const cfg = { ...config };
    const g = {
      v: 1,
      createdAt: Date.now(),
      status: 'live',
      preset: config.preset || 'custom',
      config: cfg,
      period: 1,
      remainingMs: cfg.periodMinutes * 60000,
      shotClockMs: cfg.shotClock * 1000,
      running: false,
      possession: 'home',
      teams: {
        home: makeTeam('home', homeName || '主队', '#3b82f6'),
        away: makeTeam('away', awayName || '客队', '#ef4444'),
      },
      events: [],
    };
    TEAM_IDS.forEach(id => {
      g.teams[id].timeoutsLeft = cfg.timeouts;
      g.teams[id].periodScores = [0];
      g.teams[id].teamFouls = [0];
    });
    return g;
  }

  /* ---------- 撤销历史 ---------- */

  function snapshot() {
    history.push(JSON.stringify({
      teams: game.teams,
      events: game.events,
      period: game.period,
      remainingMs: game.remainingMs,
      shotClockMs: game.shotClockMs,
      possession: game.possession,
      status: game.status,
    }));
    if (history.length > HISTORY_LIMIT) history.shift();
  }

  function undo() {
    const raw = history.pop();
    if (!raw) return toast('没有可撤销的操作', 'err');
    const snap = JSON.parse(raw);
    // 重新生成本地引用的配置无关字段
    Object.assign(game, {
      teams: snap.teams,
      events: snap.events,
      period: snap.period,
      remainingMs: snap.remainingMs,
      shotClockMs: snap.shotClockMs,
      possession: snap.possession,
      status: snap.status,
      running: false,
    });
    TEAM_IDS.forEach(id => { ui.selected[id] = null; });
    save();
    renderAll();
    toast('已撤销');
  }

  /* ============================================================
   * 计时
   * ============================================================ */

  const twice = n => String(n).padStart(2, '0');

  function formatClock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${twice(m)}:${twice(s)}`;
  }

  function formatShot(ms) {
    if (ms <= 0) return '0';
    return String(Math.ceil(ms / 1000));
  }

  function formatMinutes(seconds) {
    const total = Math.floor(seconds);
    return `${twice(Math.floor(total / 60))}:${twice(total % 60)}`;
  }

  /* 蜂鸣音：Web Audio 现场合成，不引入音频文件 */
  let audioCtx = null;
  function buzz(frequency = 880, duration = 0.7) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.22, audioCtx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration + 0.02);
    } catch { /* 没有音频权限就静默 */ }
  }

  function runningLabel() {
    if (game.period <= game.config.periods) return `第 ${game.period} 节`;
    return `加时 ${game.period - game.config.periods}`;
  }

  /* 用墙上时钟差值推进，而不是累加动画帧间隔：
   * 标签页切到后台时 rAF / 定时器都会被节流，记分牌的时钟不能因此变慢。 */
  function startLoop() {
    if (rafId) return;
    lastTs = Date.now();
    rafId = setInterval(tick, 100);
    setInterval(() => {
      if (game && game.running && game.status === 'live') updatePlayerTimes();
    }, 500);
  }

  function tick() {
    const now = Date.now();
    // 超过 30 秒的间隔视为设备休眠，不计入比赛时间
    const dt = Math.min(now - lastTs, 30000);
    lastTs = now;

    if (!game || !game.running) return;

    TEAM_IDS.forEach(id => {
      game.teams[id].players.forEach(p => {
        if (p.onCourt) p.seconds += dt / 1000;
      });
    });

    game.remainingMs = Math.max(0, game.remainingMs - dt);

    if (game.config.shotClock > 0) {
      const was = game.shotClockMs;
      game.shotClockMs = Math.max(0, game.shotClockMs - dt);
      if (was > 0 && game.shotClockMs === 0) {
        buzz(1200, 0.5);
        toast('24 秒违例', 'err');
      }
    }

    if (game.remainingMs === 0) {
      game.running = false;
      buzz(660, 1.1);
      toast(`${runningLabel()}结束`, 'ok');
      saveDebounced();
      paintDeskControls();
    }

    updateClockView();
  }

  function toggleClock() {
    if (game.remainingMs <= 0) return toast('本节已结束，请进入下一节', 'err');
    game.running = !game.running;
    if (game.running) {
      // 第一次开表时把在场球员补上
      saveDebounced();
    }
    paintDeskControls();
    updateClockView();
  }

  /* ============================================================
   * 记分与统计
   * ============================================================ */

  function addEvent(ev) {
    game.events.unshift({
      id: uid(),
      at: Date.now(),
      period: game.period,
      clockMs: game.remainingMs,
      // 记下此刻比分，流水里才不会被后来的比分覆盖
      score: { home: game.teams.home.score, away: game.teams.away.score },
      ...ev,
    });
    if (game.events.length > 400) game.events.length = 400;
  }

  function score(teamId, points) {
    snapshot();
    const team = game.teams[teamId];
    team.score += points;

    const periodIdx = team.periodScores.length - 1;
    if (periodIdx >= 0) team.periodScores[periodIdx] = (team.periodScores[periodIdx] || 0) + points;

    const playerId = ui.selected[teamId];
    const player = playerId ? team.players.find(p => p.id === playerId) : null;
    if (player) player.score += points;

    addEvent({ type: 'score', team: teamId, playerId: playerId || null, points });

    save();
    renderAll();
    bumpScore(teamId);

    // 换球权（进球后球权给对手）
    if (game.config.shotClock > 0) {
      game.possession = teamId === 'home' ? 'away' : 'home';
      game.shotClockMs = game.config.shotClock * 1000;
    }
    updateClockView();
  }

  function bumpScore(teamId) {
    const el = $(`[data-score="${teamId}"]`);
    if (!el) return;
    el.classList.add('bump');
    setTimeout(() => el.classList.remove('bump'), 140);
  }

  function recordFoul(teamId, playerId, foulType) {
    snapshot();
    const team = game.teams[teamId];
    const player = team.players.find(p => p.id === playerId);

    const periodIdx = team.teamFouls.length - 1;
    team.teamFouls[periodIdx] = (team.teamFouls[periodIdx] || 0) + 1;

    let fouledOut = false;
    if (player) {
      player.fouls += 1;
      if (game.config.foulOut > 0 && player.fouls >= game.config.foulOut) {
        player.onCourt = false;
        fouledOut = true;
        toast(`${player.name || '#' + player.number} 犯满离场`, 'err');
      }
    }

    addEvent({ type: 'foul', team: teamId, playerId: player ? player.id : null, foulType });

    // 团队犯规达到罚球阈值
    const fouls = team.teamFouls[periodIdx] || 0;
    if (game.config.teamFoulLimit > 0 && fouls === game.config.teamFoulLimit) {
      toast(`${team.name} 团队犯规已达 ${fouls} 次，此后犯规罚球`, 'err');
    }

    save();
    renderAll();
    return fouledOut;
  }

  function useTimeout(teamId) {
    const team = game.teams[teamId];
    if (team.timeoutsLeft <= 0) return toast('暂停次数已用完', 'err');
    snapshot();
    team.timeoutsLeft -= 1;
    game.running = false;
    addEvent({ type: 'timeout', team: teamId });
    save();
    renderAll();
    updateClockView();
  }

  function toggleCourt(teamId, playerId) {
    const team = game.teams[teamId];
    const player = team.players.find(p => p.id === playerId);
    if (!player) return;
    if (!player.onCourt && game.config.foulOut > 0 && player.fouls >= game.config.foulOut) {
      return toast('该球员已犯满离场', 'err');
    }
    player.onCourt = !player.onCourt;
    save();
    renderAll();
  }

  function setPossession(teamId) {
    snapshot();
    game.possession = teamId;
    if (game.config.shotClock > 0) game.shotClockMs = game.config.shotClock * 1000;
    save();
    renderAll();
    updateClockView();
  }

  function resetShotClock() {
    if (game.config.shotClock <= 0) return;
    game.shotClockMs = game.config.shotClock * 1000;
    saveDebounced();
    updateClockView();
  }

  function nextPeriod() {
    snapshot();
    game.running = false;
    game.period += 1;

    const isOvertime = game.period > game.config.periods;
    game.remainingMs = (isOvertime ? game.config.overtimeMinutes : game.config.periodMinutes) * 60000;
    if (game.config.shotClock > 0) game.shotClockMs = game.config.shotClock * 1000;

    TEAM_IDS.forEach(id => {
      const team = game.teams[id];
      if (team.periodScores.length < game.period) {
        while (team.periodScores.length < game.period) team.periodScores.push(0);
      }
      if (team.teamFouls.length < game.period) {
        while (team.teamFouls.length < game.period) team.teamFouls.push(0);
      }
    });

    addEvent({ type: 'period', period: game.period });
    save();
    renderAll();
    updateClockView();
    toast(runningLabel() + '开始');
  }

  function endGame() {
    if (!confirm('结束本场比赛？将生成赛后总结。')) return;
    snapshot();
    game.running = false;
    game.status = 'ended';
    save();
    ui.summaryOpen = true;
    renderAll();
  }

  function resetGame() {
    if (!confirm('清空当前比赛并回到赛前设置？（阵容会保留）')) return;
    game.status = 'setup';
    game.running = false;
    save();
    ui.summaryOpen = false;
    closeBoard();
    renderAll();
  }

  /* ============================================================
   * 渲染
   * ============================================================ */

  const app = $('#app');

  function renderAll() {
    if (!game || game.status === 'setup') {
      app.innerHTML = setupHTML();
    } else {
      app.innerHTML = deskHTML();
    }
    if (ui.summaryOpen && game.status === 'ended') app.insertAdjacentHTML('beforeend', summaryHTML());
    if (ui.boardOpen) paintBoard();
    paintPicker();
  }

  /* ---------- 赛前设置 ---------- */

  function setupHTML() {
    const cfg = game && game.status === 'setup' ? game.config : PRESETS.fiba;
    const preset = (game && game.preset) || 'fiba';
    const teams = (game && game.teams) || {
      home: makeTeam('home', '主队', '#3b82f6'),
      away: makeTeam('away', '客队', '#ef4444'),
    };

    return `
      <header class="topbar">
        <img class="logo" src="/icons/basketball-192.png" alt="">
        <div class="topbar-title">
          <b>篮球记分牌</b>
          <span>赛前设置 · 阵容与规则</span>
        </div>
      </header>

      <div class="card" style="margin-bottom:14px">
        <div class="row" style="justify-content:space-between;margin-bottom:10px">
          <b style="font-size:13.5px">比赛规则</b>
          <span class="muted">选择预设，或直接改下面的数字</span>
        </div>
        <div class="preset-list">
          ${Object.entries(PRESETS).map(([id, p]) => `
            <button class="preset-chip ${preset === id ? 'active' : ''}" data-act="preset" data-preset="${id}">${p.label}</button>
          `).join('')}
        </div>
        <div class="setup-grid" style="margin-top:14px;margin-bottom:0">
          <label class="field"><span>节数</span>
            <input class="txt" type="number" min="1" max="6" data-cfg="periods" value="${cfg.periods}"></label>
          <label class="field"><span>每节时长（分钟）</span>
            <input class="txt" type="number" min="1" max="20" data-cfg="periodMinutes" value="${cfg.periodMinutes}"></label>
          <label class="field"><span>进攻时限（秒，0 = 关闭）</span>
            <input class="txt" type="number" min="0" max="35" data-cfg="shotClock" value="${cfg.shotClock}"></label>
          <label class="field"><span>每人犯规离场次数（0 = 不离场）</span>
            <input class="txt" type="number" min="0" max="10" data-cfg="foulOut" value="${cfg.foulOut}"></label>
          <label class="field"><span>每节团队犯规罚球阈值（0 = 关闭）</span>
            <input class="txt" type="number" min="0" max="10" data-cfg="teamFoulLimit" value="${cfg.teamFoulLimit}"></label>
          <label class="field"><span>每队暂停次数</span>
            <input class="txt" type="number" min="0" max="10" data-cfg="timeouts" value="${cfg.timeouts}"></label>
        </div>
      </div>

      <div class="setup-grid">
        ${teamSetupHTML('home', teams.home)}
        ${teamSetupHTML('away', teams.away)}
      </div>

      <div class="row" style="justify-content:center;margin-top:16px">
        <button class="btn primary" data-act="start-game" style="min-width:180px">开始比赛</button>
        ${game && game.events && game.events.length ? '<button class="btn ghost" data-act="resume">回到记录台</button>' : ''}
      </div>

      <p class="muted" style="text-align:center;margin-top:18px">
        同一站点的其他工具：<a href="/devkit/" style="color:var(--accent)">DevKit 开发者工具箱</a>
      </p>
    `;
  }

  function teamSetupHTML(teamId, team) {
    const rows = team.players.map(p => `
      <div class="roster-row">
        <input class="txt" data-roster-num="${teamId}" data-player="${p.id}" value="${escapeHTML(p.number)}" maxlength="3" placeholder="#">
        <input class="txt" data-f="name" data-roster-name="${teamId}" data-player="${p.id}" value="${escapeHTML(p.name)}" placeholder="姓名">
        <button class="roster-del" data-act="del-player" data-team="${teamId}" data-player="${p.id}" aria-label="删除">✕</button>
      </div>`).join('');

    return `
      <div class="card">
        <div class="row">
          <span class="team-color-dot" style="background:${team.color}"></span>
          <input class="txt" data-team-name="${teamId}" value="${escapeHTML(team.name)}" style="flex:1;min-width:100px">
          <input type="color" data-team-color="${teamId}" value="${team.color}"
                 style="width:40px;height:36px;padding:0;border:1px solid var(--border);border-radius:9px;background:none">
        </div>
        <div class="roster" data-roster="${teamId}">${rows}</div>
        <button class="btn ghost sm block" data-act="add-player" data-team="${teamId}" style="margin-top:8px">+ 添加球员</button>
        <div class="row" style="margin-top:8px;justify-content:space-between">
          <button class="btn ghost sm" data-act="quick-roster" data-team="${teamId}">一键 12 人</button>
          <span class="muted">${team.players.length} 人</span>
        </div>
      </div>`;
  }

  /* ---------- 记录台 ---------- */

  function teamPanelHTML(teamId) {
    const team = game.teams[teamId];
    const fouls = team.teamFouls[team.teamFouls.length - 1] || 0;
    const limitReached = game.config.teamFoulLimit > 0 && fouls >= game.config.teamFoulLimit;

    const players = team.players.map(p => {
      const selected = ui.selected[teamId] === p.id;
      const fouledOut = game.config.foulOut > 0 && p.fouls >= game.config.foulOut;
      return `
        <div class="player-row ${p.onCourt ? 'on-court' : ''} ${selected ? 'selected' : ''} ${fouledOut ? 'fouled-out' : ''}"
             data-act="select-player" data-team="${teamId}" data-player="${p.id}">
          <span class="player-num">${escapeHTML(p.number) || '·'}</span>
          <span class="player-name">${escapeHTML(p.name) || '(未命名)'}</span>
          <span class="player-stats">
            <span><b>${p.score}</b>分</span>
            <span><b>${p.fouls}</b>犯</span>
            <span data-time="${teamId}:${p.id}">${formatMinutes(p.seconds)}</span>
          </span>
          <button class="court-toggle" data-act="toggle-court" data-team="${teamId}" data-player="${p.id}"
                  title="${p.onCourt ? '下场' : '上场'}">${p.onCourt ? '上' : '下'}</button>
        </div>`;
    }).join('');

    return `
      <section class="team-panel ${limitReached ? 'foul-warning' : ''}"
               style="--team-color:${team.color}" data-team="${teamId}">
        <div class="team-head">
          <span class="team-color-dot" style="background:${team.color}"></span>
          <span class="team-name">${escapeHTML(team.name)}</span>
        </div>

        <div class="team-score" data-score="${teamId}">${team.score}</div>

        <div class="score-btns">
          ${[1, 2, 3].map(n => `
            <button class="score-btn" data-act="score" data-team="${teamId}" data-points="${n}">+${n}</button>
          `).join('')}
        </div>

        <div class="mini-row">
          <button class="mini-btn" data-act="foul" data-team="${teamId}">犯规</button>
          <button class="mini-btn" data-act="timeout" data-team="${teamId}"
                  ${team.timeoutsLeft <= 0 ? 'disabled' : ''}>暂停 ${team.timeoutsLeft}</button>
          <button class="mini-btn" data-act="clear-select" data-team="${teamId}"
                  ${ui.selected[teamId] ? '' : 'disabled'}>取消选人</button>
        </div>

        <div class="team-meta">
          <span>本节团队犯规 <b>${fouls}</b>${game.config.teamFoulLimit ? ` / ${game.config.teamFoulLimit}` : ''}</span>
          <span>暂停 <b>${team.timeoutsLeft}</b></span>
        </div>

        <div class="players" data-players="${teamId}">
          ${players || '<p class="log-empty">还没有球员，回到「设置」添加阵容</p>'}
        </div>
      </section>`;
  }

  function deskHTML() {
    const posTeam = game.teams[game.possession];
    const lastPeriodFouls = id => game.teams[id].teamFouls[game.teams[id].teamFouls.length - 1] || 0;

    return `
      <header class="topbar">
        <img class="logo" src="/icons/basketball-192.png" alt="">
        <div class="topbar-title">
          <b>${escapeHTML(game.teams.home.name)} vs ${escapeHTML(game.teams.away.name)}</b>
          <span>${runningLabel()} · ${game.config.periodMinutes}′ × ${game.config.periods}</span>
        </div>
        <button class="btn ghost sm" data-act="open-board">大屏</button>
        <button class="btn ghost sm" data-act="setup">设置</button>
      </header>

      <div class="clock-bar">
        <div class="clock-period">${runningLabel()}</div>
        <div class="clock-main">
          <div class="clock-time" id="clock-time">${formatClock(game.remainingMs)}</div>
          ${game.config.shotClock > 0 ? `<div class="shot-clock" id="shot-clock">${formatShot(game.shotClockMs)}</div>` : ''}
        </div>
        <div class="possession">
          <button class="possession-chip" data-act="possession" style="--team-color:${posTeam.color}">
            <i></i>${escapeHTML(posTeam.name)}球权
          </button>
        </div>
        <div class="clock-actions">
          <button class="btn primary" data-act="clock-toggle">${game.running ? '暂停' : '开始'}</button>
          ${game.config.shotClock > 0 ? `<button class="btn" data-act="shot-reset">${game.config.shotClock}s</button>` : ''}
          <button class="btn ghost" data-act="next-period">下一节</button>
        </div>
      </div>

      <div class="scoreboard">
        ${teamPanelHTML('home')}
        ${teamPanelHTML('away')}
      </div>

      <div class="card log-card">
        <div class="log-head">
          <h3>事件流水</h3>
          <span class="muted">共 ${game.events.length} 条</span>
          <button class="btn ghost sm" data-act="undo">撤销</button>
          <button class="btn danger sm" data-act="end-game">结束比赛</button>
        </div>
        <div class="log-list">
          ${game.events.length ? game.events.slice(0, 40).map(ev => logRowHTML(ev)).join('')
            : '<p class="log-empty">还没有记录。点上面的 +1 / +2 / +3 开始记分。</p>'}
        </div>
      </div>
    `;
  }

  function logRowHTML(ev) {
    const team = game.teams[ev.team];
    const player = team && ev.playerId ? team.players.find(p => p.id === ev.playerId) : null;
    const who = player ? (player.name || `#${player.number}`) : '';
    const color = team ? team.color : 'var(--text-dim)';
    const sc = ev.score || { home: game.teams.home.score, away: game.teams.away.score };
    const scoreLine = `<span class="sc">${sc.home} : ${sc.away}</span>`;

    let text = '';
    if (ev.type === 'score') {
      text = `${escapeHTML(team.name)} ${who ? escapeHTML(who) + ' ' : ''}得 ${ev.points} 分`;
    } else if (ev.type === 'foul') {
      const ft = FOUL_TYPES.find(f => f.id === ev.foulType);
      text = `${escapeHTML(team.name)} ${who ? escapeHTML(who) + ' ' : ''}${ft ? ft.label : '犯规'}`;
    } else if (ev.type === 'timeout') {
      text = `${escapeHTML(team.name)} 暂停`;
    } else if (ev.type === 'period') {
      text = `进入第 ${ev.period} 节`;
    } else {
      text = ev.type;
    }

    return `
      <div class="log-row">
        <span class="t">${formatClock(ev.clockMs)}</span>
        <span class="dot" style="--team-color:${color}"></span>
        <span class="txt">${text}</span>
        ${ev.type === 'score' ? scoreLine : ''}
      </div>`;
  }

  /* ---------- 时钟局部更新（不整页重绘） ---------- */

  function updateClockView() {
    const t = $('#clock-time');
    if (t) {
      t.textContent = formatClock(game.remainingMs);
      t.classList.toggle('warn', game.remainingMs <= 60000 && game.remainingMs > 10000);
      t.classList.toggle('critical', game.remainingMs <= 10000);
    }
    const s = $('#shot-clock');
    if (s) {
      s.textContent = formatShot(game.shotClockMs);
      s.classList.toggle('expired', game.shotClockMs <= 0);
    }
    if (boardEl) paintBoardClock();
  }

  function updatePlayerTimes() {
    TEAM_IDS.forEach(id => {
      game.teams[id].players.forEach(p => {
        const el = $(`[data-time="${id}:${p.id}"]`);
        if (el) el.textContent = formatMinutes(p.seconds);
      });
    });
  }

  function paintDeskControls() {
    const btn = $('[data-act="clock-toggle"]');
    if (btn) btn.textContent = game.running ? '暂停' : '开始';
  }

  /* ---------- 赛后总结 ---------- */

  function summaryHTML() {
    const { home, away } = game.teams;
    const periods = Math.max(
      home.periodScores.length, away.periodScores.length,
      game.config.periods, game.period,
    );
    const winner = home.score === away.score ? null : (home.score > away.score ? home : away);

    const periodRows = [];
    for (let i = 0; i < periods; i++) {
      periodRows.push(`
        <tr>
          <td>${i + 1 <= game.config.periods ? `第 ${i + 1} 节` : `加时 ${i + 1 - game.config.periods}`}</td>
          <td class="num">${home.periodScores[i] ?? 0}</td>
          <td class="num">${away.periodScores[i] ?? 0}</td>
        </tr>`);
    }

    const playerTable = team => `
      <table class="stat-table">
        <thead><tr><th>${escapeHTML(team.name)}</th><th>得分</th><th>犯规</th><th>时间</th></tr></thead>
        <tbody>
          ${team.players.length ? team.players
            .slice()
            .sort((a, b) => b.score - a.score || a.fouls - b.fouls)
            .map(p => `<tr>
              <td>${escapeHTML(p.number) ? escapeHTML(p.number) + ' · ' : ''}${escapeHTML(p.name) || '(未命名)'}</td>
              <td class="num">${p.score}</td>
              <td class="num">${p.fouls}</td>
              <td class="num">${formatMinutes(p.seconds)}</td>
            </tr>`).join('')
            : '<tr><td colspan="4" class="muted">没有球员数据</td></tr>'}
        </tbody>
      </table>`;

    return `
      <div class="summary">
        <div class="summary-inner">
          <div class="row" style="justify-content:space-between">
            <h2>赛后总结</h2>
            <button class="btn ghost sm" data-act="close-summary">关闭</button>
          </div>

          <div class="final">
            <span class="wname">${escapeHTML(home.name)}</span>
            <span>${home.score}</span>
            <span style="color:var(--text-dim)">:</span>
            <span>${away.score}</span>
            <span class="wname">${escapeHTML(away.name)}</span>
          </div>

          <p style="text-align:center;margin:0 0 16px;font-size:13px;color:var(--text-dim)">
            ${winner ? `${escapeHTML(winner.name)} 获胜 · 领先 ${Math.abs(home.score - away.score)} 分` : '平局'}
          </p>

          <div class="card" style="margin-bottom:12px">
            <b style="font-size:13.5px">各节比分</b>
            <table class="stat-table">
              <thead><tr><th>节次</th><th>${escapeHTML(home.name)}</th><th>${escapeHTML(away.name)}</th></tr></thead>
              <tbody>${periodRows.join('')}
                <tr>
                  <td><b>总分</b></td>
                  <td class="num"><b>${home.score}</b></td>
                  <td class="num"><b>${away.score}</b></td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="card" style="margin-bottom:12px">${playerTable(home)}</div>
          <div class="card" style="margin-bottom:12px">${playerTable(away)}</div>

          <div class="row" style="justify-content:center;margin-top:16px">
            <button class="btn" data-act="close-summary">返回记录台</button>
            <button class="btn primary" data-act="new-game">开始新比赛</button>
          </div>
        </div>
      </div>`;
  }

  /* ============================================================
   * 大屏模式
   * ============================================================ */

  function openBoard() {
    if (ui.boardOpen) return;
    ui.boardOpen = true;
    boardEl = document.createElement('div');
    boardEl.className = 'board';
    boardEl.addEventListener('click', () => closeBoard());
    document.body.appendChild(boardEl);
    paintBoard();
    requestWakeLock();
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  }

  function closeBoard() {
    if (!ui.boardOpen) return;
    ui.boardOpen = false;
    releaseWakeLock();
    if (boardEl) { boardEl.remove(); boardEl = null; }
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  function paintBoard() {
    if (!boardEl) return;
    const { home, away } = game.teams;
    const possTeam = game.teams[game.possession];

    boardEl.innerHTML = `
      <div class="board-top">
        <span class="board-period">${runningLabel()}</span>
        <span class="board-clock" id="board-clock">${formatClock(game.remainingMs)}</span>
        ${game.config.shotClock > 0
          ? `<span class="board-shot" id="board-shot">${formatShot(game.shotClockMs)}</span>` : ''}
      </div>

      <div class="board-main">
        ${['home', 'away'].map(id => {
          const t = game.teams[id];
          const fouls = t.teamFouls[t.teamFouls.length - 1] || 0;
          const bonus = game.config.teamFoulLimit > 0 && fouls >= game.config.teamFoulLimit;
          return `
            <div class="board-team" style="--team-color:${t.color}">
              <span class="bn">${escapeHTML(t.name)}</span>
              <span class="bs">${t.score}</span>
              <span class="bf">犯规 ${fouls}${bonus ? ' <em>罚球</em>' : ''} · 暂停 ${t.timeoutsLeft}</span>
            </div>`;
        }).join('')}
      </div>

      <div class="board-foot">
        <span>${escapeHTML(possTeam.name)}球权</span>
        <span>·</span>
        <span>点击任意处返回记录台</span>
      </div>`;
  }

  function paintBoardClock() {
    const c = $('#board-clock');
    if (c) {
      c.textContent = formatClock(game.remainingMs);
      c.classList.toggle('critical', game.remainingMs <= 10000);
    }
    const s = $('#board-shot');
    if (s) {
      s.textContent = formatShot(game.shotClockMs);
      s.classList.toggle('expired', game.shotClockMs <= 0);
    }
  }

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator) {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch { /* 不支持或被拒绝就算了 */ }
  }

  function releaseWakeLock() {
    try { wakeLock && wakeLock.release(); } catch {}
    wakeLock = null;
  }

  /* ============================================================
   * 选择球员 / 犯规类型弹层
   * ============================================================ */

  function openPicker(picker) {
    ui.picker = picker;
    paintPicker();
  }

  function closePicker() {
    ui.picker = null;
    paintPicker();
  }

  function paintPicker() {
    const existing = $('.picker');
    if (existing) existing.remove();
    if (!ui.picker) return;

    const { kind, teamId } = ui.picker;
    const team = game.teams[teamId];

    let title = '';
    let body = '';

    if (kind === 'foul-type') {
      title = '犯规类型';
      body = `<div class="picker-list">
        ${FOUL_TYPES.map(f => `
          <button class="picker-item" data-act="pick-foul" data-foul="${f.id}">${f.label}</button>
        `).join('')}
        <button class="picker-item" data-act="picker-close" style="color:var(--text-dim)">取消</button>
      </div>`;
    } else {
      title = `选择${team.name}的球员`;
      body = `<div class="picker-list">
        ${team.players.length ? team.players.map(p => `
          <button class="picker-item" data-act="pick-player" data-team="${teamId}" data-player="${p.id}">
            <span class="num">${escapeHTML(p.number) || '·'}</span>
            <span>${escapeHTML(p.name) || '(未命名)'}</span>
            <span class="num" style="margin-left:auto">${p.fouls} 犯</span>
          </button>
        `).join('') : '<p class="muted">这支队伍还没有球员</p>'}
        <button class="picker-item" data-act="picker-close" style="color:var(--text-dim)">取消</button>
      </div>`;
    }

    app.insertAdjacentHTML('beforeend', `
      <div class="picker" data-act="picker-backdrop">
        <div class="picker-box">
          <h3>${escapeHTML(title)}</h3>
          ${body}
        </div>
      </div>`);
  }

  /* ============================================================
   * 事件绑定
   * ============================================================ */

  app.addEventListener('click', e => {
    const pickerBackdrop = e.target.closest('[data-act="picker-backdrop"]');

    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    const teamId = el.dataset.team;

    // 点弹层遮罩空白处关闭
    if (act === 'picker-backdrop' && e.target === el) { closePicker(); return; }

    switch (act) {
      /* --- 设置页 --- */
      case 'preset': {
        const presetId = el.dataset.preset;
        if (!game) game = { status: 'setup', preset: 'fiba', config: { ...PRESETS.fiba }, teams: {
          home: makeTeam('home', '主队', '#3b82f6'), away: makeTeam('away', '客队', '#ef4444'),
        }, events: [] };
        game.preset = presetId;
        const preset = PRESETS[presetId];
        game.config = {
          preset: presetId,
          periods: preset.periods,
          periodMinutes: preset.periodMinutes,
          overtimeMinutes: preset.overtimeMinutes,
          shotClock: preset.shotClock,
          foulOut: preset.foulOut,
          teamFoulLimit: preset.teamFoulLimit,
          timeouts: preset.timeouts,
        };
        save();
        renderAll();
        break;
      }

      case 'add-player': {
        ensureSetup();
        game.teams[teamId].players.push(makePlayer());
        save();
        renderAll();
        break;
      }

      case 'quick-roster': {
        ensureSetup();
        const team = game.teams[teamId];
        for (let n = 4; team.players.length < 12; n++) team.players.push(makePlayer(String(n)));
        save();
        renderAll();
        break;
      }

      case 'del-player': {
        ensureSetup();
        const team = game.teams[teamId];
        team.players = team.players.filter(p => p.id !== el.dataset.player);
        save();
        renderAll();
        break;
      }

      case 'start-game': {
        ensureSetup();
        const cfg = { ...game.config };
        const homeName = game.teams.home.name;
        const awayName = game.teams.away.name;
        const homePlayers = game.teams.home.players;
        const awayPlayers = game.teams.away.players;
        const homeColor = game.teams.home.color;
        const awayColor = game.teams.away.color;

        game = newGame(cfg, homeName, awayName);
        game.teams.home.players = homePlayers;
        game.teams.away.players = awayPlayers;
        game.teams.home.color = homeColor;
        game.teams.away.color = awayColor;
        game.teams.home.players.forEach(p => { p.onCourt = true; });
        game.teams.away.players.forEach(p => { p.onCourt = true; });

        history = [];
        ui.selected = { home: null, away: null };
        save();
        renderAll();
        startLoop();
        toast('比赛开始，记得开表', 'ok');
        break;
      }

      case 'resume': {
        game.status = 'live';
        save();
        renderAll();
        break;
      }

      case 'setup': {
        game.status = 'setup';
        game.running = false;
        save();
        renderAll();
        break;
      }

      /* --- 记分 --- */
      case 'score':
        score(teamId, Number(el.dataset.points));
        break;

      case 'select-player': {
        const playerId = el.dataset.player;
        ui.selected[teamId] = ui.selected[teamId] === playerId ? null : playerId;
        renderAll();
        break;
      }

      case 'clear-select':
        ui.selected[teamId] = null;
        renderAll();
        break;

      case 'toggle-court':
        e.stopPropagation();
        toggleCourt(teamId, el.dataset.player);
        break;

      /* --- 犯规 --- */
      case 'foul': {
        const selected = ui.selected[teamId];
        if (!selected) {
          openPicker({ kind: 'player', teamId, then: 'foul' });
          break;
        }
        openPicker({ kind: 'foul-type', teamId, playerId: selected });
        break;
      }

      case 'pick-foul': {
        const picker = ui.picker;
        if (!picker) break;
        const out = recordFoul(picker.teamId, picker.playerId, el.dataset.foul);
        // 犯规后保留选中，方便连记同一人的犯规；犯满离场才清掉
        if (out) ui.selected[picker.teamId] = null;
        closePicker();
        break;
      }

      case 'pick-player': {
        const picker = ui.picker;
        const pTeam = el.dataset.team;
        const pPlayer = el.dataset.player;
        if (picker && picker.then === 'foul') {
          openPicker({ kind: 'foul-type', teamId: pTeam, playerId: pPlayer });
        } else {
          ui.selected[pTeam] = pPlayer;
          closePicker();
          renderAll();
        }
        break;
      }

      case 'picker-close':
        closePicker();
        break;

      /* --- 其他 --- */
      case 'timeout': useTimeout(teamId); break;
      case 'clock-toggle': toggleClock(); break;
      case 'shot-reset': resetShotClock(); break;
      case 'next-period': nextPeriod(); break;
      case 'possession': setPossession(game.possession === 'home' ? 'away' : 'home'); break;
      case 'undo': undo(); break;
      case 'end-game': endGame(); break;

      case 'open-board': openBoard(); break;

      case 'close-summary':
        ui.summaryOpen = false;
        renderAll();
        break;

      case 'new-game':
        ui.summaryOpen = false;
        resetGame();
        break;
    }
  });

  /* 输入类：不重绘，直接改状态 */
  app.addEventListener('input', e => {
    const t = e.target;

    if (t.dataset.cfg) {
      ensureSetup();
      const key = t.dataset.cfg;
      const value = Number(t.value);
      if (Number.isNaN(value)) return;
      game.config[key] = Math.max(0, value);
      game.preset = 'custom';
      save();
      // 只更新预设高亮，避免输入框失焦
      $$('.preset-chip').forEach(chip => chip.classList.toggle('active', chip.dataset.preset === 'custom'));
      return;
    }

    if (t.dataset.teamName) {
      ensureSetup();
      game.teams[t.dataset.teamName].name = t.value;
      save();
      return;
    }

    if (t.dataset.teamColor) {
      ensureSetup();
      const teamId = t.dataset.teamColor;
      game.teams[teamId].color = t.value;
      const dot = t.previousElementSibling;
      if (dot && dot.classList.contains('team-color-dot')) dot.style.background = t.value;
      save();
      return;
    }

    if (t.dataset.rosterNum) {
      ensureSetup();
      const team = game.teams[t.dataset.rosterNum];
      const p = team.players.find(x => x.id === t.dataset.player);
      if (p) { p.number = t.value; save(); }
      return;
    }

    if (t.dataset.rosterName) {
      ensureSetup();
      const team = game.teams[t.dataset.rosterName];
      const p = team.players.find(x => x.id === t.dataset.player);
      if (p) { p.name = t.value; save(); }
      return;
    }
  });

  function ensureSetup() {
    if (!game) {
      game = {
        v: 1,
        status: 'setup',
        preset: 'fiba',
        config: { preset: 'fiba', ...PRESETS.fiba },
        teams: {
          home: makeTeam('home', '主队', '#3b82f6'),
          away: makeTeam('away', '客队', '#ef4444'),
        },
        events: [],
        period: 1,
        remainingMs: 0,
        shotClockMs: 0,
        possession: 'home',
      };
      TEAM_IDS.forEach(id => {
        game.teams[id].timeoutsLeft = game.config.timeouts;
        game.teams[id].periodScores = [0];
        game.teams[id].teamFouls = [0];
      });
    }
  }

  /* 全屏被 Esc 退出时，大屏也一起关掉 */
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && ui.boardOpen) closeBoard();
  });

  /* ============================================================
   * 启动
   * ============================================================ */

  function boot() {
    const saved = loadGame();
    if (saved) {
      game = saved;
      game.running = false;
      if (game.status === 'live') game.status = 'live';
    } else {
      game = null;
      ensureSetup();
      game.status = 'setup';
    }
    renderAll();
    startLoop();
  }

  boot();

  /* Service Worker */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });

        const promptUpdate = worker => {
          toast('有新版本，点此更新', 'ok');
          const wrap = $('#toast-wrap');
          const btn = document.createElement('button');
          btn.className = 'btn sm primary';
          btn.textContent = '更新';
          btn.style.marginLeft = '8px';
          btn.addEventListener('click', () => worker.postMessage({ type: 'SKIP_WAITING' }));
          wrap.lastElementChild?.appendChild(btn);
        };

        registration_update_watch(reg, promptUpdate);

        let reloading = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (reloading) return;
          reloading = true;
          location.reload();
        });
      } catch (err) {
        console.warn('SW 注册失败', err);
      }
    });
  }

  function registration_update_watch(reg, promptUpdate) {
    reg.addEventListener('updatefound', () => {
      const worker = reg.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(worker);
      });
    });
    if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);
  }
})();
