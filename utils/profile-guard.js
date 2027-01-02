// 全局资料门禁（1.67.3 起：新用户任意入口必问一次，绝不死循环、绝不锁死）
// 规则：
// 1. 已具备头像+昵称（本地或服务端已同步到本地）→ 一律放行。
// 2. 自带资料门禁的页面（蟹蟹你、一路向晚）→ 留在原页用各自 <profile-sheet> 提示，全局共享同一份 userProfile。
// 3. 首页 / 个人中心 / 欢迎页 / 扫码登录页 → 自身即可填资料，绝不跳走。
// 4. 其余所有页面：本次会话尚未放行且资料不全时，冷启动直达或分享卡片直达 → reLaunch 到主包 welcome 页先填；
//    welcome 保存或跳过后调用 passThrough() 并 reLaunch 回来源页，回来后 guard() 直接放行，不会二次弹回。
const gp = require('./global-profile.js');

const WELCOME = '/pages/welcome/welcome';
const HOME = '/pages/index/index';
const FROM_KEY = 'onboard:from';

const EXEMPT_ROUTES = {
  'pages/welcome/welcome': true,
  'pages/index/index': true,
  'pages/user/user': true,
  'pages/loginscan/loginscan': true,
  'packageCrab/pages/play/play': true,
  'packageDusk/pages/play/play': true,
};

const SHARE_SCENES = { 1007: true, 1008: true, 1044: true, 1036: true, 1037: true };
const HOT_ASK_SCENES = { 1007: true, 1008: true, 1044: true, 1036: true, 1011: true, 1012: true, 1047: true, 1048: true };

let _sessionPass = false;
let _redirecting = false;
let _homeAsked = false;
let _coldDone = false;
let _welcomeTimer = null;

function pureRoute(url) {
  const s = String(url || '').replace(/^\/+/, '');
  const q = s.indexOf('?');
  return q >= 0 ? s.slice(0, q) : s;
}

function isExempt(route) {
  const r = String(route || '').replace(/^\/+/, '');
  if (!r) return true;
  return !!EXEMPT_ROUTES[r];
}

function sanitizeTarget(url) {
  try {
    const s = String(url || '').trim();
    if (!s || s.indexOf('/') !== 0 || s.indexOf('//') === 0 || s.indexOf('://') >= 0 || s.indexOf('\\') >= 0) return '';
    if (s.length > 600) return '';
    const r = pureRoute(s);
    if (r === 'pages/welcome/welcome') return '';
    if (!/^[A-Za-z0-9_]+(\/[A-Za-z0-9_]+){2,5}$/.test(r)) return '';
    return s;
  } catch (e) {
    return '';
  }
}

function getPage() {
  try {
    const pages = getCurrentPages();
    return pages && pages[pages.length - 1];
  } catch (e) { return null; }
}

function routeOf(page) {
  const p = page || getPage();
  if (!p || !p.route) return '';
  return String(p.route).replace(/^\/+/, '');
}

function currentUrl(page) {
  const p = page || getPage();
  if (!p || !p.route) return '';
  const opts = p.options || {};
  const qs = Object.keys(opts)
    .filter(function (k) { return opts[k] !== undefined && opts[k] !== null && opts[k] !== ''; })
    .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(opts[k]); })
    .join('&');
  return '/' + String(p.route).replace(/^\/+/, '') + (qs ? '?' + qs : '');
}

function ready() {
  try {
    return gp.isComplete(gp.getLocalProfile());
  } catch (e) {
    return false;
  }
}

function bgSyncServer() {
  try {
    if (typeof gp.syncFromServer !== 'function') return;
    Promise.resolve(gp.syncFromServer()).catch(function () {});
  } catch (e) {}
}

function onAppLaunch() {
  _sessionPass = false;
  _redirecting = false;
  _homeAsked = false;
  _coldDone = true;
  bgSyncServer();
}

function onAppShow(options) {
  const opts = options || {};
  if (!_coldDone) {
    _coldDone = true;
    _sessionPass = false;
    bgSyncServer();
    return;
  }
  const scene = Number(opts.scene || 0);
  if (HOT_ASK_SCENES[scene] && !ready()) {
    _sessionPass = false;
    bgSyncServer();
  }
}

function guard(page) {
  try {
    if (ready()) return false;
    const p = page || getPage();
    const r = routeOf(p);
    if (!r || isExempt(r)) return false;
    if (_sessionPass || _redirecting) return false;

    const url = currentUrl(p);
    if (!url) return false;
    _redirecting = true;
    try { wx.setStorageSync(FROM_KEY, url); } catch (e) {}
    if (_welcomeTimer) clearTimeout(_welcomeTimer);
    _welcomeTimer = setTimeout(function () { _redirecting = false; }, 4000);
    if (_welcomeTimer && typeof _welcomeTimer.unref === 'function') _welcomeTimer.unref();

    wx.reLaunch({
      url: WELCOME + '?from=' + encodeURIComponent(url),
      fail: function () {
        _redirecting = false;
        _sessionPass = true; // 跳转异常时直接放行当前页，绝不把用户卡在原地
      }
    });
    return true;
  } catch (e) {
    _redirecting = false;
    return false; // 守卫自身任何异常都必须放行，绝不影响业务页面
  }
}

function noteWelcomeShown() {
  _redirecting = false;
  if (_welcomeTimer) { clearTimeout(_welcomeTimer); _welcomeTimer = null; }
}

function passThrough() {
  _sessionPass = true;
  _redirecting = false;
}

function canAutoPromptHome() {
  return !_homeAsked && !_sessionPass && !ready();
}

function markHomePromptShown() {
  _homeAsked = true;
}

function sessionPassed() { return _sessionPass; }

function takeFrom() {
  try { return wx.getStorageSync(FROM_KEY) || ''; } catch (e) { return ''; }
}

function clearFrom() {
  try { wx.removeStorageSync(FROM_KEY); } catch (e) {}
}

module.exports = {
  WELCOME: WELCOME,
  HOME: HOME,
  FROM_KEY: FROM_KEY,
  EXEMPT_ROUTES: EXEMPT_ROUTES,
  SHARE_SCENES: SHARE_SCENES,
  ready: ready,
  routeOf: routeOf,
  currentUrl: currentUrl,
  isExempt: isExempt,
  sanitizeTarget: sanitizeTarget,
  onAppLaunch: onAppLaunch,
  onAppShow: onAppShow,
  guard: guard,
  noteWelcomeShown: noteWelcomeShown,
  passThrough: passThrough,
  sessionPassed: sessionPassed,
  canAutoPromptHome: canAutoPromptHome,
  markHomePromptShown: markHomePromptShown,
  takeFrom: takeFrom,
  clearFrom: clearFrom
};
