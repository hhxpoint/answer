// 全局资料守卫（软守卫，自 1.66.0 起绝不跳转拦截）
// 保留 guard() / ready() / currentUrl() / takeFrom() 等旧接口签名以兼容存量页面调用：
// 任何页面在 onShow 里调用 profileGuard.guard() 都直接返回 false，不 reLaunch、不锁人。
// 需要头像昵称的玩法（里程榜等）在页面内用 <profile-sheet> 做可跳过的软提示，并走 global-profile 全局同步。
const gp = require('./global-profile.js');

const WELCOME = '/pages/welcome/welcome';
const FROM_KEY = 'onboard:from';

function ready() {
  try {
    return gp.isComplete(gp.getLocalProfile());
  } catch (e) {
    return false;
  }
}

function currentUrl() {
  try {
    const pages = getCurrentPages();
    const p = pages && pages[pages.length - 1];
    if (!p || !p.route) return '';
    const opts = p.options || {};
    const qs = Object.keys(opts)
      .filter(function (k) { return opts[k] !== undefined && opts[k] !== ''; })
      .map(function (k) { return k + '=' + encodeURIComponent(opts[k]); })
      .join('&');
    return '/' + p.route + (qs ? '?' + qs : '');
  } catch (e) {
    return '';
  }
}

function guard() {
  return false;
}

function takeFrom() {
  try { return wx.getStorageSync(FROM_KEY) || ''; } catch (e) { return ''; }
}

function clearFrom() {
  try { wx.removeStorageSync(FROM_KEY); } catch (e) {}
}

module.exports = {
  WELCOME: WELCOME,
  FROM_KEY: FROM_KEY,
  ready: ready,
  currentUrl: currentUrl,
  guard: guard,
  takeFrom: takeFrom,
  clearFrom: clearFrom
};
