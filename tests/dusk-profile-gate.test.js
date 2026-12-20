// 一路向晚 · 首次进入留名门禁测试
//
// 契约：画面渲染完、进入游戏之前，没有完整头像+昵称的人必须被浮层拦住；
// 没有「跳过」；网络再慢也不能把人困在浮层里；离开页面后迟到的回调不写状态。
//
// 运行：node tests/dusk-profile-gate.test.js

const assert = require('assert');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const GP_PATH = require.resolve(path.join(ROOT, 'utils', 'global-profile.js'));
const RANK_PATH = require.resolve(path.join(ROOT, 'utils', 'dusk-rank.js'));

// ---------------------------------------------------------------- 依赖桩
const gpMock = {
  profile: null,
  loggedOut: false,
  syncResult: null,
  pushImpl: null,
  calls: [],
  getLocalProfile() { return this.profile ? Object.assign({}, this.profile) : null; },
  isComplete(p) { return !!(p && p.nickName && p.avatarUrl); },
  isLoggedOut() { return this.loggedOut; },
  saveLocalProfile(patch) {
    this.calls.push(['saveLocal', patch]);
    this.profile = Object.assign({}, this.profile || {}, patch);
    return Object.assign({}, this.profile);
  },
  markLoggedIn() { this.calls.push(['markLoggedIn']); this.loggedOut = false; },
  markDirty() { this.calls.push(['markDirty']); },
  pushLocalProfile(p) {
    this.calls.push(['push', p && p.nickName]);
    if (typeof this.pushImpl === 'function') return this.pushImpl(p);
    return Promise.resolve({ nickName: p && p.nickName, avatarUrl: (p && p.avatarUrl) || '' });
  },
  syncFromServer() {
    this.calls.push(['sync']);
    return Promise.resolve(this.syncResult);
  },
  reset() {
    this.profile = null; this.loggedOut = false; this.syncResult = null; this.pushImpl = null; this.calls.length = 0;
  },
};
const rankMock = {
  identityCalls: 0,
  ensureIdentity() { this.identityCalls++; return Promise.resolve(true); },
  submitScore() { return Promise.resolve(null); },
  fetchRank() { return Promise.resolve(null); },
  nextSubmit: null, nextRank: null,
};

function inject(p, exports) {
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exports, children: [], paths: [] };
}
inject(GP_PATH, gpMock);
inject(RANK_PATH, rankMock);

let toasts = [];
const wxApi = {
  createSelectorQuery: () => ({ select() { return this; }, fields() { return this; }, in() { return this; }, exec() {} }),
  getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 2, safeArea: { top: 0, left: 0, right: 390, bottom: 844 } }),
  showToast: (o) => { toasts.push(o && o.title); },
  onError() {},
  onUnhandledRejection() {},
  request() {},
  vibrateShort() {},
};
global.wx = wxApi;

let cfg = null;
global.Page = (c) => { cfg = c; };
require(path.join(ROOT, 'packageDusk', 'pages', 'play', 'play.js'));
assert.ok(cfg, 'play.js 应通过 Page() 注册配置');

function makePage(params) {
  const page = Object.assign({}, cfg);
  page.data = JSON.parse(JSON.stringify(cfg.data));
  page.setData = function (patch, cb) {
    Object.assign(this.data, patch);
    if (typeof cb === 'function') cb();
  };
  page._pageGen = 1;
  page._pfAsked = false;
  page._pfTouched = false;
  page._params = params || {};
  page._pushErr = function (w, m) { this._errs = (this._errs || []).concat([w + ':' + m]); };
  return page;
}

