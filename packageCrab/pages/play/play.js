'use strict';

const rankApi = require('../../../utils/crab-rank.js');
const gp = require('../../../utils/global-profile.js');

const GL_ATTRS = {
  alpha: true, depth: true, stencil: false, antialias: true,
  premultipliedAlpha: false, preserveDrawingBuffer: false,
};

const COAST_STOPS = [
  { id: '11-1', label: '破浪', sub: '11-1', col: '#38e0d8' },
  { id: '11-2', label: '镜沙', sub: '11-2', col: '#8fe8f2' },
  { id: '11-3', label: '椰影', sub: '11-3', col: '#f5c15c' },
  { id: '11-4', label: '夕港', sub: '11-4', col: '#ff7a4e' },
  { id: '11-5', label: '蓝泪', sub: '11-5', col: '#4f9cff' },
];

function briefErr(e) {
  return String((e && (e.message || e.errMsg)) || e || '').slice(0, 80);
}

function fmtNum(n) {
  const s = String(Math.max(0, Math.floor(Number(n) || 0)));
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function numFromText(v) {
  const n = parseInt(String(v == null ? '' : v).replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(n) ? n : 0;
}

function absAvatar(u) {
  const s = String(u || '');
  if (!s) return '';
  if (s.indexOf('https://') === 0) return s;
  if (s.indexOf('/couple-api/') === 0) return 'https://hhxpoint.me' + s;
  return '';
}

function curOverSafe(page) {
  const o = page && page.data && page.data.over;
  return o ? Object.assign({}, o) : null;
}

function shortTime(at) {
  const d = new Date(Number(at) || Date.now());
  const p2 = x => (x < 10 ? '0' + x : '' + x);
  return `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

Page(require('../../../utils/page-share').withShare({
  data: {
    screen: 'load',
    loadPct: 0,
    loadDetail: '正在定位画布…',
    loadFail: '',
    coastStops: COAST_STOPS,
    saveView: {
      pearlsText: '0', starCount: 0, muted: false, nextId: '11-1', nextName: '破浪上岸',
      bestText: '0', hasBest: false, bestDistText: '0 m', gift: null, shopDot: false, questDot: false, mapDot: false,
    },
    hud: {
      scoreText: '0', mode: 'stage', distText: '0 m', bestDistText: '0', zoneName: '破浪浅滩', nextZoneName: '潮间镜沙', zonePct: 0, progPct: 0, close: false, bossHp: 0, bossMax: 0, bossPct: 0,
      pearlsText: '0', multShow: false, multText: '×1', multColor: '#bff5ea', moreText: '', chainPct: 0,
      gaugePct: 0, feverOn: false, gaugeNear: false, pows: [], lettersShow: false,
      letters: [{ c: '蟹', on: false }, { c: '蟹', on: false }, { c: '有', on: false }, { c: '你', on: false }],
      chests: 0, shellName: '茶壶', shellTag: '二段跳', shellIcon: '🫖', isBare: false, isBell: false,
      hpPips: [false, false, false], isCan: false, fuelPct: 0, dangerOpacity: '0', dangerHot: false,
    },
    intro: null,
    bang: null,
    toastOn: false,
    toast: { title: '', sub: '' },
    pops: [],
    hintText: '',
    purseAdd: '',
    gainText: '',
    flashOn: false,
    flashColor: '#ffffff',
    win: null,
    over: null,
    shopView: { tab: 'shells', items: [], tabs: [] },
    mapView: { chapters: [], nodes: [], detail: null, daily: null },
    questView: { tab: 'missions', tabs: [], missions: [], ups: [], ach: [] },
    rankShow: false,
    rankTab: 'global',
    rankLoading: false,
    rankErr: '',
    rankList: [],
    rankMe: null,
    rankMeText: '',
    rankTotal: 0,
    rankHint: '',
    localRuns: [],
    pfOpen: false,
    pfAvatar: '',
    pfNick: '',
  },

  onLoad(options) {
    this._pageGen = 0;
    this._driver = 'canvas';
    this._tasks = {};
    this._seq = 0;
    this._rafCount = 0;
    this._wdTimer = 0;
    this._wdLastCount = -1;
    this._wdLastAt = Date.now();
    this._bridge = null;
    this._game = null;
    this._ui = null;
    this._canvas = null;
    this._unloaded = false;
    this._hidden = false;
    this._touchId = null;
    this._qLog = [];
    this._stageParam = options && /^11-[1-5]$/.test(options.stage || '') ? options.stage : '';
    this._runSeq = 0;
    this._overSeqDone = -1;
    this._rankSubmitSeq = 0;
    this._rankFetchSeq = 0;
    this._topList = [];
    this._topMe = null;
    this._rankWarmAt = 0;
    this._localRaw = [];
    this._profileLoopPaused = false;
    this._pausedRafFn = null;
    this._pfTitleChecked = false;
    this._pfTimers = [];
    const p0 = gp.getLocalProfile() || {};
    this.setData({ pfAvatar: p0.avatarUrl || '', pfNick: p0.nickName || '' });
    this._gpOff = gp.subscribe((p) => {
      if (this._unloaded) return;
      const cur = p || gp.getLocalProfile() || {};
      if ((cur.avatarUrl || '') !== this.data.pfAvatar || (cur.nickName || '') !== this.data.pfNick) {
        this.setData({ pfAvatar: cur.avatarUrl || '', pfNick: cur.nickName || '' });
      }
    });
  },

  onReady() {
    try {
      if (wx.showShareMenu) wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
    } catch (e) {}
    this.boot();
  },

  onShow() {
    this._hidden = false;
    const p = gp.getLocalProfile() || {};
    if ((p.avatarUrl || '') !== this.data.pfAvatar || (p.nickName || '') !== this.data.pfNick) {
      this.setData({ pfAvatar: p.avatarUrl || '', pfNick: p.nickName || '' });
    }
    if (this.data.pfOpen) {
      this.setData({ pfOpen: false });
      this._setProfileLoopPaused(false);
    }
    if (this._bridge) {
      try { this._bridge.setHidden(false); } catch (e) {}
      try { if (this._game) this._game.last = performance.now(); } catch (e) {}
    }
  },

  onHide() {
    this._hidden = true;
    this._touchId = null;
    if (this.data.pfOpen) {
      this.setData({ pfOpen: false });
      this._setProfileLoopPaused(false);
    }
    if (this._bridge) {
      try { this._bridge.setHidden(true); } catch (e) {}
    }
  },

  onUnload() {
    this._unloaded = true;
    this._pageGen++;
    if (typeof this._gpOff === 'function') { try { this._gpOff(); } catch (e) {} this._gpOff = null; }
    (this._pfTimers || []).forEach(t => clearTimeout(t));
    this._pfTimers = [];
    this._profileLoopPaused = false;
    this._pausedRafFn = null;
    this._rankSubmitSeq = (this._rankSubmitSeq || 0) + 1;
    this._rankFetchSeq = (this._rankFetchSeq || 0) + 1;
    this._teardownRuntime();
  },

  onShareAppMessage() {
    const st = this._game && this._game.stage;
    const q = st && st.xx ? '?stage=' + st.id : '';
    return {
      title: '蟹蟹你 — 看你能跑多远！',
      path: '/packageCrab/pages/play/play' + q,
    };
  },

  noop() {},

  onRenderError(e) {
    console.error('[crab] rendererror ' + JSON.stringify((e && e.detail) || {}));
  },

  // ---------------------------------------------------------------- 启动与画布
  boot() {
    if (this._unloaded) return;
    this._teardownRuntime();
    this._pageGen++;
    const gen = this._pageGen;
    this.setData({ screen: 'load', loadPct: 2, loadDetail: '正在定位画布…', loadFail: '' });

    this._queryCanvas((item, how) => {
      if (gen !== this._pageGen || this._unloaded) return;
      const canvas = item && item.node;
      if (!canvas) {
        const last = this._qLog.length ? this._qLog[this._qLog.length - 1] : '';
        this.fail('拿不到画布节点（' + how + '）' + (last ? '：' + last : ''));
        return;
      }
      this._startWithCanvas(canvas, item.width, item.height);
    });
  },

  _queryCanvas(cb) {
    if (typeof this._qStop === 'function') {
      try { this._qStop(); } catch (e) {}
      this._qStop = null;
    }
    const ROUND_MS = 320, MAX_ROUNDS = 18, NODE_GAP = 140;
    const log = this._qLog;
    let round = 0, settled = false, timer = 0, gapTimer = 0;

    const stop = () => {
      settled = true;
      if (timer) { clearTimeout(timer); timer = 0; }
      if (gapTimer) { clearTimeout(gapTimer); gapTimer = 0; }
    };
    this._qStop = stop;

    const finish = (item, how) => {
      if (settled) return;
      stop();
      this._qStop = null;
      cb(item, how);
    };

    const next = () => {
      if (settled) return;
      if (timer) { clearTimeout(timer); timer = 0; }
      if (gapTimer) { clearTimeout(gapTimer); gapTimer = 0; }
      if (round >= MAX_ROUNDS) {
        log.push('已试 ' + MAX_ROUNDS + ' 轮仍未拿到 canvas node');
        finish(null, 'timeout');
        return;
      }
      round++;
      const mode = round === 1 ? 'wx' : (round === 2 ? 'self' : (round % 5 === 0 ? 'in' : 'wx'));
      let q = null;
      try {
        if (mode === 'self' && typeof this.createSelectorQuery === 'function') q = this.createSelectorQuery();
        else if (mode === 'in') q = wx.createSelectorQuery().in(this);
        else q = wx.createSelectorQuery();
      } catch (e) {
        log.push('第' + round + '轮建查询抛错 ' + briefErr(e));
        gapTimer = setTimeout(next, 0);
        return;
      }
      if (!q || typeof q.select !== 'function') {
        gapTimer = setTimeout(next, NODE_GAP);
        return;
      }
      if (round > 1) this.setData({ loadDetail: '第 ' + round + ' 次定位画布…', loadPct: Math.min(12, 2 + round) });

      timer = setTimeout(() => {
        timer = 0;
        log.push('第' + round + '轮 ' + mode + ' 超时');
        next();
      }, ROUND_MS);

      try {
        q.select('#xxCanvas').fields({ node: true, size: true }).exec(res => {
          if (settled) return;
          const item = res && res[0];
          if (item && item.node) { finish(item, mode); return; }
          if (timer) { clearTimeout(timer); timer = 0; }
          log.push('第' + round + '轮返回空');
          gapTimer = setTimeout(next, NODE_GAP);
        });
      } catch (e) {
        log.push('第' + round + '轮 exec 抛错 ' + briefErr(e));
        next();
      }
    };
    next();
  },

  _startWithCanvas(canvas, cssW, cssH) {
    try {
      this._canvas = canvas;
      const sys = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()) || {};
      const dpr = Math.min(2, sys.pixelRatio || 1);
      const W = cssW || sys.windowWidth || 375;
      const H = cssH || sys.windowHeight || 667;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);

      const gl = canvas.getContext('webgl', GL_ATTRS) || canvas.getContext('webgl2', GL_ATTRS);
      if (!gl) {
        this.fail('这台设备当前没有开启 WebGL，3D 画面跑不起来。请升级微信后重试。');
        return;
      }

      this.setData({ loadDetail: '正在生成海岸、贴图与模型…', loadPct: 8 });
      const mod = require('../../engine/bundle.js');
      const startFn = (mod && mod.__xxCrabStart) || (typeof GameGlobal !== 'undefined' && GameGlobal.__xxCrabStart);
      if (typeof startFn !== 'function') throw new Error('bundle 缺少 __xxCrabStart 入口');

      const bridge = startFn({
        canvas, gl, w: W, h: H, dpr,
        stage: this._stageParam,
        onUi: patch => this._onUi(patch),
        raf: fn => this._raf(fn),
        cancelRaf: id => this._cancelRaf(id),
      });
      this._bridge = bridge;
      this._game = bridge.game;
      this._ui = bridge.ui;
      this._bridge.canvas = canvas;

      this._wdLastAt = Date.now();
      this._wdLastCount = this._rafCount;
      this._wdTimer = setInterval(() => this._watchdog(), 1500);
    } catch (err) {
      this._bootErrStack = err && err.stack ? String(err.stack) : String(err);
      console.error('[crab] start failed', this._bootErrStack);
      this.fail('游戏启动失败：' + briefErr(err));
    }
  },

  fail(msg) {
    if (this._unloaded) return;
    this.setData({ screen: 'load', loadFail: String(msg || '加载失败'), loadPct: 100 });
  },

  onRetry() {
    this.boot();
  },

  // ---------------------------------------------------------------- RAF 驱动与看门狗
  _raf(fn) {
    if (this._unloaded) return 0;
    if (this._profileLoopPaused) { this._pausedRafFn = fn; return 0; }
    const key = ++this._seq;
    const task = { fn, kind: 'timer', id: 0 };
    this._tasks[key] = task;
    const canvas = this._canvas;
    if (this._driver === 'canvas' && canvas && typeof canvas.requestAnimationFrame === 'function') {
      task.kind = 'canvas';
      try {
        task.id = canvas.requestAnimationFrame(now => this._fire(key, typeof now === 'number' ? now : Date.now()));
        return key;
      } catch (e) {
        task.kind = 'timer';
      }
    }
    task.kind = 'timer';
    task.id = setTimeout(() => this._fire(key, Date.now()), 16);
    return key;
  },

  _fire(key, now) {
    const task = this._tasks[key];
    delete this._tasks[key];
    if (!task || this._unloaded) return;
    if (this._profileLoopPaused) { this._pausedRafFn = task.fn; return; }
    this._rafCount++;
    try { task.fn(now); } catch (err) { console.error('[crab] frame err', err); }
  },

  _cancelRaf(key) {
    const task = this._tasks[key];
    if (!task) return;
    delete this._tasks[key];
    if (task.kind === 'canvas' && this._canvas && typeof this._canvas.cancelAnimationFrame === 'function') {
      try { this._canvas.cancelAnimationFrame(task.id); return; } catch (e) {}
    }
    clearTimeout(task.id);
  },

  _watchdog() {
    if (this._unloaded || this._hidden || this._profileLoopPaused) return;
    if (this._driver !== 'canvas') return;
    const now = Date.now();
    if (this._rafCount === this._wdLastCount && now - this._wdLastAt > 2500) {
      const st = this._game && this._game.state;
      if (st === 'run' || st === 'load') {
        this._driver = 'timer';
        const pending = this._tasks;
        this._tasks = {};
        for (const k of Object.keys(pending)) {
          const t = pending[k];
          if (t.kind === 'canvas') t.kind = 'timer';
          this._tasks[k] = t;
          t.id = setTimeout(() => this._fire(Number(k), Date.now()), 16);
        }
        console.warn('[crab] canvas RAF 无回调，切换为定时器驱动');
      }
    } else {
      this._wdLastCount = this._rafCount;
      this._wdLastAt = now;
    }
  },

  _teardownRuntime() {
    if (typeof this._qStop === 'function') {
      try { this._qStop(); } catch (e) {}
      this._qStop = null;
    }
    if (this._wdTimer) { clearInterval(this._wdTimer); this._wdTimer = 0; }
    const tasks = this._tasks || {};
    this._tasks = {};
    for (const k of Object.keys(tasks)) {
      const t = tasks[k];
      if (t.kind === 'canvas' && this._canvas && typeof this._canvas.cancelAnimationFrame === 'function') {
        try { this._canvas.cancelAnimationFrame(t.id); continue; } catch (e) {}
      }
      clearTimeout(t.id);
    }
    if (this._bridge) {
      try { this._bridge.dispose(); } catch (e) {}
    }
    this._bridge = null;
    this._game = null;
    this._ui = null;
  },

  // ---------------------------------------------------------------- UI 回调桥
  _onUi(patch) {
    if (this._unloaded || !patch || typeof patch !== 'object') return;
    if (patch.screen === 'run' && this.data.screen !== 'run') {
      this._runSeq = (this._runSeq || 0) + 1;
      this._overSeqDone = -1;
      this._localRaw = rankApi.getLocalRuns();
    }
    if (patch.hud && patch.hud.mode === 'endless') {
      const hint = this._rankHintFor(patch.hud);
      if (hint !== this.data.rankHint) patch = Object.assign({}, patch, { rankHint: hint });
      const now = Date.now();
      if (!this._rankWarmAt || now - this._rankWarmAt > 45000) {
        this._rankWarmAt = now;
        this._warmRankCache();
      }
    } else if (patch.screen && patch.screen !== 'run' && this.data.rankHint) {
      patch = Object.assign({}, patch, { rankHint: '' });
    }
    try { this.setData(patch); } catch (e) {}
    if (patch.screen === 'title' && !this._pfTitleChecked) {
      this._pfTitleChecked = true;
      const gen = this._pageGen;
      setTimeout(() => {
        if (this._unloaded || gen !== this._pageGen) return;
        this._maybePromptCrabProfile();
      }, 700);
    }
    if (patch.screen === 'over' && patch.over && patch.over.isEndless) {
      if (this._overSeqDone !== (this._runSeq || 0)) {
        this._overSeqDone = this._runSeq || 0;
        this._handleEndlessOver(patch.over);
      }
    }
  },

  // ---------------------------------------------------------------- 里程榜
  _decorateRow(r, meId) {
    const rank = Math.max(0, Math.floor(Number(r.rank) || 0));
    const nickname = String(r.nickname || '').trim() || '小螃蟹';
    return {
      id: r.id,
      rank,
      topClass: rank === 1 ? 'top1' : rank === 2 ? 'top2' : rank === 3 ? 'top3' : '',
      nickname,
      initial: nickname.slice(0, 1),
      avatarUrl: absAvatar(r.avatar),
      dist: Math.max(0, Math.floor(Number(r.dist) || 0)),
      distText: fmtNum(r.dist),
      scoreText: fmtNum(r.score || 0),
      mine: !!(meId && r.id === meId),
    };
  },

  _localRows(raw) {
    return (raw || []).map((r, i) => ({
      key: String(r.at || '') + '_' + i,
      rank: i + 1,
      topClass: i === 0 ? 'top1' : i === 1 ? 'top2' : i === 2 ? 'top3' : '',
      label: (i === 0 ? '本机最远 · ' : '本机第 ' + (i + 1) + ' · ') + shortTime(r.at),
      scoreText: fmtNum(r.score || 0),
      distText: fmtNum(r.dist || 0),
    }));
  },

  _rankHintFor(hud) {
    const me = this._topMe;
    if (!me || !me.rank) return '';
    const dist = numFromText(hud && hud.distText);
    if (me.rank <= 1) return '当前全服第 1 名 · 继续刷新纪录';
    const ahead = (this._topList || []).find(x => x && x.rank === me.rank - 1);
    if (!ahead) return '';
    const gap = Math.max(1, Number(ahead.dist) - dist + 1);
    return `再跑 ${fmtNum(gap)} 米可超越第 ${ahead.rank} 名`;
  },

  _warmRankCache() {
    if (this._unloaded) return;
    const gen = this._pageGen;
    rankApi.fetchRank(100).then(res => {
      if (!res || this._unloaded || gen !== this._pageGen) return;
      this._topList = res.list || [];
      this._topMe = res.me || null;
      this._applyRankView(res);
    }).catch(() => {});
  },

  _applyRankView(res) {
    const me = res && res.me ? this._decorateRow(res.me, res.me.id) : null;
    const meId = res && res.me ? res.me.id : 0;
    const list = ((res && res.list) || []).map(r => this._decorateRow(r, meId));
    const patch = { rankList: list, rankMe: me, rankTotal: (res && res.total) || 0 };
    patch.rankMeText = me ? `全服第 ${me.rank} 名 · 最远 ${me.distText} m` : '';
    this.setData(patch);
  },

  _loadGlobalRank() {
    const seq = (this._rankFetchSeq || 0) + 1;
    this._rankFetchSeq = seq;
    const gen = this._pageGen;
    this.setData({ rankLoading: true, rankErr: '' });
    rankApi.fetchRank(100).then(res => {
      if (this._unloaded || gen !== this._pageGen || seq !== this._rankFetchSeq) return null;
      if (res) {
        this._topList = res.list || [];
        this._topMe = res.me || null;
        this._applyRankView(res);
        this.setData({ rankLoading: false, rankErr: '' });
        return null;
      }
      return rankApi.fetchPublic().then(pub => {
        if (this._unloaded || gen !== this._pageGen || seq !== this._rankFetchSeq) return;
        if (pub) {
          this._topList = pub.list || [];
          this._applyRankView({ list: pub.list, me: null, total: pub.total });
          this.setData({
            rankLoading: false,
            rankErr: '',
            rankMeText: '公开榜单 · 登录后可查看我的名次与提交成绩',
          });
        } else {
          this.setData({ rankLoading: false, rankErr: '网络不太顺，点右上角刷新再试', rankMeText: '' });
        }
      });
    }).catch(() => {
      if (!this._unloaded && gen === this._pageGen && seq === this._rankFetchSeq) {
        this.setData({ rankLoading: false, rankErr: '网络不太顺，点右上角刷新再试' });
      }
    });
  },

  _handleEndlessOver(over) {
    const dist = numFromText(over.distText);
    const score = numFromText(over.scoreText);
    if (dist <= 0) {
      const o = curOverSafe(this);
      if (o) { o.rankText = '点我查看全服里程榜与本地纪录'; this.setData({ over: o }); }
      return;
    }
    this._localRaw = rankApi.saveLocalRun({ dist, score, cause: over.title });
    if (this.data.rankTab === 'local' || this.data.localRuns.length) {
      this.setData({ localRuns: this._localRows(this._localRaw) });
    }
    const seq = (this._rankSubmitSeq || 0) + 1;
    this._rankSubmitSeq = seq;
    const gen = this._pageGen;
    const curOver = () => {
      const o = this.data.over;
      return o && o.isEndless ? Object.assign({}, o) : null;
    };
    const o0 = curOver();
    if (o0) { o0.rankText = '正在提交全服里程榜…'; this.setData({ over: o0 }); }
    rankApi.ensureIdentity();
    rankApi.submitScore({ dist, score, cause: over.title }).then(res => {
      if (this._unloaded || gen !== this._pageGen || seq !== this._rankSubmitSeq) return;
      const o = curOver();
      if (o) {
        if (res && res.rank) {
          let txt = `全服第 ${res.rank} 名`;
          if (res.rankDelta > 0) txt += ` · 前进 ${res.rankDelta} 名`;
          if (res.total) txt += `（共 ${fmtNum(res.total)} 人）`;
          o.rankText = txt;
        } else {
          o.rankText = '暂未连上全服榜 · 已存本地纪录，点开查看';
        }
        this.setData({ over: o });
      }
      if (res) this._warmRankCache();
    }).catch(() => {
      if (this._unloaded || gen !== this._pageGen || seq !== this._rankSubmitSeq) return;
      const o = curOver();
      if (o) { o.rankText = '暂未连上全服榜 · 已存本地纪录，点开查看'; this.setData({ over: o }); }
    });
  },

  btnRank() {
    this._uiCall('click');
    const patch = { rankShow: true, rankTab: 'global' };
    if (this.data.localRuns.length || this.data.rankTab === 'local') patch.localRuns = this._localRows(this._localRaw.length ? this._localRaw : rankApi.getLocalRuns());
    this.setData(patch);
    this._loadGlobalRank();
  },

  btnCloseRank() {
    this.setData({ rankShow: false });
  },

  btnRefreshRank() {
    if (this.data.rankTab === 'local') {
      this._localRaw = rankApi.getLocalRuns();
      this.setData({ localRuns: this._localRows(this._localRaw) });
      return;
    }
    this._loadGlobalRank();
  },

  onRankTab(e) {
    const tab = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab;
    if (tab !== 'global' && tab !== 'local') return;
    this._uiCall('click');
    if (tab === 'local') {
      this._localRaw = rankApi.getLocalRuns();
      this.setData({ rankTab: 'local', localRuns: this._localRows(this._localRaw) });
    } else {
      this.setData({ rankTab: 'global' });
      this._loadGlobalRank();
    }
  },

  btnRankGo() {
    this.setData({ rankShow: false });
    this._uiCall('click');
    this._uiCall('endless');
  },

  _uiCall(k, ...args) {
    if (!this._ui) return;
    if (this._ui.call) this._ui.call(k, ...args);
  },

  // ---------------------------------------------------------------- 触摸手势转发
  onTouchStart(e) {
    if (this.data.pfOpen || this._profileLoopPaused || this.data.screen !== 'run' || !this._bridge) return;
    const t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]);
    if (!t) return;
    this._touchId = t.identifier !== undefined ? t.identifier : 0;
    this._bridge.pointer.down(t.clientX, t.clientY, this._touchId);
  },

  onTouchMove(e) {
    if (this.data.pfOpen || this._profileLoopPaused || this.data.screen !== 'run' || !this._bridge || this._touchId === null) return;
    const list = e.changedTouches || e.touches || [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i], id = t.identifier !== undefined ? t.identifier : 0;
      if (id === this._touchId) { this._bridge.pointer.move(t.clientX, t.clientY, id); break; }
    }
  },

  onTouchEnd(e) {
    if (!this._bridge || this._touchId === null) return;
    const list = e.changedTouches || [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i], id = t.identifier !== undefined ? t.identifier : 0;
      if (id === this._touchId) {
        const fn = e.type === 'touchcancel' ? 'cancel' : 'up';
        this._bridge.pointer[fn](t.clientX, t.clientY, id);
        this._touchId = null;
        break;
      }
    }
  },

  // ---------------------------------------------------------------- 面板按钮
  btnStart() { this._uiCall('click'); this._uiCall('start'); },
  // ---------------------------------------------------------------- 全局头像昵称（可跳过，填一次全局同步）
  openProfileSheet() {
    this._uiCall('click');
    if (this.data.pfOpen) return;
    this.setData({ pfOpen: true });
    this._setProfileLoopPaused(true);
  },

  onPfSheetOpenChange(e) {
    const open = !!(e && e.detail && e.detail.open);
    if (!open && this.data.pfOpen) this.setData({ pfOpen: false });
    this._setProfileLoopPaused(open);
  },

  onPfSheetClose() {
    if (this.data.pfOpen) this.setData({ pfOpen: false });
    this._setProfileLoopPaused(false);
    this._afterProfileSaved(false);
  },

  onPfSheetSaved() {
    if (this.data.pfOpen) this.setData({ pfOpen: false });
    this._setProfileLoopPaused(false);
    this._afterProfileSaved(true);
  },

  _afterProfileSaved(changed) {
    try { rankApi.ensureIdentity(); } catch (e) {}
    if (changed && this.data.rankTab === 'global') {
      this._loadGlobalRank();
      (this._pfTimers || []).push(setTimeout(() => {
        if (!this._unloaded && this.data.rankShow && this.data.rankTab === 'global') this._loadGlobalRank();
      }, 2500));
    }
  },

  _maybePromptCrabProfile() {
    try {
      const local = gp.getLocalProfile();
      if (gp.isComplete(local)) {
        try { rankApi.ensureIdentity(); } catch (e) {}
        return;
      }
      if (this.data.pfOpen || this._unloaded || this._hidden) return;
      this.setData({ pfOpen: true });
      this._setProfileLoopPaused(true);
    } catch (e) {}
  },

  _setProfileLoopPaused(pausing) {
    this._profileLoopPaused = !!pausing;
    if (pausing) return;
    const held = this._pausedRafFn;
    this._pausedRafFn = null;
    this._wdLastAt = Date.now();
    this._wdLastCount = this._rafCount;
    try { if (this._game) this._game.last = performance.now(); } catch (e) {}
    if (held && !this._unloaded) this._raf(held);
  },

  btnEndless() { this.setData({ rankShow: false }); this._uiCall('click'); this._uiCall('endless'); },
  btnPlayCoast(e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id;
    if (id) { this._uiCall('click'); this._uiCall('play', id); }
  },
  btnShop() { this._uiCall('click'); this._uiCall('shop'); },
  btnMap() { this._uiCall('click'); this._uiCall('map'); },
  btnQuest() { this._uiCall('click'); this._uiCall('quest'); },
  btnClaim() { this._uiCall('claim'); },
  btnMute() { this._uiCall('mute', !this.data.saveView.muted); this._uiCall('click'); },

  btnPause() { this._uiCall('pause'); },
  btnResume() { this._uiCall('resume'); },
  btnAgain() { this.setData({ rankShow: false }); this._uiCall('again'); },
  btnHome() {
    if (this.data.screen === 'over' && this.data.over && this.data.over.hasStage) this._uiCall('map');
    else if (this.data.screen === 'win' && this.data.win && this.data.win.hasStage) this._uiCall('map');
    else this._uiCall('home');
  },
  btnNext() { this._uiCall('next'); },
  btnBack() { this._uiCall('back'); },
  btnCloseShop() { this._uiCall('closeShop'); },

  btnMapPlay() { if (this._ui && this._ui.go) this._ui.go(); },
  btnDaily() { if (this._ui && this._ui.openDaily) this._ui.openDaily(); },
  onMapNode(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    if (this._ui && this._ui.tapNode && isFinite(idx)) this._ui.tapNode(idx);
  },
  onMapChap(e) {
    const ch = Number(e.currentTarget.dataset.ch);
    if (this._ui && this._ui.setMapChapter && isFinite(ch)) this._ui.setMapChapter(ch);
  },

  onShopTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (this._ui && this._ui.setShopTab) this._ui.setShopTab(tab);
  },
  onShopItem(e) {
    const ds = e.currentTarget.dataset;
    if (this._ui && this._ui.shopItemAction) this._ui.shopItemAction(ds.kind, ds.key);
  },

  onQuestTab(e) {
    const tab = e.currentTarget.dataset.tab;
    if (this._ui && this._ui.setQuestTab) this._ui.setQuestTab(tab);
  },
  onUpgrade(e) {
    const key = e.currentTarget.dataset.key;
    if (this._ui && this._ui.upgrade) this._ui.upgrade(key);
  },
}));
