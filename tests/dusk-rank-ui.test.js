// 一路向晚 · 里程榜 UI 契约测试
//
// 验证「跑完 → 结算条 → 半屏榜单」这条链路在各种现实情况下都正确，
// 尤其是：排行榜任何失败都不能影响游戏（不能抛进帧循环、不能给出假名次）。
//
// 运行：node tests/dusk-rank-ui.test.js

const assert = require('assert');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const GP_PATH = require.resolve(path.join(ROOT, 'utils', 'global-profile.js'));
const RANK_PATH = require.resolve(path.join(ROOT, 'utils', 'dusk-rank.js'));

// ---------------------------------------------------------------- 依赖桩
// 用 require.cache 注入，保证 play.js 拿到的是可控实现，而不是真的发请求
const gpMock = {
  absUrl(u) {
    const s = String(u || '');
    if (!s) return '';
    if (/^https?:\/\//.test(s)) return s;
    return s.charAt(0) === '/' ? 'https://hhxpoint.me' + s : s;
  },
};
const rankMock = {
  nextSubmit: null,
  nextRank: null,
  submitCalls: [],
  rankCalls: 0,
  identityCalls: 0,
  submitScore(run) {
    this.submitCalls.push(run);
    const v = this.nextSubmit;
    if (v instanceof Error) throw v; // 模拟同步抛错
    return Promise.resolve(v);
  },
  fetchRank(limit) {
    this.rankCalls++;
    this.lastLimit = limit;
    return Promise.resolve(this.nextRank);
  },
  ensureIdentity() {
    this.identityCalls++;
    return Promise.resolve(true);
  },
};

function inject(p, exports) {
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exports, children: [], paths: [] };
}
inject(GP_PATH, gpMock);
inject(RANK_PATH, rankMock);

// ---------------------------------------------------------------- wx / Page 桩
global.wx = {
  createSelectorQuery: () => ({ select() { return this; }, fields() { return this; }, in() { return this; }, exec() {} }),
  getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 2, safeArea: { top: 0, left: 0, right: 390, bottom: 844 } }),
  onError() {},
  onUnhandledRejection() {},
  request() {},
  vibrateShort() {},
};

let cfg = null;
global.Page = (c) => { cfg = c; };
require(path.join(ROOT, 'packageDusk', 'pages', 'play', 'play.js'));
assert.ok(cfg, 'play.js 应通过 Page() 注册配置');

// 与引擎里 Emitter 行为一致的桩：on 返回解绑函数
function makeEvents() {
  const map = new Map();
  return {
    on(type, fn) {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
      return () => {
        const list = map.get(type) || [];
        const i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
      };
    },
    emit(type, payload) {
      const list = map.get(type);
      if (list) for (let i = 0; i < list.length; i++) list[i](payload, type);
    },
    count(type) { return (map.get(type) || []).length; },
  };
}

function makePage() {
  const page = Object.assign({}, cfg);
  page.data = JSON.parse(JSON.stringify(cfg.data));
  page.setData = function (patch, cb) {
    Object.assign(this.data, patch);
    if (typeof cb === 'function') cb();
  };
  page._pageGen = 1;
  page._pushErr = function (w, m) { this._errs = (this._errs || []).concat([w + ':' + m]); };
  const events = makeEvents();
  page._app = { game: { events } };
  page._events = events;
  return page;
}

const tick = (ms) => new Promise((r) => setTimeout(r, ms || 25));

let n = 0;
function ok(cond, label, extra) {
  n++;
  console.log((cond ? '  PASS  ' : '  FAIL  ') + label + (extra === undefined ? '' : '  ->  ' + JSON.stringify(extra)));
  if (!cond) process.exitCode = 1;
}

