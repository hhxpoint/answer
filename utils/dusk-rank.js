// 一路向晚 · 里程榜客户端
//
// 身份不自己造：复用 global-profile 的统一登录（wx.login → couple-api 用户 → openid 唯一）。
// 这里只做两件事：
//   1) submitScore  —— 一局结束后提交里程
//   2) fetchRank    —— 拉榜单（Top N + 我的名次）
//
// 设计原则：**任何失败都不能影响游戏**。
// 断网、未登录、服务端 500 —— 统一返回 null，页面就不显示榜单条，游戏照常可玩。
// 排行榜是锦上添花，绝不能变成新的黑屏来源。

const gp = require('./global-profile.js');

const BASE = 'https://hhxpoint.me/couple-api';
const TIMEOUT = 8000;

function request(path, options) {
  return new Promise(function (resolve, reject) {
    const header = { 'Content-Type': 'application/json' };
    const token = gp.getToken();
    if (token) header.Authorization = 'Bearer ' + token;
    wx.request({
      url: BASE + path,
      method: (options && options.method) || 'GET',
      data: (options && options.data) || {},
      header: header,
      timeout: TIMEOUT,
      success: function (res) {
        const data = (res && res.data) || {};
        if (data.ok) {
          resolve(data);
          return;
        }
        reject(data.error || { code: 'HTTP_' + ((res && res.statusCode) || 0) });
      },
      fail: function () {
        reject({ code: 'NETWORK', msg: '网络不太好' });
      },
    });
  });
}

/**
 * 提交一局成绩。
 * @param {{dist:number, cause?:string, lit?:number}} run
 * @returns {Promise<null|{dist:number, best:number, prevBest:number, improved:number,
 *   isNewBest:boolean, rank:number, prevRank:number, rankDelta:number, total:number, runs:number}>}
 */
function submitScore(run) {
  const r = run || {};
  const dist = Math.max(0, Math.floor(Number(r.dist) || 0));
  if (!dist) return Promise.resolve(null);
  const payload = {
    dist: dist,
    cause: String(r.cause || '').slice(0, 24),
    lit: Math.max(0, Math.floor(Number(r.lit) || 0)),
  };
  return gp
    .ensureLogin()
    .then(function () {
      return request('/dusk/score', { method: 'POST', data: payload });
    })
    .then(function (res) {
      return {
        dist: Number(res.dist) || dist,
        best: Number(res.best) || dist,
        prevBest: Number(res.prevBest) || 0,
        improved: Number(res.improved) || 0,
        isNewBest: !!res.isNewBest,
        rank: Number(res.rank) || 0,
        prevRank: Number(res.prevRank) || 0,
        // 正数=名次前进，0=没动，负数=后退
        rankDelta: Number(res.rankDelta) || 0,
        total: Number(res.total) || 0,
        runs: Number(res.runs) || 0,
      };
    })
    .catch(function () {
      return null;
    });
}

/**
 * 拉榜单。
 * @param {number} limit 默认 50
 * @returns {Promise<null|{list:Array, me:object|null, total:number}>}
 */
function fetchRank(limit) {
  const n = Math.max(1, Math.min(100, Math.floor(Number(limit) || 50)));
  return gp
    .ensureLogin()
    .then(function () {
      return request('/dusk/rank?limit=' + n);
    })
    .then(function (res) {
      return {
        list: Array.isArray(res.list) ? res.list : [],
        me: res.me || null,
        total: Number(res.total) || 0,
      };
    })
    .catch(function () {
      return null;
    });
}

/**
 * 进游戏前确保「服务端有这个人」。
 *
 * 为什么要单独做：资料门禁（profile-guard）只查**本地缓存**，而 packageDusk 是豁免页，
 * 从分享链接直接进来的人不会过门禁。若服务端没有昵称/头像，榜单里就是无名氏。
 * 这里静默补一次：本地资料完整就推到服务端；不完整就什么都不做（页面照常可玩）。
 */
function ensureIdentity() {
  let local = null;
  try {
    local = gp.getLocalProfile();
  } catch (e) {
    local = null;
  }
  if (!local || !local.nickName || !local.avatarUrl) return Promise.resolve(false);
  return gp
    .ensureLogin()
    .then(function () {
      return gp.pushLocalProfile(local);
    })
    .then(function () {
      return true;
    })
    .catch(function () {
      return false;
    });
}

module.exports = {
  submitScore: submitScore,
  fetchRank: fetchRank,
  ensureIdentity: ensureIdentity,
};
