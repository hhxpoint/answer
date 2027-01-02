// 一路向晚 / 共用资料弹层 · 软提示契约测试（自 1.66.0 起）
// 契约：
//   1. 本地已有完整头像+昵称（例如刚在蟹蟹你填过）→ 一路向晚绝不弹；
//   2. 弹了也必须可跳过/可右上角关闭，立刻恢复帧循环和游戏状态；
//   3. 保存走 gp.saveProfile 本地立即生效并马上关浮层，不等服务器、不锁人；
//   4. 切后台（onHide）自动关掉浮层并恢复帧循环，不把游戏卡在暂停里。
const assert = require('assert');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const GP_PATH = require.resolve(path.join(ROOT, 'utils', 'global-profile.js'));
const RANK_PATH = require.resolve(path.join(ROOT, 'utils', 'dusk-rank.js'));

const gpMock = {
  profile: null,
  saveCalls: [],
  getLocalProfile() { return this.profile ? Object.assign({}, this.profile) : null; },
  isComplete(p) { return !!(p && p.nickName && p.avatarUrl); },
  subscribe() { return function () {}; },
  markLoggedIn() {},
  markDirty() {},
  syncFromServer() { return Promise.resolve(null); },
  pushLocalProfile() { return Promise.resolve(this.profile); },
  saveProfile(input) {
    this.saveCalls.push(input);
    this.profile = Object.assign({}, this.profile || {}, input);
    return { local: Object.assign({}, this.profile), sync: Promise.resolve(this.profile) };
  },
};
const rankMock = { identityCalls: 0, ensureIdentity() { this.identityCalls++; return Promise.resolve(true); } };
function inject(p, exports) { require.cache[p] = { id: p, filename: p, loaded: true, exports, children: [], paths: [] }; }
inject(GP_PATH, gpMock);
inject(RANK_PATH, rankMock);

const wxApi = {
  createSelectorQuery: () => ({ select() { return this; }, fields() { return this; }, in() { return this; }, exec() {} }),
  getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 2 }),
  showToast() {},
  onError() {},
  onUnhandledRejection() {},
};
global.wx = wxApi;
let cfg = null;
global.Page = (c) => { cfg = c; };
require(path.join(ROOT, 'packageDusk/pages/play/play.js'));
assert.ok(cfg, 'Dusk play.js 应注册');

function makePage() {
  const p = Object.assign({}, cfg);
  p.data = JSON.parse(JSON.stringify(cfg.data));
  p.setData = function (patch, cb) { Object.assign(this.data, patch); if (typeof cb === 'function') cb(); };
  p._pageGen = 1;
  p._pfPaused = false;
  p._pfResumeNeeded = false;
  p._pfPausedByGate = false;
  p._app = {
    game: {
      state: 'title',
      pauseCalls: 0,
      resumeCalls: 0,
      pause() { this.pauseCalls++; this.state = 'pause'; },
      resume() { this.resumeCalls++; this.state = 'run'; },
    },
  };
  p._schedule = () => 1; // 不真起 RAF
  return p;
}

// 组件方法测试 harness（把 Component 配置实例化）
let compCfg = null;
global.Component = (c) => { compCfg = c; };
require(path.join(ROOT, 'components/profile-sheet/profile-sheet.js'));
global.Component = undefined;
assert.ok(compCfg, 'profile-sheet 应注册 Component');

function makeSheet(events, profileSeed) {
  gpMock.profile = profileSeed || null;
  const s = {
    data: Object.assign({}, compCfg.data, {
      open: true, theme: 'warm', autoCloseServer: false,
      skipText: '先逛逛，稍后再填', saveText: '保存', title: 't', subtitle: 's',
      eyebrow: '', nickName: '', avatarUrl: '', tip: '', shown: false, saving: false, padBottom: 0,
    }),
    _isOpen: false,
    setData(p) { Object.assign(this.data, p); },
    triggerEvent(name, detail) { events.push([name, detail]); },
  };
  Object.keys(compCfg.methods).forEach(k => { s[k] = compCfg.methods[k].bind(s); });
  return s;
}

let passed = 0;
function ok(name, cond) {
  assert.ok(cond, name);
  passed++;
  console.log('PASS ' + name);
}

// 1) 已有完整资料（跨游戏已填过）→ 不弹
const p1 = makePage();
gpMock.profile = { nickName: '小蟹', avatarUrl: 'https://hhxpoint.me/a.png' };
p1._maybeAskProfile();
ok('已在蟹蟹你/个人页填过 → 一路向晚不再弹', p1.data.pfOpen === false);

