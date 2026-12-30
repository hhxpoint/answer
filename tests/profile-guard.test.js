// 全局资料软守卫 + 小火苗提审包下线契约测试
// 契约：任何页面 onShow 调 profileGuard.guard() 都直接放行（false），绝不 reLaunch；
//       小火苗 packageCouple 不在提审 app.json 与上传包中，但源码目录完整保留，可用 tools/couple-offline.js 恢复。
const path = require('path');
const fs = require('fs');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');
const GUARD = path.join(ROOT, 'utils', 'profile-guard.js');
const WELCOME = path.join(ROOT, 'pages', 'welcome', 'welcome.js');

const storage = { 'onboard:from': '/packageCrab/pages/play/play' };
const navigations = [];
global.wx = new Proxy({
  getStorageSync: (k) => (k in storage ? storage[k] : ''),
  setStorageSync: (k, v) => { storage[k] = v; },
  removeStorageSync: (k) => { delete storage[k]; },
  reLaunch: (o) => { navigations.push(['reLaunch', o.url]); if (o.success) o.success({}); },
  switchTab: (o) => { navigations.push(['switchTab', o.url]); if (o.success) o.success({}); },
}, {
  get: (t, k) => (k in t ? t[k] : function () {}),
  has: () => true,
});
let current = { route: 'packageCrab/pages/play/play', options: { d: '1' } };
global.getCurrentPages = () => [current];
global.getApp = () => ({ globalData: {} });
let pageDef = null;
global.Page = (d) => { pageDef = d; };

const fails = [];
function check(name, cond, extra) {
  console.log((cond ? '  OK   ' : '  FAIL ') + name + (extra ? ' ' + extra : ''));
  if (!cond) fails.push(name);
}

const guard = require(GUARD);

// 1) 软守卫：无资料也绝不拦截
current = { route: 'packageCrab/pages/play/play', options: { d: '1' } };
storage.userProfile = '';
check('无头像昵称 guard 返回 false', guard.guard() === false);
check('未触发任何跳转', navigations.length === 0, JSON.stringify(navigations));

// 2) app.json / project.config.json / 源码保留 / 开关一致性
const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const proj = JSON.parse(fs.readFileSync(path.join(ROOT, 'project.config.json'), 'utf8'));
const subRoots = (app.subPackages || []).map(s => s.root);
check('提审 app.json 已移除 packageCouple 分包', subRoots.indexOf('packageCouple') < 0);
check('packageCrab / packageDusk 分包仍在',
  subRoots.indexOf('packageCrab') >= 0 && subRoots.indexOf('packageDusk') >= 0);
const ignores = (proj.packOptions && proj.packOptions.ignore) || [];
check('上传忽略包含 packageCouple 与 backups',
  ignores.some(x => x.type === 'folder' && x.value === 'packageCouple') &&
  ignores.some(x => x.type === 'folder' && x.value === 'backups'));
check('packageCouple 源码完整保留',
  fs.existsSync(path.join(ROOT, 'packageCouple/pages/spaces/spaces.js')) &&
  fs.existsSync(path.join(ROOT, 'packageCouple/pages/chat/chat.js')));
const flags = require('../utils/feature-flags.js');
check('COUPLE_SOCIAL_ENABLED 前端开关为 false', flags.COUPLE_SOCIAL_ENABLED === false);

const couplePages = require('../tools/couple-offline-pages.json');
const totalPages = app.pages.length + (app.subPackages || []).reduce((n, s) => n + s.pages.length, 0);
check('移除小火苗后注册页数合理', totalPages >= 70, 'total=' + totalPages);
check('couple 页面清单 15 个完整保留在脚本', couplePages.length === 15);

// 3) 首页小火苗入口用 wx:if 隐藏且 goCouple 有软拦截
const idxWxml = fs.readFileSync(path.join(ROOT, 'pages/index/index.wxml'), 'utf8');
check('首页小火苗入口按 coupleEnabled 显隐', idxWxml.indexOf('wx:if="{{coupleEnabled}}"') >= 0);

// 4) welcome 页：可跳过 + 保存/关闭都能安全离开（含 reLaunch 失败回退 switchTab）
require(WELCOME);
const w = Object.assign({}, pageDef);
w.data = JSON.parse(JSON.stringify(pageDef.data));
w.setData = function (p) { Object.assign(this.data, p); };
w.onLoad({ from: encodeURIComponent('/pages/index/index') });
check('welcome 接收 from 参数', w.data.from === '/pages/index/index');

navigations.length = 0;
w.onSheetClose();
check('welcome 跳过关闭后回到来源页', navigations.some(x => x[1] === '/pages/index/index'), JSON.stringify(navigations));

// 模拟 reLaunch 失败 -> 走 switchTab
const oldRe = wx.reLaunch;
wx.reLaunch = (o) => { navigations.push(['reLaunchFail', o.url]); if (o.fail) o.fail({}); };
const w2 = Object.assign({}, pageDef);
w2.data = JSON.parse(JSON.stringify(pageDef.data));
w2.setData = function (p) { Object.assign(this.data, p); };
w2.onLoad({ from: encodeURIComponent('/pages/user/user') });
navigations.length = 0;
w2.onSheetSaved();
check('welcome reLaunch 失败自动 switchTab 兜底', navigations.some(x => x[0] === 'switchTab' && x[1] === '/pages/user/user'), JSON.stringify(navigations));
wx.reLaunch = oldRe;

// 5) 一键恢复脚本在临时环境可逆（只验证脚本语法与页面清单文件，不在仓库里真切 on）
cp.execFileSync(process.execPath, ['--check', path.join(ROOT, 'tools/couple-offline.js')]);
const st = JSON.parse(cp.execFileSync(process.execPath, [path.join(ROOT, 'tools/couple-offline.js'), 'status']).toString('utf8'));
check('offline 脚本 status 报告 off 且源码存在', st.inAppJsonSubPackages === false && st.uploadIgnored === true && st.sourceDirPresent === true);

console.log(fails.length ? '\nGUARD_FAILED: ' + fails.join(', ') : '\nGUARD_OK');
process.exit(fails.length ? 1 : 0);