(async () => {
  // ---------- A. 正常跑完：结算条先出里程，再补名次
  {
    // 用一个「挂住的」提交，才能观察到「统计中」这个中间态
    let resolveSubmit = null;
    rankMock.nextSubmit = new Promise((r) => { resolveSubmit = r; });
    const page = makePage();
    page._hookRank();
    ok(page._events.count('over') === 1, 'A: 订阅了 over 事件');
    ok(rankMock.identityCalls >= 1, 'A: 进游戏时静默补了一次身份');

    page._events.emit('over', { dist: 1240, lit: 7, cause: 'night', newBest: true });
    await tick(); // 结算条在下一轮事件循环出现（不占用帧时间）
    ok(page.data.barShow === true && page.data.barDist === 1240, 'A: 一死就出结算条带里程', { barDist: page.data.barDist });
    ok(page.data.barPending === true && page.data.barRank === 0, 'A: 名次未回前显示统计中');

    resolveSubmit({ best: 1240, isNewBest: true, rank: 12, total: 88, prevBest: 900, prevRank: 15, rankDelta: 3 });
    await tick();
    ok(page.data.barPending === false, 'A: 提交返回后结束统计中');
    ok(page.data.barRank === 12, 'A: 名次正确', page.data.barRank);
    ok(page.data.barNewBest === true, 'A: 标记新纪录');
    ok(page.data.barDelta === 3, 'A: 名次前进数正确', page.data.barDelta);
    ok(rankMock.submitCalls.length === 1 && rankMock.submitCalls[0].dist === 1240, 'A: 提交的里程正确');
  }

  // ---------- B. 断网：只显示里程，不给假名次
  {
    rankMock.nextSubmit = null;
    rankMock.submitCalls.length = 0;
    const page = makePage();
    page._hookRank();
    page._events.emit('over', { dist: 360 });
    await tick();
    ok(page.data.barShow === true && page.data.barDist === 360, 'B: 断网仍显示本轮里程');
    ok(page.data.barPending === false, 'B: 不再显示统计中');
    ok(page.data.barRank === 0, 'B: 断网不编造名次', page.data.barRank);
  }

  // ---------- C. 再来一局：结算条与榜单自动收起
  {
    rankMock.nextSubmit = { best: 500, isNewBest: false, rank: 30, total: 88, prevBest: 500, prevRank: 30, rankDelta: 0 };
    const page = makePage();
    page._hookRank();
    page._events.emit('over', { dist: 120 });
    await tick();
    page.data.rankOpen = true;
    page._events.emit('state', { from: 'over', to: 'run' });
    ok(page.data.barShow === false, 'C: 新一局收起结算条');
    ok(page.data.rankOpen === false, 'C: 新一局收起榜单');
  }

  // ---------- D. 打开榜单：头像转绝对地址、无头像用首字、我的名次独立可见
  {
    rankMock.nextSubmit = null;
    rankMock.nextRank = {
      total: 3,
      me: { id: 9, rank: 2, nickname: '我自己', avatar: '', dist: 980 },
      list: [
        { id: 1, rank: 1, nickname: '夜行', avatar: '/couple-api/files/avatars/u1_ab.jpg', dist: 1500 },
        { id: 9, rank: 2, nickname: '我自己', avatar: '', dist: 980 },
        { id: 5, rank: 3, nickname: '', avatar: 'https://thirdwx.qlogo.cn/x.jpg', dist: 700 },
      ],
    };
    const page = makePage();
    page._hookRank();
    page._events.emit('over', { dist: 980 });
    await tick();
    page.openRank();
    ok(page.data.rankOpen === true, 'D: 榜单打开');
    ok(page.data.rankLoading === true, 'D: 先进入加载态');
    await tick();
    ok(page.data.rankLoading === false, 'D: 加载结束');
    ok(page.data.rankTotal === 3, 'D: 总人数正确', page.data.rankTotal);
    ok(page.data.rankList.length === 3, 'D: 列表条数正确');
    ok(page.data.rankList[0].avatarUrl === 'https://hhxpoint.me/couple-api/files/avatars/u1_ab.jpg', 'D: 相对头像补成绝对地址', page.data.rankList[0].avatarUrl);
    ok(page.data.rankList[2].avatarUrl === 'https://thirdwx.qlogo.cn/x.jpg', 'D: 外链头像原样保留');
    ok(page.data.rankList[2].nickname === '旅人' && page.data.rankList[2].initial === '旅', 'D: 空昵称有兜底', page.data.rankList[2].nickname);
    ok(page.data.rankMe && page.data.rankMe.rank === 2, 'D: 我的名次可见', page.data.rankMe && page.data.rankMe.rank);
    ok(page.data.rankMe.initial === '我', 'D: 我的无头像用首字占位', page.data.rankMe.initial);
    ok(rankMock.lastLimit === 50, 'D: 默认拉 50 条', rankMock.lastLimit);
    page.closeRank();
    ok(page.data.rankOpen === false, 'D: 收起榜单');
  }

  // ---------- E. 拉榜失败：明确提示，不白屏
  {
    rankMock.nextRank = null;
    const page = makePage();
    page._hookRank();
    page._events.emit('over', { dist: 200 });
    await tick();
    page.openRank();
    await tick();
    ok(page.data.rankLoading === false, 'E: 失败后退出加载态');
    ok(!!page.data.rankErr, 'E: 给出可读提示', page.data.rankErr);
    ok(Array.isArray(page.data.rankList) && page.data.rankList.length === 0, 'E: 列表不残留旧数据');
  }

  // ---------- F. 极端：提交层同步抛错，也不能冒泡进帧循环
  {
    rankMock.nextSubmit = new Error('boom');
    const page = makePage();
    page._hookRank();
    let thrown = null;
    try {
      // 通过事件发射模拟引擎内部：若这里抛错，会被 app 记成 frame 错误并显示「画面异常」
      page._events.emit('over', { dist: 300 });
    } catch (e) {
      thrown = e;
    }
    ok(thrown === null, 'F: over 事件处理不向上抛错');
    await tick();
    ok(true, 'F: 进程存活');
  }

  // ---------- G. 里程为 0 不打扰（连终点都没到）
  {
    const page = makePage();
    page._hookRank();
    page._events.emit('over', { dist: 0 });
    await tick();
    ok(page.data.barShow === false, 'G: 0 里程不出结算条');
  }

  // ---------- H. 页面离开后迟到的回调不写状态
  {
    let resolveSubmit = null;
    rankMock.nextSubmit = new Promise((r) => { resolveSubmit = r; });
    const page = makePage();
    page._hookRank();
    page._events.emit('over', { dist: 100 });
    await tick(); // 结算条已出，提交仍在途中
    page._pageGen++; // 模拟 onUnload（离开页面）
    resolveSubmit({ best: 100, isNewBest: true, rank: 1, total: 1, prevRank: 0, rankDelta: 0 });
    await tick(60);
    ok(page.data.barRank === 0, 'H: 离开页面后丢弃迟到结果', page.data.barRank);
  }

  console.log(process.exitCode ? '\nRESULT: FAILED' : `\nRESULT: ALL PASS (${n} 项)`);
})();
