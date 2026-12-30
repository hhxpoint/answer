'use strict';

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

Page({
  data: {
    screen: 'load',
    loadPct: 0,
    loadDetail: '正在定位画布…',
    loadFail: '',
    coastStops: COAST_STOPS,
    saveView: {
      pearlsText: '0', starCount: 0, muted: false, nextId: '11-1', nextName: '破浪上岸',
      bestText: '0', hasBest: false, gift: null, shopDot: false, questDot: false, mapDot: false,
    },
    hud: {
      scoreText: '0', mode: 'stage', distText: '0 m', progPct: 0, close: false, bossHp: 0, bossMax: 0, bossPct: 0,
      pearlsText: '0', multShow: false, multText: '×1', multColor: '#bff5ea', moreText: '', chainPct: 0,
      gaugePct: 0, feverOn: false, gaugeNear: false, pows: [], lettersShow: false,
      letters: [{ c: '借', on: false }, { c: '壳', on: false }, { c: '逃', on: false }, { c: '生', on: false }],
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
  },

  onReady() {
    try {
      if (wx.showShareMenu) wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
    } catch (e) {}
    this.boot();
  },

  onShow() {
    this._hidden = false;
    if (this._bridge) {
      try { this._bridge.setHidden(false); } catch (e) {}
      try { if (this._game) this._game.last = performance.now(); } catch (e) {}
    }
  },

  onHide() {
    this._hidden = true;
    this._touchId = null;
    if (this._bridge) {
      try { this._bridge.setHidden(true); } catch (e) {}
    }
  },

  onUnload() {
    this._unloaded = true;
    this._pageGen++;
    this._teardownRuntime();
  },

  onShareAppMessage() {
    const st = this._game && this._game.stage;
    const q = st && st.xx ? '?stage=' + st.id : '';
    return {
      title: '蟹蟹你 — 小螃蟹上岸跑酷番外',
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
    if (this._unloaded || this._hidden) return;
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
    try { this.setData(patch); } catch (e) {}
  },

  _uiCall(k, ...args) {
    if (!this._ui) return;
    if (this._ui.call) this._ui.call(k, ...args);
  },

  // ---------------------------------------------------------------- 触摸手势转发
  onTouchStart(e) {
    if (this.data.screen !== 'run' || !this._bridge) return;
    const t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]);
    if (!t) return;
    this._touchId = t.identifier !== undefined ? t.identifier : 0;
    this._bridge.pointer.down(t.clientX, t.clientY, this._touchId);
  },

  onTouchMove(e) {
    if (this.data.screen !== 'run' || !this._bridge || this._touchId === null) return;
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
  btnEndless() { this._uiCall('click'); this._uiCall('endless'); },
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
  btnAgain() { this._uiCall('again'); },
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
});
