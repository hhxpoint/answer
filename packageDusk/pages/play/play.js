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

const gp = require('../../../utils/global-profile.js');
const rankApi = require('../../../utils/dusk-rank.js');

let bundleLoaded = false; // bundle 只需 require 一次（module 级，页面重进复用）

// 结算文案要用到的地名 / 地方小句 / 时辰：与游戏里的 zones.js、hours.js 一一对应。
// 游戏页面读不到 src 模块，这里只镜像展示用的字符串（不参与玩法，改动风险为零）。
const ZONE_NAME = {
  meadow: '草甸', orchard: '果园', brook: '溪谷', village: '村落',
  woods: '林间', wheat: '麦田', lake: '湖畔', ridge: '山脊',
};
const ZONE_LINE = {
  meadow: '风从草尖上走过',
  orchard: '果子在枝头慢慢变甜',
  brook: '溪水替你记得来时的路',
  village: '屋顶上有猫，烟囱里有晚饭',
  woods: '林子里的风，走得很轻',
  wheat: '麦浪一直涌到天边',
  lake: '湖把天空借去照了照',
  ridge: '远山把云托在肩上',
};

function hourName(h) {
  const x = ((Number(h) || 0) % 24 + 24) % 24;
  return x < 4.5 ? '深夜' : x < 6 ? '黎明' : x < 9 ? '清晨' : x < 11.5 ? '上午'
    : x < 13.5 ? '正午' : x < 17 ? '午后' : x < 18.6 ? '金色时刻' : x < 19.5 ? '日落'
      : x < 20.5 ? '蓝调' : '夜里';
}

function hourClock(h) {
  const x = ((Number(h) || 0) % 24 + 24) % 24;
  const hh = Math.floor(x);
  const mm = Math.floor(((x - hh) * 60) / 10) * 10;
  return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
}

/** 一句话收住这一程：按里程分档，越远越晚 */
function moodLine(d) {
  if (d < 120) return '刚点起第一盏灯';
  if (d < 250) return '晚风刚好，路还长';
  if (d < 450) return '走过一段安静的山路';
  if (d < 700) return '暮色一路跟着你走';
  if (d < 1000) return '把半座山谷，走成了灯';
  return '夜色深处，仍有灯火';
}

/** 诊断用：把任意值压成一行短文本（res 里含 canvas 节点对象，不能直接 JSON.stringify） */
function briefRes(res) {
  if (!Array.isArray(res)) return String(res);
  if (!res.length) return '[]';
  const it = res[0];
  if (!it) return '[null]';
  return `[node:${it.node ? 'yes' : 'no'} ${Math.round(it.width || 0)}x${Math.round(it.height || 0)}]`;
}