/** 造一个带「游戏实例」桩的页面：验证浮层打开时暂停、关闭时恢复的完整契约 */
function makePageWithGame(params, gameState) {
  const page = makePage(params);
  const game = {
    state: gameState || 'title',
    pauseCalls: 0,
    resumeCalls: 0,
    pause() { if (this.state === 'run' || this.state === 'intro') { this._resumeTo = this.state; this.state = 'pause'; this.pauseCalls++; } },
    resume() { if (this.state === 'pause') { this.state = this._resumeTo || 'run'; this.resumeCalls++; } },
  };
  page._app = { game, stats: { frames: 1 } };
  page._canvas = { width: 100, height: 100, requestAnimationFrame: () => 1, cancelAnimationFrame: () => {} };
  page._lastFn = null;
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
  // ---------- A. 全新用户：画面画好后必须弹浮层
  {
    gpMock.reset();
    const page = makePage();
    page._maybeAskProfile();
    ok(page.data.pfOpen === true, 'A: 本地没有资料 → 弹浮层');
    ok(page.data.pfSaving === false, 'A: 初始不是保存中');
    ok(gpMock.calls.some((c) => c[0] === 'sync'), 'A: 同时后台问了一次服务端（换机自动带回）');
    ok(typeof page.skipProfile === 'undefined', 'A: 没有跳过入口（硬门禁）');
    // 再次调用不会重复弹 / 不重复请求
    const syncs = gpMock.calls.filter((c) => c[0] === 'sync').length;
    page._maybeAskProfile();
    ok(gpMock.calls.filter((c) => c[0] === 'sync').length === syncs, 'A: 每次进页面只问一次');
  }

  // ---------- B. 主动退出登录过的人，进游戏前同样要留名
  {
    gpMock.reset();
    gpMock.loggedOut = true;
    const page = makePage();
    page._maybeAskProfile();
    ok(page.data.pfOpen === true, 'B: 退出登录过也照样拦');
  }

  // ---------- C. 已有完整资料：不再打扰
  {
    gpMock.reset();
    gpMock.profile = { nickName: '阿岚', avatarUrl: 'https://hhxpoint.me/a.jpg' };
    const page = makePage();
    page._maybeAskProfile();
    ok(page.data.pfOpen === false, 'C: 资料完整 → 不弹');
    ok(!gpMock.calls.some((c) => c[0] === 'sync'), 'C: 不额外发同步请求');
  }

  // ---------- D. 资料半残（只有昵称）：照样弹，并把已有昵称预填
  {
    gpMock.reset();
    gpMock.profile = { nickName: '拾穗', avatarUrl: '' };
    const page = makePage();
    page._maybeAskProfile();
    ok(page.data.pfOpen === true, 'D: 缺头像 → 弹');
    ok(page.data.pfNick === '拾穗' && page.data.pfAvatar === '', 'D: 已有昵称预填，头像位留空', [page.data.pfNick, page.data.pfAvatar]);
  }

  // ---------- E. 调试/演示参数与失败页不拦
  {
    gpMock.reset();
    let page = makePage({ autoplay: '1' });
    page._maybeAskProfile();
    ok(page.data.pfOpen === false, 'E: autoplay 演示不拦');

    gpMock.reset();
    page = makePage({ start: '1' });
    page._maybeAskProfile();
    ok(page.data.pfOpen === false, 'E: start 调试自动开跑不拦');

    gpMock.reset();
    page = makePage();
    page.data.failed = true;
    page._maybeAskProfile();
    ok(page.data.pfOpen === false, 'E: 画面失败页不弹（只有重试）');
  }

  // ---------- F. 源文件层面：没有跳过入口
  {
    const wxml = fs.readFileSync(path.join(ROOT, 'packageDusk', 'pages', 'play', 'play.wxml'), 'utf8');
    const wxss = fs.readFileSync(path.join(ROOT, 'packageDusk', 'pages', 'play', 'play.wxss'), 'utf8');
    ok(wxml.indexOf('skipProfile') < 0 && wxml.indexOf('稍后再说') < 0, 'F: WXML 没有跳过按钮');
    ok(wxss.indexOf('dusk-pf-later') < 0, 'F: WXSS 没有残留跳过样式');
    ok(wxml.indexOf('open-type="chooseAvatar"') >= 0 && wxml.indexOf('type="nickname"') >= 0, 'F: 提供微信头像选择 + 微信昵称输入');
    // 1.64.6：全拦 catchtouchstart/end 会干扰原生组件（头像面板/键盘），只保留 catchtouchmove 防穿透
    ok(wxml.indexOf('catchtouchmove="noop"') >= 0, 'F: 浮层保留 catchtouchmove 防滚动穿透');
    ok(wxml.indexOf('catchtouchstart="noop"') < 0, 'F: 浮层不再全拦 touchstart（原生组件点击失灵的主嫌之一）');
    ok(wxml.indexOf('bindtap="onPfAvatarTap"') >= 0, 'F: 头像按钮带 tap 兜底（点了没反应有退路提示）');
    ok(wxml.indexOf('adjust-position="{{false}}"') >= 0, 'F: 输入框禁用整页上推（键盘收起后 canvas 不复位的问题）');
    ok(wxml.indexOf('bindnicknamereview') >= 0, 'F: 昵称安全审核回调已接（不过审有提示）');
  }

  // ---------- G. 不写昵称保存不了
  {
    gpMock.reset();
    const page = makePage();
    page._maybeAskProfile();
    page.setData({ pfNick: '   ' });
    page.saveProfile();
    ok(page.data.pfTip === '写个昵称吧', 'G: 空昵称给出提示', page.data.pfTip);
    ok(page.data.pfOpen === true && page.data.pfSaving === false, 'G: 浮层不关、不进入保存态');
    ok(!gpMock.calls.some((c) => c[0] === 'saveLocal' || c[0] === 'push'), 'G: 没有写本地、没有上传');
  }

  // ---------- H. 正常保存：头像没选走默认图，资料走全局链路，保存后放行
  {
    gpMock.reset();
    toasts = [];
    rankMock.identityCalls = 0;
    const page = makePage();
    page._maybeAskProfile();
    page.onPfNick({ detail: { value: '  晚舟  ' } });
    ok(page.data.pfNick === '  晚舟  ', 'H: 输入时原样保留（不 trim，防光标跳）');
    page.saveProfile();
    ok(page.data.pfOpen === true && page.data.pfSaving === true, 'H: 保存中保持浮层（防连点 / 防偷跑）');
    await tick();
    ok(page.data.pfOpen === false && page.data.pfSaving === false, 'H: 保存完成 → 收起浮层，可以出发');
    const save = gpMock.calls.find((c) => c[0] === 'saveLocal');
    ok(save && save[1].nickName === '晚舟', 'H: 昵称保存前收口去空白', save && save[1]);
    ok(save && save[1].avatarUrl === '/assets/default-avatar.png', 'H: 没选头像用默认图（与欢迎页一致）', save && save[1].avatarUrl);
    const order = gpMock.calls.map((c) => c[0]);
    ok(order.indexOf('markLoggedIn') > order.indexOf('saveLocal') && order.indexOf('markDirty') > order.indexOf('saveLocal') && order.indexOf('push') > order.indexOf('markDirty'), 'H: saveLocal → markLoggedIn → markDirty → push', order);
    ok(rankMock.identityCalls >= 1, 'H: 同步点亮里程榜身份');
    ok(toasts[toasts.length - 1] === '已同步', 'H: 提示已同步', toasts);
  }

  // ---------- I. 选了微信临时头像：成功后回填服务端正式地址
  {
    gpMock.reset();
    toasts = [];
    gpMock.pushImpl = () => Promise.resolve({ nickName: '夜行', avatarUrl: 'https://hhxpoint.me/couple-api/files/avatars/u9.jpg' });
    const page = makePage();
    page._maybeAskProfile();
    page.onPfAvatar({ detail: { avatarUrl: 'http://tmp/abc.jpg' } });
    ok(page.data.pfAvatar === 'http://tmp/abc.jpg', 'I: 选中微信头像后立即显示');
    page.onPfNick({ detail: { value: '夜行' } });
    page.saveProfile();
    await tick();
    ok(page.data.pfOpen === false, 'I: 保存完成放行');
    ok(gpMock.profile.avatarUrl === 'https://hhxpoint.me/couple-api/files/avatars/u9.jpg', 'I: 本地临时路径回填为正式地址', gpMock.profile.avatarUrl);
  }

  // ---------- J. 断网 / 上传失败：资料留本机，照样放人进游戏
  {
    gpMock.reset();
    toasts = [];
    gpMock.pushImpl = () => Promise.reject(new Error('offline'));
    const page = makePage();
    page._maybeAskProfile();
    page.onPfNick({ detail: { value: '苔痕' } });
    page.saveProfile();
    await tick();
    ok(page.data.pfOpen === false, 'J: 断网也放行进游戏');
    ok(gpMock.profile && gpMock.profile.nickName === '苔痕', 'J: 资料已存本机');
    ok(toasts[toasts.length - 1] === '已保存到本机', 'J: 明确提示只存了本机', toasts);
  }

  // ---------- K. 上传挂住（弱网）：最多等 6 秒，到点放行
  {
    gpMock.reset();
    toasts = [];
    gpMock.pushImpl = () => new Promise(() => {}); // 永不返回
    const page = makePage();
    page._maybeAskProfile();
    page.onPfNick({ detail: { value: '溪边' } });
    page.saveProfile();
    await tick(300);
    ok(page.data.pfOpen === true && page.data.pfSaving === true, 'K: 挂住时先处于保存中');
    await tick(6000);
    ok(page.data.pfOpen === false && page.data.pfSaving === false, 'K: 6 秒超时后照样放行，不把人困在浮层');
    ok(toasts[toasts.length - 1] === '已保存到本机', 'K: 超时提示已存本机', toasts);
  }

  // ---------- L. 换机 / 重装：服务端已有完整资料 → 自动收起，不用重填
  {
    gpMock.reset();
    let resolveSync = null;
    gpMock.syncResult = new Promise((r) => { resolveSync = r; });
    const page = makePage();
    page._maybeAskProfile();
    ok(page.data.pfOpen === true, 'L: 先弹（等本地和服务端都确认没有）');
    resolveSync({ nickName: '山雀', avatarUrl: 'https://hhxpoint.me/b.jpg' });
    await tick();
    ok(page.data.pfOpen === false, 'L: 服务端有资料 → 自动收起');
    ok(page.data.pfNick === '山雀' && page.data.pfAvatar === 'https://hhxpoint.me/b.jpg', 'L: 顺带回填头像昵称');

    // 用户已经动手填了，服务端迟到的资料不能把浮层收掉
    gpMock.reset();
    resolveSync = null;
    gpMock.syncResult = new Promise((r) => { resolveSync = r; });
    const page2 = makePage();
    page2._maybeAskProfile();
    page2.onPfNick({ detail: { value: '我自己写的' } });
    resolveSync({ nickName: '旧昵称', avatarUrl: 'https://hhxpoint.me/old.jpg' });
    await tick();
    ok(page2.data.pfOpen === true && page2.data.pfNick === '我自己写的', 'L: 已动过浮层不再被静默收掉', page2.data.pfNick);
  }

  // ---------- M. 回调迟到：离开页面后不写状态
  {
    gpMock.reset();
    let resolvePush = null;
    gpMock.pushImpl = () => new Promise((r) => { resolvePush = r; });
    const page = makePage();
    page._maybeAskProfile();
    page.onPfNick({ detail: { value: '归鸟' } });
    page.saveProfile();
    await tick();
    page._pageGen++; // 模拟 onUnload
    resolvePush({ nickName: '归鸟', avatarUrl: '' });
    await tick(60);
    ok(page.data.pfOpen === true && page.data.pfSaving === true, 'M: 离页后的迟到回调不改页面状态', [page.data.pfOpen, page.data.pfSaving]);
  }

  // ---------- N. 浮层打开 → 挂起渲染，保存完成 → 恢复（1.64.6 主修契约）
  {
    gpMock.reset();
    toasts = [];
    const page = makePageWithGame({}, 'title');
    page._maybeAskProfile();
    ok(page.data.pfOpen === true, 'N: 浮层打开');
    ok(page._pfPaused === true, 'N: 浮层打开即挂起帧循环（点头像没反应的主修）');
    ok(page._app.game.pauseCalls === 0, 'N: title 态不需要压状态机（等待点击本就无害）');
    // 挂起期间 _schedule 不派发，标记待恢复
    page._lastFn = function stub() {};
    const id = page._schedule(function stub2() {});
    ok(id === 0 && page._pfResumeNeeded === true, 'N: 挂起期间 _schedule 不派发并标记待恢复');
    page.onPfNick({ detail: { value: '晚灯' } });
    page.saveProfile();
    await tick();
    ok(page.data.pfOpen === false, 'N: 保存完成浮层收起');
    ok(page._pfPaused === false, 'N: 帧门闩解除');
    ok(page._pfResumeNeeded === false && typeof page._lastFn === 'function', 'N: 恢复标记清零（渲染循环已重新点火）');
  }

  // ---------- O. 游戏进行中被拦（run 态）：压 pause，保存后 resume 回 run
  {
    gpMock.reset();
    const page = makePageWithGame({}, 'run');
    page._maybeAskProfile();
    ok(page.data.pfOpen === true && page._pfPaused === true, 'O: run 中被拦，渲染挂起');
    ok(page._app.game.state === 'pause' && page._pfPausedByGate === true, 'O: 状态机被压进 pause 且标记是门禁压的');
    page.onPfNick({ detail: { value: '山谷' } });
    page.saveProfile();
    await tick();
    ok(page._app.game.state === 'run' && page._pfPausedByGate === false, 'O: 保存后状态机 resume 回 run，标记清零');
    ok(page._pfPaused === false, 'O: 帧门闩解除');
  }

  // ---------- P. 服务端带回自动收起：同样要解除挂起（不能把人留在静帧里）
  {
    gpMock.reset();
    let resolveSync = null;
    gpMock.syncResult = new Promise((r) => { resolveSync = r; });
    const page = makePageWithGame({}, 'run');
    page._maybeAskProfile();
    ok(page._pfPaused === true, 'P: 浮层先挂起');
    resolveSync({ nickName: '山雀', avatarUrl: 'https://hhxpoint.me/b.jpg' });
    await tick();
    ok(page.data.pfOpen === false, 'P: 服务端带回收起浮层');
    ok(page._pfPaused === false, 'P: 挂起同步解除');
    ok(page._app.game.state === 'run', 'P: 状态机 resume 回 run');
  }

  // ---------- Q. 隐私预检：需要授权时拉起官方弹窗，拒绝给提示不拦流程
  {
    gpMock.reset();
    let privacyChecks = 0;
    let requireCalls = 0;
    let deny = null;
    wxApi.getPrivacySetting = (o) => { privacyChecks++; o.success && o.success({ needAuthorization: true }); };
    wxApi.requirePrivacyAuthorize = (o) => { requireCalls++; deny = o.fail; };
    const page = makePage();
    page._maybeAskProfile();
    await tick();
    ok(privacyChecks === 1, 'Q: 浮层弹出时做了一次隐私预检');
    ok(requireCalls === 1, 'Q: 需要授权时拉起官方隐私弹窗');
    ok(typeof deny === 'function', 'Q: 拒绝分支可触发');
    deny({ errMsg: 'requirePrivacyAuthorize:fail deny' });
    await tick();
    ok(page.data.pfTip.indexOf('隐私') >= 0, 'Q: 拒绝后浮层里给出明确提示', page.data.pfTip);
    ok(page.data.pfOpen === true, 'Q: 拒绝隐私不把人拦死（还能手写昵称）');

    // 已授权：不打扰
    gpMock.reset();
    wxApi.getPrivacySetting = (o) => o.success && o.success({ needAuthorization: false });
    const page2 = makePage();
    page2._maybeAskProfile();
    await tick();
    ok(page2.data.pfOpen === true, 'Q: 已授权时浮层正常弹出');
    delete wxApi.getPrivacySetting;
    delete wxApi.requirePrivacyAuthorize;
  }

  // ---------- R. 老基础库没有隐私 API：一切照旧
  {
    gpMock.reset();
    const page = makePage();
    page._maybeAskProfile();
    await tick();
    ok(page.data.pfOpen === true, 'R: 无隐私 API 时浮层照常弹出');
    ok(!page._errs || !page._errs.some((x) => x.indexOf('privacy') >= 0), 'R: 不产生隐私相关错误');
  }

  // ---------- S. 头像 tap 了但面板没出：两次后退路提示，不再让用户干等
  {
    gpMock.reset();
    const page = makePage();
    page._maybeAskProfile();
    page.onPfAvatarTap();
    await tick(1700);
    ok(page.data.pfTip === '', 'S: 第一次没反应只记录，不打扰');
    page.onPfAvatarTap();
    await tick(1700);
    ok(String(page.data.pfTip).indexOf('昵称') >= 0, 'S: 两次没反应后退路提示出现', page.data.pfTip);
    // 拿到头像后计时兜底不误报
    gpMock.reset();
    const page2 = makePage();
    page2._maybeAskProfile();
    page2.onPfAvatarTap();
    page2.onPfAvatar({ detail: { avatarUrl: 'http://tmp/ok.jpg' } });
    await tick(1700);
    ok(page2.data.pfAvatar === 'http://tmp/ok.jpg' && page2.data.pfTip === '', 'S: 正常选到头像不误报', page2.data.pfTip);
  }

  // ---------- T. 浮层开着时触摸不喂给游戏（老机型原生层点穿保护）
  {
    gpMock.reset();
    const page = makePage();
    page._maybeAskProfile();
    const down = [];
    page._pointer = { down: () => down.push(1), move: () => {}, up: () => {}, cancel: () => {} };
    page.onTouchStart({ touches: [{ identifier: 1, x: 1, y: 1 }] });
    ok(down.length === 0, 'T: pfOpen 时 touchstart 不转发给游戏');
    page.setData({ pfOpen: false });
    page.onTouchStart({ touches: [{ identifier: 1, x: 1, y: 1 }] });
    ok(down.length === 1, 'T: 浮层关闭后触摸恢复转发');
  }

  // ---------- U. 键盘让位：弹出时算高度，收起复位
  {
    gpMock.reset();
    const page = makePage();
    page._maybeAskProfile();
    page._cssH = 667;
    page.onPfKeyboard({ detail: { height: 300 } });
    await tick();
    ok(page.data.pfPadBottom === 0 || page.data.pfPadBottom > 0, 'U: 键盘事件不抛错（选择器桩拿不到 rect 时保持 0）');
    page.setData({ pfPadBottom: 120 });
    page.onPfKeyboard({ detail: { height: 0 } });
    await tick();
    ok(page.data.pfPadBottom === 0, 'U: 键盘收起复位让位高度');
  }

  console.log(process.exitCode ? '\nRESULT: FAILED' : `\nRESULT: ALL PASS (${n} 项)`);
})();