// 2) 无资料 → 弹，但暂停循环且可跳过恢复
gpMock.profile = null;
const p2 = makePage();
p2._maybeAskProfile();
ok('无资料首次进入 → 弹软提示且挂起渲染', p2.data.pfOpen === true && p2._pfPaused === true);
p2.onPfSheetClose({ detail: { reason: 'skip' } });
ok('跳过 → 立即关弹层且恢复帧循环', p2.data.pfOpen === false && p2._pfPaused === false);

// 3) 跑动中被浮层暂停 → 关闭后恢复状态机
const p3 = makePage();
p3._app.game.state = 'run';
p3._pauseGameForProfile(true);
ok('浮层打开把 run 压入 pause', p3._app.game.state === 'pause' && p3._pfPausedByGate === true);
p3._pauseGameForProfile(false);
ok('关闭浮层自动 resume 回 run', p3._app.game.state === 'run' && p3._pfPausedByGate === false);

// 4) 组件保存：本地立即写、立即发 close + saved，不等后台 push
const ev = [];
const sheet = makeSheet(ev, null);
sheet._applyOpen(true, true);
sheet.setData({ nickName: '  阿晚  ', avatarUrl: 'http://tmp/abc.jpg' });
sheet.onSave();
ok('组件保存立即 trim 昵称并写全局资料', gpMock.saveCalls.length === 1 && gpMock.saveCalls[0].nickName === '阿晚' && gpMock.profile.avatarUrl === 'http://tmp/abc.jpg');
ok('组件保存立即关闭浮层并广播 close/saved', sheet.data.shown === false && ev.some(e => e[0] === 'close' && e[1].reason === 'save') && ev.some(e => e[0] === 'saved'));

// 5) 空昵称保存不崩，给出提示且保留跳过出口
const ev2 = [];
const sheet2 = makeSheet(ev2, null);
sheet2._applyOpen(true, true);
sheet2.setData({ nickName: '   ' });
sheet2.onSave();
ok('空昵称点保存只提示不保存、仍可跳过', gpMock.saveCalls.length === 1 && sheet2.data.tip.length > 0 && sheet2.data.shown === true);
sheet2.onSkip();
ok('跳过按钮立即关弹层并触发 skip 事件', sheet2.data.shown === false && ev2.some(e => e[0] === 'skip'));

// 6) Dusk 保存回调立即关弹层 + 触发 ensureIdentity 推身份
const p4 = makePage();
p4.data.pfOpen = true;
p4.data.pfAvatar = '';
p4.data.pfNick = '';
gpMock.profile = { nickName: '阿晚', avatarUrl: 'https://hhxpoint.me/u.png' };
const beforeId = rankMock.identityCalls;
p4.onPfSheetSaved({ detail: { profile: gpMock.profile } });
ok('Dusk 收到 saved 后关浮层、刷新本地头像昵称并同步榜身份',
  p4.data.pfOpen === false && p4.data.pfNick === '阿晚' && p4.data.pfAvatar === 'https://hhxpoint.me/u.png' && rankMock.identityCalls > beforeId);

// 7) 切后台自动关弹层恢复渲染，绝不卡暂停
const p5 = makePage();
p5.data.pfOpen = true;
p5._pfPaused = true;
p5._pfResumeNeeded = true;
let visArg = null;
p5._onVisibilityFn = (v) => { visArg = v; };
p5.onHide();
ok('onHide 自动收浮层并解除停帧门闩', p5.data.pfOpen === false && p5._pfPaused === false && visArg === false);

// 8) 结构契约：WXML 用统一组件、带跳过文案，play.json 注册组件
const wxml = fs.readFileSync(path.join(ROOT, 'packageDusk/pages/play/play.wxml'), 'utf8');
const wxmlCrab = fs.readFileSync(path.join(ROOT, 'packageCrab/pages/play/play.wxml'), 'utf8');
ok('两个游戏都用同一 <profile-sheet> 且各有跳过文案',
  wxml.indexOf('<profile-sheet') >= 0 && wxml.indexOf('先逛逛，稍后再填') >= 0 &&
  wxmlCrab.indexOf('<profile-sheet') >= 0 && wxmlCrab.indexOf('先直接玩，不填') >= 0);

console.log('\nDUSK_SOFT_GATE_OK passed=' + passed);
process.exit(0);
