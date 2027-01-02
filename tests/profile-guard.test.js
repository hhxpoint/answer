// 全局资料门禁契约测试（1.67.3：新用户任意入口必问一次；游戏自有门禁保留；保存/跳过全局同步且绝不死循环）
const path = require('path');
const fs = require('fs');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const GUARD = path.join(ROOT, 'utils', 'profile-guard.js');
const WELCOME = path.join(ROOT, 'pages', 'welcome', 'welcome.js');
const INDEX_JS = path.join(ROOT, 'pages', 'index', 'index.js');
const APP_JS = path.join(ROOT, 'app.js');

const storage = {};
const navigations = [];
let reLaunchShouldFail = false;
let current = { route: 'pages/index/index', options: {} };
let pageDef = null;
let appDef = null;

global.wx = new Proxy({
  getStorageSync: (k) => (k in storage ? storage[k] : ''),
  setStorageSync: (k, v) => { storage[k] = v; },
  removeStorageSync: (k) => { delete storage[k]; },
  login: (o) => { if (o && o.fail) o.fail({}); },
  request: (o) => { if (o && o.fail) o.fail({}); },
  showToast: () => {},
  reLaunch: (o) => {
    navigations.push(['reLaunch', o.url]);
    if (reLaunchShouldFail && o.url.indexOf('/pages/welcome/welcome') === 0) { if (o.fail) o.fail({}); return; }
    if (o.success) o.success({});
    if (o.complete) o.complete({});
  },
  switchTab: (o) => { navigations.push(['switchTab', o.url]); if (o.success) o.success({}); },
}, {
  get: (t, k) => (k in t ? t[k] : function () {}),
  has: () => true,
});
global.getCurrentPages = () => [current];
global.getApp = () => (appDef ? Object.assign({ globalData: appDef.globalData || {} }, { profileGuard: appDef.profileGuard }) : { globalData: {} });
global.Page = (d) => { pageDef = d; };
global.App = (d) => { appDef = d; };

const fails = [];
function check(name, cond, extra) {
  console.log((cond ? '  OK   ' : '  FAIL ') + name + (extra ? ' ' + extra : ''));
  if (!cond) fails.push(name);
}

delete require.cache[require.resolve(GUARD)];
require(APP_JS);
check('App 根上挂载 profileGuard（68 处 getApp().profileGuard 调用生效）', !!(appDef && appDef.profileGuard && typeof appDef.profileGuard.guard === 'function'));
check('App 实现 onLaunch / onShow 钩子', typeof appDef.onLaunch === 'function' && typeof appDef.onShow === 'function');
const guard = appDef.profileGuard;

// 0) 提审包红线：小火苗分包/入口仍物理隔离，自有门禁游戏保留
const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const proj = JSON.parse(fs.readFileSync(path.join(ROOT, 'project.config.json'), 'utf8'));
const subRoots = (app.subPackages || []).map(s => s.root);
check('提审 app.json 已移除 packageCouple 分包', subRoots.indexOf('packageCouple') < 0);
check('packageCrab / packageDusk 分包仍在', subRoots.indexOf('packageCrab') >= 0 && subRoots.indexOf('packageDusk') >= 0);
check('提审 app.json 已移除 chess 联机分包', subRoots.indexOf('chess') < 0);
const ignores = (proj.packOptions && proj.packOptions.ignore) || [];
check('上传忽略包含 packageCouple、chess 与 backups',
  ignores.some(x => x.type === 'folder' && x.value === 'packageCouple') &&
  ignores.some(x => x.type === 'folder' && x.value === 'chess') &&
  ignores.some(x => x.type === 'folder' && x.value === 'backups'));
const idxWxml = fs.readFileSync(path.join(ROOT, 'pages/index/index.wxml'), 'utf8');
check('首页无小火苗源码残留', idxWxml.indexOf('我们的小火苗') < 0 && idxWxml.indexOf('coupleEnabled') < 0);
check('首页无象棋/伪装入口残留', idxWxml.indexOf('gochess') < 0 && idxWxml.indexOf('灯神长街') < 0);

