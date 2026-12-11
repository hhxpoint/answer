// 一路向晚 · 小程序承载页
//
// 职责：拿 <canvas type="webgl"> 节点 + GL 上下文 → 加载游戏 bundle → 把 RAF / 触摸 / 生命周期转发给它。
// 本文不含玩法逻辑（玩法在 packageDusk/engine/bundle.js，由 toward-dusk 项目构建）。
//
// 这一版加了两件"稳健"的事：
//  1) 加载进度层：WXML 先于 WebGL 出现，所以一进页面就有进度条；进度由游戏真实状态（地形块数 / boot→title）
//     反推，不是假动画。卡住时能直接看出卡在哪一步。
//  2) 自诊断：常驻"诊断"胶囊，点开看画布尺寸、GL 版本、tier、帧数/fps、RAF 驱动、内部错误。
//     RAF 还有看门狗——若 canvas.requestAnimationFrame 不回调，自动切到 setTimeout 驱动继续跑，不让画面停在黑屏。
//
// 踩坑记录见 docs/dusk-debug-notes.md（项目内），可直接沉淀为 skill。

let bundleLoaded = false; // bundle 只需 require 一次（module 级，页面重进复用）

Page({
  data: {
    loading: true,
    pct: 0,
    stage: '正在准备',
    detail: '',
    warn: '',
    failed: false,
    errorMsg: '',
    showDiag: false,
    diag: '',
  },

  // ---------------------------------------------------------------- 生命周期
  onLoad(options) {
    this._pageGen = 0; // 页面代号：离开后自增，丢弃在途异步回调
    this._loopGen = 0; // RAF 驱动代号：切驱动时自增，丢弃旧驱动的回调
    this._driver = 'canvas'; // 'canvas' | 'timer'
    this._rafFired = 0;
    this._rafDispatch = 0;
    this._lastFn = null;
    this._pendingId = 0;
    this._app = null;
    this._pageErrors = [];
    this._pct = 0;
    this._done = false;
    this._tick = 0;
    this._startAt = 0;
    this._diagAt = 0;

    this._params = {};
    if (options && typeof options === 'object') {
      for (const k of ['seed', 'hour', 'quality', 'autoplay', 'fastboot', 'nobake', 'debug', 'start']) {
        if (options[k] !== undefined) this._params[k] = options[k];
      }
    }

    // 收集页面级异常（渲染以外的错误，例如 bundle 加载、Promise 未捕获）
    try {
      if (wx.onError) {
        wx.onError((err) => {
          this._pushErr('wx.onError', (err && (err.message || err.errMsg)) || String(err));
        });
      }
      if (wx.onUnhandledRejection) {
        wx.onUnhandledRejection((res) => {
          const r = res && res.reason;
          this._pushErr('unhandledRejection', (r && (r.message || r.errMsg)) || String(r));
        });
      }
    } catch (e) { /* 老基础库没有这些钩子，忽略 */ }
  },

  onReady() {
    this.boot();
  },

  onHide() {
    // 切后台：通知 platform → createApp 内部会 game.pause()（音频随之挂起）
    if (this._onVisibilityFn) this._onVisibilityFn(false);
  },

  onShow() {
    if (this._onVisibilityFn) this._onVisibilityFn(true);
  },

  onUnload() {
    this._pageGen++;
    this._loopGen++;
    if (this._tick) clearInterval(this._tick);
    this._tick = 0;
    this._cancelPending();
    if (this._app && this._app.engine && typeof this._app.engine.dispose === 'function') {
      try { this._app.engine.dispose(); } catch (e) { /* ignore */ }
    }
    this._app = null;
    this._pointer = null;
    this._onVisibilityFn = null;
    this._onResizeFn = null;
  },

  // ---------------------------------------------------------------- 进度 / 错误
  /** 设置阶段与进度；进度只增不减，避免视觉上倒退 */
  _step(stage, pct, detail) {
    const p = Math.max(this._pct, Math.min(100, Math.round(pct)));
    const next = { pct: p };
    if (stage && stage !== this.data.stage) next.stage = stage;
    if (detail !== undefined && detail !== this.data.detail) next.detail = detail;
    this._pct = p;
    this.setData(next);
  },

  _pushErr(where, msg) {
    const m = String(msg || '').slice(0, 240);
    this._pageErrors.push({ where, msg: m });
    if (this._pageErrors.length > 12) this._pageErrors.shift();
    // 直接把最近一条错误摊在加载层上，省得用户再点诊断
    if (!this.data.warn) this.setData({ warn: `异常 · ${where}: ${m.slice(0, 80)}` });
    if (this.data.showDiag) this._refreshDiag();
  },

  // ---------------------------------------------------------------- 启动
  boot() {
    const gen = ++this._pageGen;
    this._done = false;
    this._pct = 0;
    this.setData({
      loading: true, pct: 0, stage: '读取画布', detail: '定位 <canvas type="webgl">',
      warn: '', failed: false, errorMsg: '',
    });

    // 先用 .in(this) 查，失败再退回不带 .in（不同基础库对 Page 的 select 作用域有差异）
    this._queryCanvas((item, how) => {
      if (gen !== this._pageGen) return; // 页面已离开
      const canvas = item && item.node;
      if (!canvas) {
        this.fail('拿不到 canvas 节点（' + (how || 'query') + '）');
        return;
      }
      try {
        this.startGame(canvas, item.width, item.height);
      } catch (err) {
        console.error('[dusk] start failed', err);
        this._pushErr('startGame', (err && err.message) || err);
        this.fail((err && err.message) || '游戏启动失败');
      }
    });
  },

  _queryCanvas(cb) {
    const run = (useIn, fallback) => {
      let q;
      try {
        q = wx.createSelectorQuery();
        if (useIn && typeof q.in === 'function') q = q.in(this);
        q.select('#duskCanvas').fields({ node: true, size: true }).exec((res) => {
          const item = res && res[0];
          if (item && item.node) cb(item, useIn ? 'in(this)' : 'page');
          else if (fallback) fallback();
          else cb(item || null, useIn ? 'in(this)' : 'page');
        });
      } catch (e) {
        if (fallback) fallback(); else cb(null, 'query-throw');
      }
    };
    run(true, () => run(false, null));
  },

  startGame(canvas, cssW, cssH) {
    this._canvas = canvas;
    const sys = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()) || {};
    const dpr = Math.min(2, sys.pixelRatio || 1);
    const W = cssW || sys.windowWidth || 375;
    const H = cssH || sys.windowHeight || 667;
    this._cssW = W;
    this._cssH = H;
    this._dpr = dpr;

    this._step('初始化 WebGL', 16, `画布 ${Math.round(W)}×${Math.round(H)} @${dpr}x`);

    // 必须先定尺寸再取上下文：canvas 节点的 drawingBuffer 在 getContext 前确定
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);

    // three 构造 WebGLRenderer 会给 canvas 绑 webglcontextlost/restored；小程序节点没有 DOM 监听器，补安全 stub
    if (typeof canvas.addEventListener !== 'function') {
      canvas.addEventListener = function () {};
      canvas.removeEventListener = function () {};
    }

    // 取 GL 上下文：显式指定属性（不透明缓冲 + 抗锯齿），与引擎 tier C 的期望一致；
    // 万一某些基础库对属性挑剔，再退到不带属性的一次尝试。
    const ATTRS = { alpha: false, depth: true, stencil: false, antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: false };
    let gl = null;
    try {
      gl = canvas.getContext('webgl', ATTRS);
    } catch (e) { /* 退到无属性 */ }
    if (!gl) {
      try {
        gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      } catch (e) { /* ignore */ }
    }
    if (!gl) {
      this.fail('当前环境不支持 WebGL');
      return;
    }
    this._gl = gl;
    try {
      this._glVersion = String(gl.getParameter(gl.VERSION) || '') + ' / ' + String(gl.getParameter(gl.RENDERER) || '');
    } catch (e) {
      this._glVersion = '?';
    }

    this._step('加载游戏引擎', 30, '约 1MB（three.js + 游戏内核），首次较慢');
    const tReq = Date.now();
    try {
      if (!bundleLoaded) {
        require('../../engine/bundle.js');
        bundleLoaded = true;
      }
    } catch (err) {
      this._pushErr('require bundle', (err && err.message) || err);
      this.fail('引擎加载失败：' + ((err && err.message) || ''));
      return;
    }
    this._bundleMs = Date.now() - tReq;

    const g = typeof GameGlobal !== 'undefined' ? GameGlobal : (typeof globalThis !== 'undefined' ? globalThis : null);
    const start = g && g.__duskStart;
    if (typeof start !== 'function') {
      this.fail('引擎导出缺失（__duskStart）');
      return;
    }

    // 离屏 2D 画布自检：UI 文字 / 路牌贴图 / 笔触贴图全靠它画。
    // 探测方式与 platform.createCanvas 完全一致（先 type:'2d' 再退普通参数），避免误判。
    this._c2dOk = this._probe2d();
    if (!this._c2dOk) {
      this.fail('此设备不支持离屏 2D 画布（wx.createOffscreenCanvas），贴图和文字画不出来');
      return;
    }

    this._step('准备渲染环境', 44, `引擎 ${this._bundleMs}ms · 离屏画布 OK`);

    const opts = {
      canvas,
      context: gl,
      w: W,
      h: H,
      dpr,
      params: this._params,
      safeArea: this._safeArea(sys),
      now: () => Date.now(),
      raf: (fn) => this._schedule(fn),
      cancelRaf: (id) => this._cancel(id),
      onResize: (fn) => { this._onResizeFn = fn; },
      onVisibility: (fn) => { this._onVisibilityFn = fn; },
      touch: { onPointer: (h) => { this._pointer = h; } },
      vibrate: (ms) => {
        try { wx.vibrateShort({ type: ms > 18 ? 'heavy' : 'light' }); } catch (e) { /* ignore */ }
      },
      audioContext: () => {
        try { return wx.createWebAudioContext ? wx.createWebAudioContext() : null; } catch (e) { return null; }
      },
      log: (level, ...args) => {
        const fn = level === 'error' ? console.error : console.log;
        fn('[dusk]', ...args);
      },
    };

    this._startAt = Date.now();
    const result = start(opts) || {};
    this._app = result.app || null;

    this.setData({ failed: false, errorMsg: '' });
    this._step('画出山谷', 52, '正在铺地形、点灯');
    this._startTicker();
  },

  /** 离屏 2D 画布自检（能画、能读像素，才说明 UI/贴图可用） */
  _probe2d() {
    if (!wx.createOffscreenCanvas) return false;
    const modes = [
      { type: '2d', width: 8, height: 8 },
      { width: 8, height: 8 },
    ];
    for (const opt of modes) {
      try {
        const c = wx.createOffscreenCanvas(opt);
        const ctx = c && c.getContext && c.getContext('2d');
        if (!ctx) continue;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, 4, 4);
        const d = ctx.getImageData(0, 0, 4, 4);
        if (d && d.data && d.data.length >= 16) return true;
      } catch (e) { /* 试下一个模式 */ }
    }
    return false;
  },

  // ---------------------------------------------------------------- RAF 驱动（含看门狗）
  _schedule(fn) {
    this._lastFn = fn;
    const lg = this._loopGen;
    const pg = this._pageGen;
    this._rafDispatch++;
    const canvas = this._canvas;

    if (this._driver === 'canvas' && canvas && typeof canvas.requestAnimationFrame === 'function') {
      try {
        this._pendingId = canvas.requestAnimationFrame((ts) => {
          if (lg !== this._loopGen || pg !== this._pageGen) return;
          this._rafFired++;
          fn(typeof ts === 'number' ? ts : Date.now());
        });
        return this._pendingId;
      } catch (e) {
        // 掉到 timer 驱动
        this._driver = 'timer';
      }
    }
    this._pendingId = setTimeout(() => {
      if (lg !== this._loopGen || pg !== this._pageGen) return;
      this._rafFired++;
      fn(Date.now());
    }, 16);
    return this._pendingId;
  },

  _cancel(id) {
    try {
      if (this._canvas && this._canvas.cancelAnimationFrame) this._canvas.cancelAnimationFrame(id);
    } catch (e) { /* ignore */ }
    try { clearTimeout(id); } catch (e) { /* ignore */ }
  },

  _cancelPending() {
    if (this._pendingId) this._cancel(this._pendingId);
    this._pendingId = 0;
  },

  /** canvas.requestAnimationFrame 不回调时，切到 setTimeout 继续驱动，画面不会停在第一帧之前 */
  _switchToTimer(reason) {
    if (this._driver === 'timer') return;
    this._driver = 'timer';
    this._cancelPending();
    this._loopGen++;
    const fn = this._lastFn;
    if (typeof fn === 'function') this._schedule(fn);
    console.warn('[dusk] raf driver -> timer', reason || '');
    this._pushErr('raf', 'canvas.requestAnimationFrame 未回调，已切 timer 驱动');
  },

  // ---------------------------------------------------------------- 帧率 / 进度轮询
  _startTicker() {
    if (this._tick) clearInterval(this._tick);
    this._tick = setInterval(() => this._onTick(), 150);
  },

  _onTick() {
    const app = this._app;
    const now = Date.now();
    if (!app) return;

    const frames = (app.stats && app.stats.frames) || 0;

    // 看门狗 1：2.5s 一帧都没跑 → 换 timer 驱动
    if (frames === 0 && this._driver === 'canvas' && now - this._startAt > 2500) {
      this._switchToTimer('no frames in 2500ms');
    }

    // 内部错误浮到加载层（frame 里的异常会被 createApp 收进 app.errors）
    if (app.errors && app.errors.length) {
      const last = app.errors[app.errors.length - 1];
      const msg = `${last.where}: ${last.msg}`;
      if (msg !== this._lastErrMsg) {
        this._lastErrMsg = msg;
        this.setData({ warn: `画面异常 · ${msg.slice(0, 90)}` });
      }
    }

    if (this.data.loading && !this._done) {
      const st = app.game && app.game.state;
      if (st === 'boot') {
        const streamer = app.world && app.world.streamer;
        const built = (streamer && streamer.stats && streamer.stats.built) || 0;
        const near = streamer && streamer.settled ? streamer.settled(110) : false;
        if (near) this._step('编译着色器', 80, '着色器并行链接中，画面马上出来');
        else this._step('画出山谷', Math.min(74, 52 + built * 0.12), `已铺 ${built} 块地形`);
      } else if (frames >= 3) {
        this._step('就绪', 100, '');
        this._finish();
      } else {
        this._step('渲染首帧', 94, `已提交 ${frames} 帧`);
      }

      // 看门狗 2：6s 还没有画面 → 明确告知，别让用户对着黑屏猜
      if (frames === 0 && now - this._startAt > 6000 && !this._stalled) {
        this._stalled = true;
        this.setData({ warn: '6 秒还没有渲染出帧，点右下角「诊断」看原因' });
      }
      // 看门狗 3：25s 仍未就绪 → 允许先看画面
      // 另外：12s 还在画但进度不动，也提示一句（不是坏了，是机器慢）
      if (now - this._startAt > 12000 && this._pct < 80 && !this.data.warn) {
        this.setData({ warn: '这台设备画得比较慢，还在继续，可点「诊断」看细节' });
      }
      if (now - this._startAt > 25000) this._finish(true);
    } else if (this.data.showDiag && now - this._diagAt > 600) {
      this._refreshDiag();
    }
  },

  _finish(force) {
    if (this._done) return;
    this._done = true;
    if (force) this.setData({ pct: Math.max(this._pct, 100), stage: '已放行', detail: '加载超时，先看看画面' });
    setTimeout(() => {
      this.setData({ loading: false });
    }, force ? 200 : 380);
  },

  // ---------------------------------------------------------------- 诊断
  toggleDiag() {
    const show = !this.data.showDiag;
    this.setData({ showDiag: show }, () => {
      if (show) this._refreshDiag();
    });
  },

  _refreshDiag() {
    this._diagAt = Date.now();
    this.setData({ diag: this._diagText() });
  },

  _diagText() {
    const app = this._app;
    const e = app && app.engine;
    const canvas = this._canvas;
    const L = [];
    L.push(`进度 ${this._pct}% · ${this.data.stage}`);
    if (canvas) {
      L.push(`画布 ${Math.round(this._cssW || 0)}×${Math.round(this._cssH || 0)} css / ${canvas.width}×${canvas.height} px @${this._dpr || 1}`);
    } else {
      L.push('画布 未获取');
    }
    L.push(`WebGL ${this._glVersion || '未初始化'}`);
    if (e && e.caps) {
      L.push(`层级 ${e.tier} · 画质 ${e.quality && e.quality.name} · maxTex ${e.caps.maxTex}`);
      L.push(`扩展 实例化${e.caps.instancing ? '✓' : '✗'} 导数${e.caps.derivatives ? '✓' : '✗'} 半浮点${e.caps.halfFloatRT ? '✓' : '✗'}`);
    }
    L.push(`帧驱动 ${this._driver} · 已跑 ${this._rafFired}/${this._rafDispatch}`);
    if (app) {
      L.push(`帧数 ${(app.stats && app.stats.frames) || 0} · fps ${Math.round((app.stats && app.stats.fps) || 0)}`);
      L.push(`状态 ${(app.game && app.game.state) || '?'}`);
      if (app.world && app.world.streamer && app.world.streamer.stats) {
        const s = app.world.streamer.stats;
        L.push(`地形 已建 ${s.built || 0} · 队列 ${s.queued || 0}`);
      }
    } else {
      L.push('游戏实例 未创建');
    }
    L.push(`离屏2D ${this._c2dOk ? 'OK' : '不可用'} · 引擎耗时 ${this._bundleMs || 0}ms`);
    const errs = [].concat(app && app.errors ? app.errors : [], this._pageErrors);
    if (errs.length) {
      L.push(`— 异常 ${errs.length} 条 —`);
      errs.slice(-6).forEach((x) => L.push(`· ${x.where}: ${String(x.msg).slice(0, 140)}`));
    }
    return L.join('\n');
  },

  // ---------------------------------------------------------------- 失败 / 重试
  fail(msg) {
    if (this._tick) clearInterval(this._tick);
    this._tick = 0;
    this.setData({ failed: true, loading: false, errorMsg: msg || '', diag: this._diagText() });
  },

  retry() {
    this._pageGen++;
    this._loopGen++;
    if (this._tick) clearInterval(this._tick);
    this._tick = 0;
    this._cancelPending();
    this._app = null;
    this._driver = 'canvas';
    this._rafFired = 0;
    this._rafDispatch = 0;
    this._stalled = false;
    this._lastErrMsg = '';
    this.setData({ failed: false, errorMsg: '', loading: true, warn: '' });
    this.boot();
  },

  // ---------------------------------------------------------------- 触摸
  _pt(e) {
    const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
    if (!t) return null;
    const id = t.identifier || 0;
    const x = typeof t.x === 'number' ? t.x : (t.clientX || 0);
    const y = typeof t.y === 'number' ? t.y : (t.clientY || 0);
    return { id, x, y, t: Date.now() };
  },

  onTouchStart(e) {
    const p = this._pt(e);
    if (!p || !this._pointer) return;
    this._pointer.down(p.id, p.x, p.y, p.t);
  },
  onTouchMove(e) {
    const p = this._pt(e);
    if (!p || !this._pointer) return;
    this._pointer.move(p.id, p.x, p.y, p.t);
  },
  onTouchEnd(e) {
    const p = this._pt(e);
    if (!p || !this._pointer) return;
    this._pointer.up(p.id, p.x, p.y, p.t);
  },
  onTouchCancel(e) {
    const p = this._pt(e);
    if (!p || !this._pointer) return;
    this._pointer.cancel(p.id, p.x, p.y, p.t);
  },

  onShareAppMessage() {
    return { title: '一路向晚 · 拾光点灯，天就跟着晚下来', path: '/packageDusk/pages/play/play' };
  },

  _safeArea(sys) {
    const sa = sys.safeArea;
    if (!sa) return { top: 0, right: 0, bottom: 0, left: 0 };
    const W = sys.windowWidth || 375;
    const H = sys.windowHeight || 667;
    return {
      top: sa.top || 0,
      left: sa.left || 0,
      right: Math.max(0, W - (sa.right || W)),
      bottom: Math.max(0, H - (sa.bottom || H)),
    };
  },
});
