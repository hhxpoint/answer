// 一路向晚 · 小程序承载页
// 职责：拿到 <canvas type="webgl"> 节点与 GL 上下文 → 加载游戏 bundle → 转发触摸 / RAF / 生命周期。
// 游戏核心逻辑在 packageDusk/engine/bundle.js（由 toward-dusk 项目构建），本页不含玩法代码。

let bundleLoaded = false;
let gameApp = null;      // createApp 返回的 app（含 pause/resume 等）
let gamePlatform = null; // platform 适配层实例
let rafId = 0;
let touching = false;

// RAF 代号：离开页面后自增，让在途帧回调自动失效（配合 cancelAnimationFrame 双保险）
let frameGen = 0;

Page({
  data: {
    failed: false,
    errorMsg: '',
  },

  onLoad(options) {
    // 允许从首页带 seed/hour 等调试参数；正常入口不带参数
    this._params = {};
    if (options && typeof options === 'object') {
      for (const k of ['seed', 'hour', 'quality', 'autoplay']) {
        if (options[k] !== undefined) this._params[k] = options[k];
      }
    }
  },

  onReady() {
    this.boot();
  },

  boot() {
    const gen = ++frameGen;
    wx.createSelectorQuery()
      .in(this)
      .select('#duskCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (gen !== frameGen) return; // 页面已离开，丢弃本次异步结果
        const item = res && res[0];
        const canvas = item && item.node;
        if (!canvas) {
          this.fail('画布初始化失败');
          return;
        }
        try {
          this.startGame(canvas, item.width, item.height);
        } catch (err) {
          console.error('[dusk] start failed', err);
          this.fail((err && err.message) || '游戏启动失败');
        }
      });
  },

  startGame(canvas, cssW, cssH) {
    const sys = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()) || {};
    const dpr = Math.min(2, sys.pixelRatio || 1);
    const W = cssW || sys.windowWidth || 375;
    const H = cssH || sys.windowHeight || 667;

    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);

    // three.js 构造 WebGLRenderer 时会给 canvas 绑 webglcontextlost/restored 监听。
    // 小程序 canvas 节点没有 DOM 的 addEventListener，补一个安全 stub（回调不触发，纯防报错）。
    if (typeof canvas.addEventListener !== 'function') {
      canvas.addEventListener = function () {};
      canvas.removeEventListener = function () {};
    }

    // 预取 GL 上下文并交给引擎，绕开小程序 canvas 对自定义 getContext attrs 的兼容差异
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) {
      this.fail('当前环境不支持 WebGL');
      return;
    }

    // 加载 bundle（require 路径为分包内相对路径）
    if (!bundleLoaded) {
      require('../../engine/bundle.js');
      bundleLoaded = true;
    }
    const start = (typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis).__duskStart;
    if (typeof start !== 'function') {
      this.fail('游戏引擎未就绪');
      return;
    }

    const self = this;
    const opts = {
      canvas,
      context: gl,
      w: W,
      h: H,
      dpr,
      params: this._params || {},
      safeArea: this._safeArea(sys),
      now: () => Date.now(),
      raf: (fn) => {
        const g = frameGen;
        rafId = canvas.requestAnimationFrame((ts) => {
          if (g !== frameGen) return; // 页面已离开
          fn(typeof ts === 'number' ? ts : Date.now());
        });
        return rafId;
      },
      cancelRaf: (id) => {
        if (canvas.cancelAnimationFrame) canvas.cancelAnimationFrame(id);
      },
      onResize: (fn) => {
        this._onResizeFn = fn;
      },
      onVisibility: (fn) => {
        this._onVisibilityFn = fn;
      },
      touch: {
        onPointer: (h) => { self._pointer = h; },
      },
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

    const result = start(opts) || {};
    gameApp = result.app || null;
    gamePlatform = result.platform || null;
    this.setData({ failed: false, errorMsg: '' });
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

  // ---- 触摸：小程序 touch 事件的 x/y 已是相对 canvas 的 CSS 像素；兜底用 clientX/Y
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
    touching = true;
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
    touching = false;
    this._pointer.up(p.id, p.x, p.y, p.t);
  },
  onTouchCancel(e) {
    const p = this._pt(e);
    if (!p || !this._pointer) return;
    touching = false;
    this._pointer.cancel(p.id, p.x, p.y, p.t);
  },

  onShareAppMessage() {
    return {
      title: '一路向晚 · 拾光点灯，天就跟着晚下来',
      path: '/packageDusk/pages/play/play',
    };
  },

  onHide() {
    // 切后台：通知 platform → createApp 内部会 game.pause()（音频随之挂起）
    if (this._onVisibilityFn) this._onVisibilityFn(false);
  },

  onShow() {
    if (this._onVisibilityFn) this._onVisibilityFn(true);
  },

  onUnload() {
    frameGen++; // 让在途 RAF 回调失效
    if (rafId && gamePlatform && typeof gamePlatform.cancelRaf === 'function') {
      gamePlatform.cancelRaf(rafId);
    }
    rafId = 0;
    if (gamePlatform && typeof gamePlatform.destroy === 'function') gamePlatform.destroy();
    gameApp = null;
    gamePlatform = null;
    this._pointer = null;
    this._onVisibilityFn = null;
    this._onResizeFn = null;
  },

  fail(msg) {
    this.setData({ failed: true, errorMsg: msg || '' });
  },

  retry() {
    frameGen++;
    rafId = 0;
    gameApp = null;
    gamePlatform = null;
    this.setData({ failed: false, errorMsg: '' });
    this.boot();
  },
});