function briefErr(e) {
  try {
    const s = (e && (e.message || e.errMsg)) || String(e);
    return String(s).replace(/\s+/g, ' ').slice(0, 60);
  } catch (x) {
    return 'err';
  }
}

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

    // ===== 里程榜（结算明信片 + 半屏榜单）=====
    barShow: false, // 结算明信片是否出现（跑完才有）
    barDist: 0, // 本轮里程
    barRank: 0, // 提交后的名次（0 = 未知/未提交成功）
    barBest: 0, // 个人最好
    barDelta: 0, // 名次前进数（正数=上升）
    barNewBest: false, // 本轮是否破个人纪录
    barPending: false, // 成绩还在提交中
    barTotal: 0, // 榜上总人数
    rankOpen: false,
    rankLoading: false,
    rankErr: '',
    rankList: [],
    rankMe: null,
    rankTotal: 0,
    rankScrollTop: 0, // 列表滚动位置（由右侧滑条拖动时写入）
    rankBarShow: false, // 名单超过一屏才出现滑条
    rankBarIdle: true, // 滑条静止时淡出
    rankThumbTop: 0,
    rankThumbH: 0,

    // ===== 结算文案 =====
    settleZone: '',
    settleHour: '',
    settleMood: '',
    settleLine: '',
    settleShareSub: '',
    settleLight: 0,
    settleLit: 0,
    settleNewBest: false,

    // ===== 首次进入：微信头像 / 昵称（画好画面、出发之前问一次）=====
    pfOpen: false,
    pfAvatar: '',
    pfNick: '',
    pfSaving: false,
    pfTip: '',
    pfPadBottom: 0, // 键盘弹出时给卡片让位的高度（px）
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
    this._rankOff = null; // 游戏事件解绑函数
    this._rankBusy = false; // 防止同一局重复提交
    this._pfAsked = false; // 头像/昵称浮层每次进页面最多问一次
    this._pfTouched = false; // 用户已动过浮层（不再被后台同步悄悄收掉）
    this._pfPaused = false; // 浮层期间渲染挂起标志（帧循环门闩）
    this._pfResumeNeeded = false; // 挂起期间有帧在等，恢复时要重新点火
    this._pfPausedByGate = false; // 浮层把游戏状态机压进 pause 的标志（只 resume 自己压下的）
    this._pfPrivacyDenied = false; // 隐私弹窗被拒绝过（点保存时再拉一次）
    this._pfAvatarFails = 0; // 头像点击没反应的次数（≥2 次给退路提示）
    this._pfAvatarTaps = 0;
    this._pfAvatarGotSinceTap = false;
    this._pfAvatarTapTimer = 0;
    this._lastRun = null; // 最近一局的结算数据（明信片分享 / 结算文案用）
    this._settleT = 0; // 结算明信片延迟上浮的定时器
    this._rankBarT = 0; // 滑条淡出的定时器
    this._rankListRect = null; // 榜单窗口位置（拖动滑条时把手指映射成滚动距离）

    this._params = {};
    if (options && typeof options === 'object') {
      // from/d/l：朋友从明信片点进来时，标题页要说出「走了多远、点亮几盏」
      for (const k of ['seed', 'hour', 'quality', 'autoplay', 'fastboot', 'nobake', 'debug', 'start', 'from', 'd', 'l']) {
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
    // 右上角菜单也带上「转发给朋友 / 朋友圈」；老基础库不支持就保持默认
    try {
      if (wx.showShareMenu) {
        wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
      }
    } catch (e) { /* 默认菜单仍可转发给朋友 */ }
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
    if (this._settleT) { clearTimeout(this._settleT); this._settleT = 0; }
    if (this._rankBarT) { clearTimeout(this._rankBarT); this._rankBarT = 0; }
    if (this._pfAvatarTapTimer) { clearTimeout(this._pfAvatarTapTimer); this._pfAvatarTapTimer = 0; }
    this._pfPaused = false; // 离页时必须解开门闩，避免复用的页实例残留挂起态
    this._pfResumeNeeded = false;
    this._pfPausedByGate = false;
    if (typeof this._qStop === 'function') {
      try { this._qStop(); } catch (e) { /* ignore */ }
      this._qStop = null;
    }
    this._cancelPending();
    if (typeof this._rankOff === 'function') {
      try { this._rankOff(); } catch (e) { /* ignore */ }
      this._rankOff = null;
    }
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
    this._pfAsked = false;
    this._pfPaused = false; // 重试前若卡在浮层挂起态，这里全部复位
    this._pfResumeNeeded = false;
    this._pfPausedByGate = false;
    this._pfAvatarFails = 0;
    this._pfAvatarGotSinceTap = false;
    if (this._pfAvatarTapTimer) { clearTimeout(this._pfAvatarTapTimer); this._pfAvatarTapTimer = 0; }
    this._qLog = [];
    this.setData({
      loading: true, pct: 0, stage: '读取画布', detail: '定位 <canvas type="webgl">',
      warn: '', failed: false, errorMsg: '',
    });

    // 多策略轮询拿 canvas 节点（详见 _queryCanvas 注释：.in(this) 会让 exec 静默挂住）
    this._queryCanvas((item, how) => {
      if (gen !== this._pageGen) return; // 页面已离开 / 已重试
      const canvas = item && item.node;
      if (!canvas) {
        const last = this._qLog.length ? this._qLog[this._qLog.length - 1] : '';
        this.fail('拿不到 canvas 节点（' + how + '）' + (last ? '\n' + last : ''));
        return;
      }
      try {
        this.startGame(canvas, item.width, item.height);
      } catch (err) {
        console.error('[dusk] start failed', err);
        this._pushErr('startGame', briefErr(err));
        this.fail((err && err.message) || '游戏启动失败');
      }
    });
  },

  // canvas 节点查询
  //
  // 坑：早先第一轮就把 Page 实例传给 wx.createSelectorQuery().in(this)，在部分真机基础库上
  // exec 的回调会**静默不触发** —— 不报错、不返回，页面就永远停在 0%「读取画布」。
  // 现场证据：stage 已是"读取画布"（说明 boot 跑了），但画布未获取 / 帧驱动 0/0 / 无实例，
  // 且连 fail 兜底页都没出现（说明回调连"拿不到"分支都没走到）。
  //
  // 所以改成：多策略 + 单轮超时看门狗。任何一轮 320ms 内没回调就换下一种，最坏 18 轮约 5.8s
  // 后明确失败，并把每一轮的返回/超时原因写进诊断面板，绝不让页面无限干等。
  _queryCanvas(cb) {
    if (typeof this._qStop === 'function') {
      try { this._qStop(); } catch (e) { /* ignore */ }
      this._qStop = null;
    }
    const ROUND_MS = 320;  // 单轮预算：超时即判定这轮回调没回来
    const MAX_ROUNDS = 18; // 最坏约 5.8s
    const NODE_GAP = 140;  // 拿到了返回但 node 还没挂好，给渲染层一点时间再试
    const log = this._qLog || (this._qLog = []);
    let round = 0;
    let settled = false;
    let timer = 0;
    let gapTimer = 0;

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
        log.push(`已试 ${MAX_ROUNDS} 轮仍未拿到 node`);
        finish(null, 'timeout');
        return;
      }
      round++;
      // 第 1 轮用最"裸"的 wx.createSelectorQuery()（普通 Page 的标准写法，不带作用域）；
      // 第 2 轮试 Page 自带的 createSelectorQuery()（官方推荐的等价写法）；
      // 之后在两者间轮换，每 5 轮试一次 in(this) 兜自定义组件场景。
      const mode = round === 1 ? 'wx' : (round === 2 ? 'self' : (round % 5 === 0 ? 'in' : 'wx'));
      let q = null;
      try {
        if (mode === 'self' && typeof this.createSelectorQuery === 'function') q = this.createSelectorQuery();
        else if (mode === 'in') q = wx.createSelectorQuery().in(this);
        else q = wx.createSelectorQuery();
      } catch (e) {
        log.push(`第${round}轮 ${mode} 建查询抛错 ${briefErr(e)}`);
        gapTimer = setTimeout(next, 0);
        return;
      }
      if (!q || typeof q.select !== 'function') {
        log.push(`第${round}轮 ${mode} 查询对象不可用`);
        gapTimer = setTimeout(next, 0);
        return;
      }
      if (round > 1) this.setData({ detail: `第 ${round} 次定位画布（${mode}）…` });

      // 超时看门狗：exec 回调不来 = 这一轮失败，立刻换策略
      timer = setTimeout(() => {
        timer = 0;
        log.push(`第${round}轮 ${mode} 回调未触发（${ROUND_MS}ms）`);
        next();
      }, ROUND_MS);

      try {
        q.select('#duskCanvas').fields({ node: true, size: true }).exec((res) => {
          if (settled) return;
          const item = res && res[0];
          if (item && item.node) {
            log.push(`第${round}轮 ${mode} 拿到节点`);
            finish(item, mode);
            return;
          }
          log.push(`第${round}轮 ${mode} 返回 ${briefRes(res)}`);
          if (timer) { clearTimeout(timer); timer = 0; }
          gapTimer = setTimeout(next, NODE_GAP);
        });
      } catch (e) {
        log.push(`第${round}轮 ${mode} exec 抛错 ${briefErr(e)}`);
        next();
      }
    };
    next();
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
    //
    // 注意：这里**不阻断启动**。engine/platform.js 的 createCanvas 返回 null 时，游戏内部调用方
    // 会自行降级（植被走 JS 光栅化，文字/贴图可能缺失），但山谷与人物仍能画出来。
    // 因为一个探测结果直接把整个游戏拦死，用户只会看到错误页而不是画面——那才是更糟的体验。
    this._c2dOk = this._probe2d();
    if (!this._c2dOk) {
      this._pushErr('offscreen2d', '离屏 2D 不可用，文字与贴图将降级');
    }

    this._step('准备渲染环境', 44, `引擎 ${this._bundleMs}ms · 离屏画布 ${this._c2dOk ? 'OK' : '降级'}`);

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
    this._hookRank();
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

    // 留名浮层打开期间：帧回调不再派发，渲染循环整体挂起（画布静止）。
    // 头像选择面板 / 键盘是原生弹层，底下 WebGL 持续重绘时部分机型上会点不动——
    // 这是「点头像没反应」的主修；关闭浮层后由 _pauseGameForProfile 重新点火。
    if (this._pfPaused) {
      this._pfResumeNeeded = true;
      return 0;
    }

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
    const gen = this._pageGen;
    setTimeout(() => {
      if (gen !== this._pageGen) return; // 页面已离开 / 已重试
      this.setData({ loading: false });
      this._maybeAskProfile();
    }, force ? 200 : 380);
  },

  // ---------------------------------------------------------------- 首次进入：微信头像 / 昵称
  // 画面已画好、还没出发之前的硬门禁：本地没有完整资料（个人中心 / 欢迎页都没留过）就必须在这里留一次，
  // 不留进不了游戏（完整覆盖层盖住画布 = 挡住「轻触出发」），没有跳过入口。
  // 唯一不弹的情况：服务端已有完整资料（换机 / 重装），后台问一次后悄悄收起，不必重填。
  // 存的还是全局那一份资料，个人中心 / 小火苗 / 里程榜读的都是它，同步走 global-profile 同一条链路。
  _maybeAskProfile() {
    if (this._pfAsked) return;
    this._pfAsked = true;
    try {
      if (this.data.failed) return; // 画面都没画出来，谈不上进游戏（失败页只有重试）
      if (this._params.start || this._params.autoplay) return; // 仅调试/演示参数：自动开跑的场景不拦
      const p = gp.getLocalProfile();
      if (gp.isComplete(p)) return; // 已经留过头像和昵称
      this._pfTouched = false;
      this.setData({
        pfOpen: true,
        pfAvatar: (p && p.avatarUrl) || '',
        pfNick: (p && p.nickName) || '',
        pfTip: '',
        pfSaving: false,
      });
      // 浮层弹出后把游戏暂停：头像/昵称是原生弹层（选择面板、键盘），
      // 底下 WebGL 循环还在全速渲染时，部分机型上原生弹层会点不动/不弹出——
      // 这正是「点头像没反应」的主因。暂停后画布静止，原生层才能稳定接管。
      this._pauseGameForProfile(true);
      // 隐私预检：chooseAvatar / nickname 输入属隐私接口。未授权时点击会**静默失败**
      // （只有控制台报 chooseAvatar:fail privacy api scope...），用户看到的就是「没反应」。
      // 在浮层出现时就引导一次授权，把失败消灭在点击之前；不支持隐私接口的老基础库直接跳过。
      this._ensurePrivacyAuthorized();
      // 本地没有不代表服务端没有（换机 / 重装）：后台问一次，服务端有完整资料就悄悄收掉浮层
      const gen = this._pageGen;
      gp.syncFromServer()
        .then((p2) => {
          if (gen !== this._pageGen || this._pfTouched) return;
          if (gp.isComplete(p2)) {
            this._pauseGameForProfile(false);
            this.setData({ pfOpen: false, pfAvatar: p2.avatarUrl, pfNick: p2.nickName });
          }
        })
        .catch(() => {});
    } catch (e) {
      this._pushErr('profile ask', briefErr(e));
    }
  },

  /** 浮层期间的渲染控制：打开时暂停游戏 + 挂起帧循环，关闭时全部恢复 */
  _pauseGameForProfile(pausing) {
    try {
      if (this._pfPaused === pausing) return;
      this._pfPaused = pausing;
      const app = this._app;
      const game = app && app.game;
      if (pausing) {
        // 只把状态机压进 pause（run/intro 才有效；title 态本来就是等待点击，无需压）。
        // 渲染与逻辑推进由 _schedule 里的帧门闩挂起——头像/昵称的原生弹层（选择面板、键盘、
        // 隐私弹窗）在画布静止时才能稳定接管，这是「点头像没反应」的主修。
        if (game && typeof game.pause === 'function' && (game.state === 'run' || game.state === 'intro')) {
          this._pfPausedByGate = true;
          game.pause();
        }
      } else {
        // 先放行帧循环，再恢复状态机，最后重新点火渲染循环
        const resumed = this._pfResumeNeeded;
        this._pfResumeNeeded = false;
        if (this._pfPausedByGate && game && typeof game.resume === 'function' && game.state === 'pause') {
          game.resume();
        }
        this._pfPausedByGate = false;
        if (resumed) {
          const fn = this._lastFn;
          if (typeof fn === 'function') this._schedule(fn); // 重新点火渲染循环
        }
      }
    } catch (e) {
      this._pushErr('profile pause', briefErr(e));
    }
  },

  /**
   * 隐私授权预检（浮层弹出时调用一次）：
   * - 用户已同意过 → 什么都不做；
   * - 需要弹授权 → requirePrivacyAuthorize 拉起官方隐私弹窗，同意后头像/昵称才能正常响应；
   * - 用户拒绝 → 在浮层里放一行提示（点保存时再试一次拉起）；
   * - 老基础库没有这些 API / 调用失败 → 静默跳过（此时行为与旧版一致，不会更糟）。
   */
  _ensurePrivacyAuthorized(onDone) {
    const done = () => { if (typeof onDone === 'function') onDone(); };
    try {
      if (typeof wx.getPrivacySetting !== 'function') return done();
      wx.getPrivacySetting({
        success: (res) => {
          try {
            if (!res || res.needAuthorization !== true) return done(); // 已授权 / 未配置隐私接口
            wx.requirePrivacyAuthorize({
              success: () => done(),
              fail: (err) => {
                // 用户点了拒绝 / 弹窗失败：不拦流程，浮层里提示一句，保存时会再拉一次
                this.setData({ pfTip: '需同意隐私指引后才能用微信头像昵称' });
                this._pfPrivacyDenied = true;
                this._pushErr('privacy', briefErr(err));
                done();
              },
            });
          } catch (e) { done(); }
        },
        fail: () => done(),
      });
    } catch (e) { done(); }
  },

  onPfAvatar(e) {
    const url = e && e.detail && e.detail.avatarUrl;
    if (!url) {
      // 点击了但没拿到结果：大概率是隐私未授权 / 原生面板被拦，把原因亮出来而不是装没事
      this._pfTouched = true;
      this._pfAvatarFails = (this._pfAvatarFails || 0) + 1;
      if (this._pfPrivacyDenied) {
        this._ensurePrivacyAuthorized(() => {
          if (this._pfAvatarFails >= 2) {
            this.setData({ pfTip: '可以不用微信头像，直接写昵称出发' });
          }
        });
      } else if (this._pfAvatarFails >= 2) {
        this.setData({ pfTip: '可以不用微信头像，直接写昵称出发' });
      }
      return;
    }
    this._pfAvatarGotSinceTap = true;
    this._pfAvatarFails = 0;
    this._pfTouched = true;
    this.setData({ pfAvatar: url, pfTip: '' });
  },

  onPfNick(e) {
    this._pfTouched = true;
    // 输入时原样保留（别在每次 input 里 trim，光标会跳）；保存时再收口
    this.setData({ pfNick: String((e && e.detail && e.detail.value) || ''), pfTip: '' });
  },

  /** type="nickname" 完成微信安全审核后回调：通过就收提示，没过就把原因说出来 */
  onPfNicknameReview(e) {
    const r = e && e.detail;
    if (!r) return;
    if (r.pass) {
      if (!this.data.pfNick) this.setData({ pfNick: String(r.value || '') });
      this.setData({ pfTip: '' });
    } else {
      this.setData({ pfTip: '这个昵称没能通过检查，换一个试试' });
    }
  },

  /** 头像按钮被点下（tap 先于 chooseavatar 回调）：记录一次，用于「点了没反应」的兜底提示 */
  onPfAvatarTap() {
    this._pfTouched = true;
    this._pfAvatarTaps = (this._pfAvatarTaps || 0) + 1;
    // tap 之后 1.6s 内没有拿到头像 → 原生面板没弹出（隐私/机型兼容），给出退路提示
    if (this._pfAvatarTapTimer) clearTimeout(this._pfAvatarTapTimer);
    this._pfAvatarTapTimer = setTimeout(() => {
      this._pfAvatarTapTimer = 0;
      if (this.data.pfOpen && !this.data.pfAvatar && !this._pfAvatarGotSinceTap) {
        this._pfAvatarFails = (this._pfAvatarFails || 0) + 1;
        if (this._pfAvatarFails >= 2) {
          this.setData({ pfTip: '选不了微信头像也没关系，直接写昵称出发' });
        }
      }
    }, 1600);
  },

  /**
   * 键盘处理：游戏页禁用默认「推起整页」（adjust-position=false，见 wxml），
   * 否则键盘收起后 canvas 常被留在推移位上，后续一切点击都落空。
   * 这里把输入框滚动到键盘上方可见位置，收起时复位。
   */
  onPfKeyboard(e) {
    const h = Number(e && e.detail && e.detail.height) || 0;
    try {
      if (h > 0) {
        wx.createSelectorQuery().select('.dusk-pf-card').boundingClientRect((rc) => {
          if (!rc) return;
          const bottomGap = (this._cssH || 667) - rc.bottom;
          if (bottomGap < h) {
            this.setData({ pfPadBottom: h - bottomGap + 24 });
          }
        }).exec();
      } else if (this.data.pfPadBottom) {
        this.setData({ pfPadBottom: 0 });
      }
    } catch (err) { /* 键盘处理失败不影响主流程 */ }
  },

  // 昵称必填（和欢迎页一致）；头像没选就沿用默认图。保存不会把人困在浮层里：
  // 网络慢 / 断网最多等 6 秒，到点先放人进游戏，资料留在本机并标记待同步。
  saveProfile() {
    if (this.data.pfSaving) return;
    this._pfTouched = true;
    const nickName = String(this.data.pfNick || '').trim();
    if (!nickName) {
      this.setData({ pfTip: '写个昵称吧' });
      return;
    }
    const avatarUrl = this.data.pfAvatar || '/assets/default-avatar.png';
    this.setData({ pfSaving: true, pfTip: '' });
    const gen = this._pageGen;
    let saved = null;
    try {
      saved = gp.saveLocalProfile({ nickName: nickName, avatarUrl: avatarUrl });
      gp.markLoggedIn();
      gp.markDirty();
    } catch (e) {
      this._pushErr('profile save', briefErr(e));
    }
    let done = false;
    let timer = 0;
    const settle = (tip) => {
      if (done) return;
      done = true;
      if (timer) { clearTimeout(timer); timer = 0; }
      if (gen !== this._pageGen) return;
      this._pauseGameForProfile(false); // 恢复渲染与游戏状态，别把人留在暂停里
      this.setData({ pfSaving: false, pfOpen: false });
      try { wx.showToast({ title: tip, icon: 'none' }); } catch (e) { /* ignore */ }
      // 里程榜身份立刻补上（内部静默失败，绝不影响游戏）
      try { rankApi.ensureIdentity(); } catch (e) { /* ignore */ }
    };
    const cap = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('profile push timeout')), 6000);
    });
    let push;
    try {
      push = Promise.resolve(gp.pushLocalProfile(saved || gp.getLocalProfile()));
    } catch (e) {
      push = Promise.reject(e);
    }
    Promise.race([push, cap])
      .then((latest) => {
        // 服务端回了正式头像地址（https）：替换掉本地临时路径（http://tmp/... / wxfile://... / 默认图）
        try {
          if (gen === this._pageGen && latest && latest.avatarUrl) {
            const cur = gp.getLocalProfile() || {};
            const permanent = /^https:\/\//.test(String(cur.avatarUrl || ''));
            if (!permanent && /^https:\/\//.test(String(latest.avatarUrl))) {
              gp.saveLocalProfile({ avatarUrl: latest.avatarUrl });
            }
          }
        } catch (e) { /* ignore */ }
        settle('已同步');
      })
      .catch(() => settle('已保存到本机'));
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
    if (this._qLog && this._qLog.length) {
      L.push('— 画布查询 —');
      this._qLog.slice(-6).forEach((x) => L.push('· ' + x));
    }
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
    if (this._settleT) { clearTimeout(this._settleT); this._settleT = 0; }
    if (this._rankBarT) { clearTimeout(this._rankBarT); this._rankBarT = 0; }
    this._lastRun = null;
    this._rankListRect = null;
    if (typeof this._qStop === 'function') {
      try { this._qStop(); } catch (e) { /* ignore */ }
      this._qStop = null;
    }
    this._cancelPending();
    if (typeof this._rankOff === 'function') {
      try { this._rankOff(); } catch (e) { /* ignore */ }
      this._rankOff = null;
    }
    this._app = null;
    this._driver = 'canvas';
    this._rafFired = 0;
    this._rafDispatch = 0;
    this._stalled = false;
    this._lastErrMsg = '';
    this.setData({
      failed: false, errorMsg: '', loading: true, warn: '',
      barShow: false, rankOpen: false, barPending: false, barRank: 0, barDelta: 0, barNewBest: false, barTotal: 0,
    });
    this.boot();
  },

  // ---------------------------------------------------------------- 里程榜
  // 铁律：排行榜是锦上添花，任何异常都不能影响游戏。
  // 所以这里所有对外调用都做了三重保护：try/catch 包同步、.then 里判页面代号、api 层本身失败返回 null。
  _hookRank() {
    const app = this._app;
    if (!app || !app.game || !app.game.events || typeof app.game.events.on !== 'function') return;
    try {
      const offOver = app.game.events.on('over', (r) => {
        // 事件在 game.update 的帧循环里同步触发，异常会被 app 记成 frame 错误 →
        // 所以先 try 住，再推迟到下一轮事件循环处理，绝不占用帧时间。
        // 注意：延后执行意味着异常**不再被外层的 try 接住**（定时器里抛出会变成游离异常），
        // 因此回调内部必须自带 try/catch。
        setTimeout(() => {
          try {
            this._onRunOver(r);
          } catch (e) {
            this._pushErr('rank over', briefErr(e));
          }
        }, 0);
      });
      const offState = app.game.events.on('state', (e) => {
        try {
          const to = e && e.to;
          if (to === 'run' || to === 'intro') this._resetRankUi();
        } catch (x) { /* ignore */ }
      });
      this._rankOff = () => {
        try { offOver && offOver(); } catch (e) { /* ignore */ }
        try { offState && offState(); } catch (e) { /* ignore */ }
      };
    } catch (e) {
      this._pushErr('rank hook', briefErr(e));
    }
    // 静默补身份：packageDusk 是资料门禁豁免页，从分享链接直接进来的人服务端可能没有昵称头像。
    // 失败不影响游戏（内部已 catch，返回 false）。
    try {
      rankApi.ensureIdentity();
    } catch (e) { /* ignore */ }
  },

  _onRunOver(result) {
    const r = result || {};
    const dist = Math.max(0, Math.floor(Number(r.dist) || 0));
    if (!dist) return; // 没跑出里程（例如连终点都没到），不打扰
    if (this._params && this._params.autoplay) return; // 演示模式：机器人跑的里程不进榜，也不弹结算
    const zone = String(r.zone || '');
    const hour = Number(r.hour) || 0;
    const light = Math.max(0, Math.floor(Number(r.light) || 0));
    const lit = Math.max(0, Math.floor(Number(r.lit) || 0));

    // 明信片分享要用的原始数据：分享时游戏必须仍在结算态，避免把上一局的数字带到标题页
    this._lastRun = { dist: dist, light: light, lit: lit, hour: hour, zone: zone, newBest: !!r.newBest, cause: String(r.cause || '') };

    this._rankBusy = false;
    // 先把文案、数字都备好，明信片稍等片刻再浮上来：留一拍给画布里的黄昏
    this.setData({
      barDist: dist,
      barRank: 0,
      barBest: 0,
      barDelta: 0,
      barNewBest: false,
      barPending: true,
      barTotal: 0,
      settleZone: ZONE_NAME[zone] || '山谷',
      settleHour: hourName(hour) + ' ' + hourClock(hour),
      settleMood: moodLine(dist),
      settleLine: ZONE_LINE[zone] || '风从草尖上走过',
      settleShareSub: '把 ' + dist + ' 米的暮色，寄给朋友',
      settleLight: light,
      settleLit: lit,
      settleNewBest: !!r.newBest,
    });

    const gen = this._pageGen;
    if (this._settleT) clearTimeout(this._settleT);
    this._settleT = setTimeout(() => {
      this._settleT = 0;
      if (gen !== this._pageGen) return;
      const g = this._app && this._app.game;
      if (!g || g.state !== 'over') return; // 已经又出发了，不补一张旧明信片
      this.setData({ barShow: true });
    }, 420);

    rankApi
      .submitScore({ dist: dist, cause: r.cause, lit: r.lit })
      .then((res) => {
        if (gen !== this._pageGen) return; // 页面已离开，丢弃
        if (this._rankBusy) return;
        if (!res) {
          // 提交失败：只保留里程，不显示名次（避免给出假名次）
          this.setData({ barPending: false });
          return;
        }
        this.setData({
          barPending: false,
          barRank: res.rank,
          barBest: res.best,
          barNewBest: res.isNewBest,
          barDelta: res.rankDelta,
          barTotal: res.total,
          settleNewBest: !!(res.isNewBest || this.data.settleNewBest),
        });
      })
      .catch(() => {
        if (gen === this._pageGen) this.setData({ barPending: false });
      });
  },

  /** 新一局开始：收起明信片与榜单 */
  _resetRankUi() {
    if (this._settleT) { clearTimeout(this._settleT); this._settleT = 0; }
    if (!this.data.barShow && !this.data.rankOpen) return;
    this.setData({ barShow: false, rankOpen: false, barPending: false });
  },

  /** 再走一程：直接让游戏开新局（与画布上「轻触再走一程」同一条路），并换一片山谷 */
  again() {
    const app = this._app;
    const game = app && app.game;
    if (!game || typeof game.again !== 'function' || game.state !== 'over') {
      this.setData({ barShow: false });
      return;
    }
    const gen = this._pageGen;
    const fire = () => {
      if (gen !== this._pageGen) return;
      try {
        game.again((Math.random() * 1e9) >>> 0);
        if (app.world && typeof app.world.snap === 'function') app.world.snap();
      } catch (e) {
        this._pushErr('again', briefErr(e));
      }
      this.setData({ barShow: false });
    };
    // 和画布上一样，结算满 0.9 秒后才接这次点击；不到就等一小会儿
    const wait = Math.max(0, 0.9 - (game.stateT || 0)) * 1000;
    if (wait > 30) setTimeout(fire, wait); else fire();
  },

  /** 分享时才算「这一程」：只在结算态、里程超过 20 米时带数字 */
  _shareRun() {
    const r = this._lastRun;
    const g = this._app && this._app.game;
    if (!r || !g || g.state !== 'over' || !(r.dist > 20)) return null;
    return r;
  },

  openRank() {
    if (!this.data.barShow) return;
    this.setData({ rankOpen: true, rankLoading: true, rankErr: '', rankList: [], rankMe: null, rankBarShow: false });
    const gen = this._pageGen;
    let p = null;
    try {
      p = rankApi.fetchRank(100);
    } catch (e) {
      // 拉榜这一层同步抛错（极少见）也不能让页面崩掉
      this.setData({ rankLoading: false, rankErr: '榜单暂时拉不到' });
      return;
    }
    // 榜单窗口的位置：拖动右侧滑条时，把手指的纵坐标换算成滚动距离
    setTimeout(() => {
      if (gen !== this._pageGen) return;
      try {
        wx.createSelectorQuery().in(this).select('.dusk-rank-list').boundingClientRect((rc) => {
          if (rc && rc.height > 0) this._rankListRect = { top: rc.top, height: rc.height };
        }).exec();
      } catch (e) { /* 量不到就只保留滑动，不影响读榜 */ }
    }, 60);

    p
      .then((res) => {
        if (gen !== this._pageGen) return;
        if (!res) {
          this.setData({ rankLoading: false, rankErr: '榜单暂时拉不到，网络好一点再看看' });
          return;
        }
        const meId = res.me ? res.me.id : 0;
        const list = (res.list || []).map((x) => this._decorate(x, meId));
        const thumbH = this._rankThumbH(list.length);
        // scroll-top 是数据驱动的：每次微调 0/1px，保证重开榜单时列表回到顶部
        const resetTop = this.data.rankScrollTop === 0 ? 1 : 0;
        this.setData({
          rankLoading: false,
          rankErr: '',
          rankList: list,
          rankMe: res.me ? this._decorate(res.me, meId) : null,
          rankTotal: res.total || 0,
          rankScrollTop: resetTop,
          rankBarShow: thumbH > 0,
          rankBarIdle: true,
          rankThumbH: thumbH,
          rankThumbTop: 0,
        });
      })
      .catch(() => {
        if (gen === this._pageGen) this.setData({ rankLoading: false, rankErr: '榜单暂时拉不到' });
      });
  },

  closeRank() {
    if (this._rankBarT) { clearTimeout(this._rankBarT); this._rankBarT = 0; }
    if (this.data.rankOpen) this.setData({ rankOpen: false });
  },

  /** 固定窗口 7 行（728rpx）：名单超过一屏才给滑条；滑块高度按比例缩 */
  _rankThumbH(n) {
    const content = n * 104;
    if (content <= 728) return 0;
    return Math.max(72, Math.round((728 * 728) / content));
  },

  _armRankBarIdle() {
    if (this._rankBarT) clearTimeout(this._rankBarT);
    this._rankBarT = setTimeout(() => {
      this._rankBarT = 0;
      if (this.data.rankBarShow && !this.data.rankBarIdle) this.setData({ rankBarIdle: true });
    }, 1000);
  },

  onRankScroll(e) {
    const n = (this.data.rankList || []).length;
    if (!n || !this.data.rankBarShow) return;
    const top = Math.max(0, Number(e && e.detail && e.detail.scrollTop) || 0);
    const k = (this._cssW || 375) / 750; // rpx -> px
    const maxPx = Math.max(1, (n * 104 - 728) * k);
    const ratio = Math.max(0, Math.min(1, top / maxPx));
    const thumbH = this.data.rankThumbH || 72;
    const thumbTop = Math.round(ratio * (728 - thumbH));
    const patch = {};
    if (thumbTop !== this.data.rankThumbTop) patch.rankThumbTop = thumbTop;
    if (this.data.rankBarIdle) patch.rankBarIdle = false;
    if (Object.keys(patch).length) this.setData(patch);
    this._armRankBarIdle();
  },

  /** 拖动 / 点按右侧滑条：把手指位置换算成列表滚动位置 */
  onRankBarTouch(e) {
    const n = (this.data.rankList || []).length;
    const rc = this._rankListRect;
    if (!n || !this.data.rankBarShow || !rc) return;
    const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
    if (!t) return;
    const y = typeof t.clientY === 'number' ? t.clientY : t.y;
    if (typeof y !== 'number') return;

    const k = (this._cssW || 375) / 750;
    const thumbH = this.data.rankThumbH || 72;
    const thumbPx = thumbH * k;
    const maxPx = Math.max(1, (n * 104 - 728) * k);
    const travel = Math.max(1, rc.height - thumbPx);
    const ratio = Math.max(0, Math.min(1, (y - rc.top - thumbPx / 2) / travel));
    const top = Math.round(ratio * maxPx);
    // scroll-top 由数据驱动：手指不动时要给一个不同的值，列表才会跟着走
    const nextTop = top === this.data.rankScrollTop ? Math.min(Math.round(maxPx), top + 1) : top;
    this.setData({
      rankScrollTop: nextTop,
      rankThumbTop: Math.round(ratio * (728 - thumbH)),
      rankBarIdle: false,
    });
    this._armRankBarIdle();
  },

  /** 补全展示字段：头像转绝对地址、无头像时用昵称首字占位 */
  _decorate(row, meId) {
    const r = row || {};
    let avatarUrl = '';
    try {
      avatarUrl = gp.absUrl(r.avatar || '');
    } catch (e) {
      avatarUrl = '';
    }
    const nickname = String(r.nickname || '').trim() || '旅人';
    const rank = Math.max(0, Math.floor(Number(r.rank) || 0));
    // 判断全部在 JS 里算好，模板只做三元取字符串：
    // WXML 属性里出现 < 和 === 在个别版本的基础库/编译器上会解析异常。
    return {
      id: r.id,
      rank: rank,
      nickname: nickname,
      dist: Math.max(0, Math.floor(Number(r.dist) || 0)),
      avatarUrl: avatarUrl,
      initial: nickname.slice(0, 1),
      top: rank > 0 && rank < 4,
      mine: !!(meId && r.id === meId),
    };
  },

  /** 遮罩层 catchtouchmove 用：阻止滚动穿透，不做任何事 */
  noop() {},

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
    if (this.data.pfOpen) return; // 留名浮层开着：触摸绝不喂给游戏（老机型 canvas 原生层点穿保护）
    const p = this._pt(e);
    if (!p || !this._pointer) return;
    this._pointer.down(p.id, p.x, p.y, p.t);
  },
  onTouchMove(e) {
    if (this.data.pfOpen) return;
    const p = this._pt(e);
    if (!p || !this._pointer) return;
    this._pointer.move(p.id, p.x, p.y, p.t);
  },
  onTouchEnd(e) {
    if (this.data.pfOpen) return;
    const p = this._pt(e);
    if (!p || !this._pointer) return;
    this._pointer.up(p.id, p.x, p.y, p.t);
  },
  onTouchCancel(e) {
    if (this.data.pfOpen) return;
    const p = this._pt(e);
    if (!p || !this._pointer) return;
    this._pointer.cancel(p.id, p.x, p.y, p.t);
  },

  onShareAppMessage() {
    const run = this._shareRun();
    if (!run) {
      return { title: '拾光点灯，天就跟着晚下来 · 一路向晚', path: '/packageDusk/pages/play/play?from=share' };
    }
    const hm = hourName(run.hour);
    let title;
    if (run.newBest) title = '今夜走得更远：' + run.dist + ' 米，点亮 ' + run.lit + ' 盏灯 · 一路向晚';
    else if (run.lit > 0) title = hm + '的山谷，我走了 ' + run.dist + ' 米，点亮 ' + run.lit + ' 盏灯 · 一路向晚';
    else title = hm + '的山谷，我走了 ' + run.dist + ' 米 · 一路向晚';
    return {
      title: title,
      path: '/packageDusk/pages/play/play?from=share&d=' + run.dist + '&l=' + run.lit,
    };
  },

  onShareTimeline() {
    const run = this._shareRun();
    if (!run) return { title: '拾光点灯，天就跟着晚下来 · 一路向晚', query: 'from=share' };
    return {
      title: '这一程的暮色：走了 ' + run.dist + ' 米，点亮 ' + run.lit + ' 盏灯 · 一路向晚',
      query: 'from=share&d=' + run.dist + '&l=' + run.lit,
    };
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