// 1) 新用户冷启动直达非豁免页（分享卡片路径）→ 拦截去 welcome
delete storage.userProfile;
storage['onboard:from'] = '';
appDef.onLaunch({ scene: 1007, path: 'packageExam/pages/home/home' });
appDef.onShow({ scene: 1007, path: 'packageExam/pages/home/home' });
current = { route: 'packageExam/pages/home/home', options: { d: '2' } };
navigations.length = 0;
check('非豁免分享页无资料 guard() 返回 true 拦截', guard.guard() === true);
check('reLaunch 到主包 welcome 并携带来源完整参数',
  navigations.length === 1 && navigations[0][0] === 'reLaunch' &&
  navigations[0][1].indexOf('/pages/welcome/welcome?from=') === 0 &&
  decodeURIComponent(navigations[0][1].split('from=')[1]) === '/packageExam/pages/home/home?d=2',
  JSON.stringify(navigations));

// 重复触发（并发 onShow）不会二次 reLaunch
check('跳转进行中重复 guard() 不重复发起跳转', guard.guard() === false && navigations.length === 1);

// 2) welcome 打开 → 用户跳过 → 回到来源页 → guard 放行（零循环）
guard.noteWelcomeShown();
require(WELCOME);
function makeWelcome() {
  const w = Object.assign({}, pageDef);
  w.data = JSON.parse(JSON.stringify(pageDef.data));
  w.setData = function (p) { Object.assign(this.data, p); };
  return w;
}
const wSkip = makeWelcome();
navigations.length = 0;
wSkip.onLoad({ from: encodeURIComponent('/packageExam/pages/home/home?d=2') });
check('welcome 接收并校验来源页 from', wSkip.data.from === '/packageExam/pages/home/home?d=2' && wSkip.data.pfOpen === true);
wSkip.onSheetClose(); // 跳过 / 右上角关闭
check('welcome 跳过后 passThrough 且回到来源页', guard.sessionPassed() === true && navigations.some(x => x[0] === 'reLaunch' && x[1] === '/packageExam/pages/home/home?d=2'), JSON.stringify(navigations));

current = { route: 'packageExam/pages/home/home', options: { d: '2' } };
navigations.length = 0;
check('跳过后回到来源页 guard() 直接放行不弹回', guard.guard() === false && navigations.length === 0);

// 3) 豁免页：蟹蟹你 / 一路向晚留在原页用各自门禁，首页/个人页/扫码登录永不跳走
['packageCrab/pages/play/play', 'packageDusk/pages/play/play', 'pages/index/index', 'pages/user/user', 'pages/welcome/welcome', 'pages/loginscan/loginscan'].forEach(r => {
  guard.onAppLaunch({ scene: 1007 });
  current = { route: r, options: { from: 'share' } };
  navigations.length = 0;
  check('豁免页不拦截 ' + r, guard.guard() === false && navigations.length === 0);
});

// 4) 自有门禁页填了资料 → 全局同步后其余页面全部免填
storage.userProfile = { nickName: '蟹友甲', avatarUrl: '/assets/default-avatar.png' };
guard.onAppLaunch({ scene: 1007 });
current = { route: 'packageTrade/pages/detail/detail', options: { id: '9' } };
navigations.length = 0;
check('在蟹蟹你填过资料后任意非豁免页直接放行', guard.guard() === false && navigations.length === 0);

// 5) 热启动点击分享卡片（scene 1007）到非豁免页 → 即使本会话之前跳过过也先填；自有门禁页仍豁免
delete storage.userProfile;
guard.onAppLaunch({ scene: 1007 });
guard.passThrough();
current = { route: 'packageCrab/pages/play/play', options: {} };
appDef.onShow({ scene: 1007, path: 'packageRecipe/pages/detail/detail' });
current = { route: 'packageRecipe/pages/detail/detail', options: { id: '5' } };
navigations.length = 0;
check('热启动新分享链接到非豁免页再次要求先填资料', guard.guard() === true && navigations.length === 1);
guard.noteWelcomeShown();
const wShare = makeWelcome();
wShare.onLoad({ from: encodeURIComponent('/packageRecipe/pages/detail/detail?id=5') });
navigations.length = 0;
// 模拟保存资料
const gp = require('../utils/global-profile.js');
storage.userProfile = { nickName: '分享来客', avatarUrl: '/assets/default-avatar.png' };
wShare.onSheetSaved();
check('welcome 保存资料后回到分享目标页', navigations.some(x => x[0] === 'reLaunch' && x[1] === '/packageRecipe/pages/detail/detail?id=5'), JSON.stringify(navigations));
current = { route: 'packageRecipe/pages/detail/detail', options: { id: '5' } };
navigations.length = 0;
check('保存后回到分享目标页正常放行（全局已同步）', guard.guard() === false && navigations.length === 0);

