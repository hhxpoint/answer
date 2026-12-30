// 蟹蟹你 · 无尽里程榜客户端
//
// 复用 global-profile 的统一登录（wx.login -> couple-api 用户）。
// 设计红线：任何网络/登录/服务端失败都 resolve(null) 或本地兜底，绝不影响游戏。

const gp = require('./global-profile.js');

const BASE = 'https://hhxpoint.me/couple-api';
const TIMEOUT = 8000;
const LOCAL_KEY = 'crabLocalRunsV1';
const LOCAL_MAX = 20;

function rawRequest(path, options, allowRetried) {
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
        if (data.ok) { resolve(data); return; }
        const err = data.error || { code: 'HTTP_' + ((res && res.statusCode) || 0) };
        if (!allowRetried && (err.code === 'UNAUTHORIZED' || err.code === 'HTTP_401')) {
          try { wx.removeStorageSync('couple_token'); } catch (e) {}
          gp.ensureLogin()
            .then(function () { resolve(rawRequest(path, options, true)); })
            .catch(reject);
          return;
        }
        reject(err);
      },
      fail: function () { reject({ code: 'NETWORK', msg: '网络不太好' }); },
    });
  });
}

function authedRequest(path, options) {
  return gp.ensureLogin().then(function () {
    return rawRequest(path, options, false);
  });
}

function submitScore(run) {
  const r = run || {};
  const dist = Math.max(0, Math.floor(Number(r.dist) || 0));
  if (!dist) return Promise.resolve(null);
  const payload = {
    dist: dist,
    score: Math.max(0, Math.floor(Number(r.score) || 0)),
    cause: String(r.cause || '').slice(0, 24),
  };
  return authedRequest('/crab/score', { method: 'POST', data: payload })
    .then(function (res) {
      return {
        dist: Number(res.dist) || dist,
        best: Number(res.best) || dist,
        bestScore: Number(res.bestScore) || 0,
        prevBest: Number(res.prevBest) || 0,
        improved: Number(res.improved) || 0,
        isNewBest: !!res.isNewBest,
        rank: Number(res.rank) || 0,
        prevRank: Number(res.prevRank) || 0,
        rankDelta: Number(res.rankDelta) || 0,
        total: Number(res.total) || 0,
        runs: Number(res.runs) || 0,
      };
    })
    .catch(function () { return null; });
}

function fetchRank(limit) {
  const n = Math.max(1, Math.min(100, Math.floor(Number(limit) || 50)));
  return authedRequest('/crab/rank?limit=' + n)
    .then(function (res) {
      return {
        list: Array.isArray(res.list) ? res.list : [],
        me: res.me || null,
        total: Number(res.total) || 0,
      };
    })
    .catch(function () { return null; });
}

function fetchPublic() {
  return rawRequest('/crab/public?limit=20', { method: 'GET' }, true)
    .then(function (res) {
      return {
        list: Array.isArray(res.list) ? res.list : [],
        total: Number(res.total) || 0,
      };
    })
    .catch(function () { return null; });
}

function ensureIdentity() {
  let local = null;
  try { local = gp.getLocalProfile(); } catch (e) { local = null; }
  if (!local || !local.nickName || !local.avatarUrl) return Promise.resolve(false);
  return gp.ensureLogin()
    .then(function () { return gp.pushLocalProfile(local); })
    .then(function () { return true; })
    .catch(function () { return false; });
}

function readLocalRuns() {
  try {
    const v = wx.getStorageSync(LOCAL_KEY);
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

function saveLocalRun(run) {
  const r = run || {};
  const dist = Math.max(0, Math.floor(Number(r.dist) || 0));
  if (!dist) return getLocalRuns();
  const item = {
    dist: dist,
    score: Math.max(0, Math.floor(Number(r.score) || 0)),
    cause: String(r.cause || '').slice(0, 24),
    at: Date.now(),
  };
  const next = [item].concat(readLocalRuns())
    .sort(function (a, b) { return b.dist - a.dist || b.at - a.at; })
    .slice(0, LOCAL_MAX);
  try { wx.setStorageSync(LOCAL_KEY, next); } catch (e) {}
  return next;
}

function getLocalRuns() {
  return readLocalRuns()
    .filter(function (x) { return x && Number(x.dist) > 0; })
    .sort(function (a, b) { return b.dist - a.dist || b.at - a.at; })
    .slice(0, 10);
}

module.exports = {
  submitScore: submitScore,
  fetchRank: fetchRank,
  fetchPublic: fetchPublic,
  ensureIdentity: ensureIdentity,
  saveLocalRun: saveLocalRun,
  getLocalRuns: getLocalRuns,
};