// 6) welcome 对非法/自指 from 参数清洗，reLaunch 失败自动 switchTab 兜底
guard.noteWelcomeShown();
const wBad = makeWelcome();
wBad.onLoad({ from: encodeURIComponent('https://evil.example.com/x') });
check('welcome 拒绝外部 URL 来源回退首页', wBad.data.from === '/pages/index/index');
const wSelf = makeWelcome();
wSelf.onLoad({ from: encodeURIComponent('/pages/welcome/welcome?from=x') });
check('welcome 拒绝自指来源防死循环', wSelf.data.from === '/pages/index/index');

const wFail = makeWelcome();
wFail.onLoad({ from: encodeURIComponent('/pages/user/user') });
const origRe = wx.reLaunch;
wx.reLaunch = (o) => { navigations.push(['reLaunchFail', o.url]); if (o.fail) o.fail({}); };
navigations.length = 0;
wFail.onSheetSaved();
check('welcome reLaunch 失败自动 switchTab 兜底', navigations.some(x => x[0] === 'switchTab' && x[1] === '/pages/user/user'), JSON.stringify(navigations));
wx.reLaunch = origRe;

// 7) 跳去 welcome 本身失败 → 标记 passThrough 放行当前页，绝不卡死
delete storage.userProfile;
guard.onAppLaunch({ scene: 1007 });
current = { route: 'packageTrade/pages/home/home', options: {} };
reLaunchShouldFail = true;
const gRes = guard.guard();
reLaunchShouldFail = false;
check('welcome 跳转失败时 guard 标记本会话放行防卡死', gRes === true && guard.sessionPassed() === true);
check('此后 guard() 放行当前页', guard.guard() === false);

// 8) 首页新用户自动弹资料一次，关闭/保存后不再自动弹；已填资料不弹
delete storage.userProfile;
guard.onAppLaunch({ scene: 1001 });
require(INDEX_JS);
const idx = Object.assign({}, pageDef);
idx.data = JSON.parse(JSON.stringify(pageDef.data));
idx.setData = function (p) { Object.assign(this.data, p); };
idx.onLoad();
idx.onShow();
check('首页冷启动新用户自动弹出资料浮层', idx.data.pfOpen === true);
idx.onHomePfClose();
check('首页关闭浮层后同步关闭且本会话已放行', idx.data.pfOpen === false && guard.sessionPassed() === true);
idx.onShow();
check('首页切 tab 回来不重复自动弹', idx.data.pfOpen === false);
storage.userProfile = { nickName: '老用户', avatarUrl: 'https://example.com/a.png' };
guard.onAppLaunch({ scene: 1001 });
const idx2 = Object.assign({}, pageDef);
idx2.data = JSON.parse(JSON.stringify(pageDef.data));
idx2.setData = function (p) { Object.assign(this.data, p); };
idx2.onLoad();
idx2.onShow();
check('已有资料用户进首页不自动弹', idx2.data.pfOpen === false);

// 9) 静态检查：所有注册的非豁免页面 onShow 均接入 guard（或自身豁免）
const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const allPages = [...appJson.pages];
(appJson.subPackages || []).forEach(s => s.pages.forEach(p => allPages.push(s.root + '/' + p)));
const missing = [];
allPages.forEach(r => {
  if (guard.isExempt(r)) return;
  const src = fs.readFileSync(path.join(ROOT, r + '.js'), 'utf8');
  if (!src.includes('.profileGuard.guard()')) missing.push(r);
});
check('全部非豁免注册页 onShow 均接入 profileGuard.guard()', missing.length === 0, missing.join(','));

const couplePages = require('../tools/couple-offline-pages.json');
check('couple 页面清单完整保留在离线脚本（源码不动）', couplePages.length === 15 && fs.existsSync(path.join(ROOT, 'packageCouple/pages/spaces/spaces.js')));
cp.execFileSync(process.execPath, ['--check', path.join(ROOT, 'utils/profile-guard.js')]);
cp.execFileSync(process.execPath, ['--check', path.join(ROOT, 'pages/welcome/welcome.js')]);
cp.execFileSync(process.execPath, ['--check', path.join(ROOT, 'app.js')]);

console.log(fails.length ? '\nGUARD_FAILED: ' + fails.join(', ') : '\nGUARD_OK');
process.exit(fails.length ? 1 : 0);
