// 英文朗读 · 内容数据访问层
// 内容全部由服务器静态目录下发（index.json 版本号在服务端，客户端绝不写死版本）：
//   https://hhxpoint.me/couple-api/files/speech/index.json
//   https://hhxpoint.me/couple-api/files/speech/items/<id>.json
//   https://hhxpoint.me/couple-api/files/speech/audio/<id>-<hash>.mp3
// 注意：hhxpoint.me 静态响应经 Cloudflare 且 Cache-Control: max-age=86400，
// 因此真实发请求时 index.json 必须带 ?_=<时间戳> 防 CDN 缓存；详情与音频 URL 自带 rev/hash 天然防旧缓存。

var DEFAULT_BASE = 'https://hhxpoint.me/couple-api/files/speech';
var K_INDEX = 'speech:index:v1';
var K_ITEM_PREFIX = 'speech:item:v1:';
var K_AUDIO_MAP = 'speech:audio-cache:v1';
var K_BASE = 'speech:base';

var INDEX_TTL = 20 * 1000; // 20 秒内复用内存/本地索引，超过自动后台拉新版；下拉刷新强制绕过
var MAX_ITEM_CACHE = 24;
var MAX_AUDIO_BYTES = 120 * 1024 * 1024; // 原声离线缓存上限 120MB，超出按最久未使用清理

function getStorage(k) {
  try { return wx.getStorageSync(k); } catch (e) { return ''; }
}

function setStorage(k, v) {
  try { wx.setStorageSync(k, v); } catch (e) {}
}

function removeStorage(k) {
  try { wx.removeStorageSync(k); } catch (e) {}
}

function getBase() {
  var v = getStorage(K_BASE);
  if (v && /^https?:\/\//.test(v)) return String(v).replace(/\/+$/, '');
  return DEFAULT_BASE;
}

function requestJson(url) {
  return new Promise(function (resolve, reject) {
    wx.request({
      url: url,
      method: 'GET',
      timeout: 12000,
      success: function (res) {
        if (res && res.statusCode === 200 && res.data && typeof res.data === 'object') {
          resolve(res.data);
        } else {
          reject(new Error('HTTP ' + (res && res.statusCode)));
        }
      },
      fail: function (err) {
        reject(new Error((err && err.errMsg) || '网络请求失败'));
      }
    });
  });
}

// 纯逻辑：从缓存映射中挑出需要淘汰的音频 key（最久未使用优先，不淘汰 keepKey）
function pickAudioEvictions(entries, totalBytes, maxBytes, keepKey) {
  if (totalBytes <= maxBytes) return [];
  var keys = Object.keys(entries || {}).filter(function (k) { return k !== keepKey; });
  keys.sort(function (a, b) { return (entries[a].usedAt || 0) - (entries[b].usedAt || 0); });
  var bytes = totalBytes;
  var evict = [];
  for (var i = 0; i < keys.length && bytes > maxBytes; i++) {
    evict.push(keys[i]);
    bytes -= entries[keys[i]].bytes || 0;
  }
  return evict;
}

function readAudioMap() {
  var m = getStorage(K_AUDIO_MAP);
  return (m && typeof m === 'object' && !Array.isArray(m)) ? m : {};
}

function writeAudioMap(map) {
  setStorage(K_AUDIO_MAP, map);
}

function localDir(sub) {
  var root = (typeof wx !== 'undefined' && wx.env && wx.env.USER_DATA_PATH) ? wx.env.USER_DATA_PATH : '';
  return root + '/speech/' + sub;
}

function ensureDir(dir) {
  try { wx.getFileSystemManager().mkdirSync(dir, true); } catch (e) {}
}

function fileExists(p) {
  if (!p) return false;
  try {
    wx.getFileSystemManager().accessSync(p);
    return true;
  } catch (e) {
    return false;
  }
}

function audioKeyFor(item) {
  return item.id + '-' + (item.audioHash || item.rev || 'v1') + '.mp3';
}

// 返回已缓存到本机的原声路径；未缓存或文件已被清理返回空串
function getLocalAudioPath(item) {
  if (!item) return '';
  var map = readAudioMap();
  var entry = map[audioKeyFor(item)];
  if (!entry || !fileExists(entry.path)) return '';
  entry.usedAt = Date.now();
  writeAudioMap(map);
  return entry.path;
}

// 下载原声到 USER_DATA_PATH（不走 10MB saveFile 配额），带 LRU 上限清理
function downloadAudio(item) {
  var local = getLocalAudioPath(item);
  if (local) return Promise.resolve(local);
  var url = item.audioUrl || item.audio;
  if (!url) return Promise.reject(new Error('缺少音频地址'));

  return new Promise(function (resolve, reject) {
    wx.downloadFile({
      url: url,
      timeout: 40000,
      success: function (res) {
        if (!res || res.statusCode !== 200 || !res.tempFilePath) {
          reject(new Error('音频下载失败 HTTP ' + (res && res.statusCode)));
          return;
        }
        var fs = wx.getFileSystemManager();
        var dir = localDir('audio');
        ensureDir(dir);
        var key = audioKeyFor(item);
        var target = dir + '/' + key;
        var copied = false;
        try {
          fs.copyFileSync(res.tempFilePath, target);
          copied = true;
        } catch (e) {
          try {
            fs.saveFile({
              tempFilePath: res.tempFilePath,
              success: function (r) {
                var map2 = readAudioMap();
                map2[key] = { path: r.savedFilePath, bytes: 0, usedAt: Date.now() };
                writeAudioMap(map2);
                resolve(r.savedFilePath);
              },
              fail: function () { reject(new Error('本地保存音频失败')); }
            });
          } catch (e2) {
            reject(new Error('本地保存音频失败'));
          }
          return;
        }
        if (copied) {
          var size = 0;
          try { size = fs.statSync(target).size || 0; } catch (e) {}
          var map = readAudioMap();
          map[key] = { path: target, bytes: size, usedAt: Date.now() };
          var total = Object.keys(map).reduce(function (s, k) { return s + (map[k].bytes || 0); }, 0);
          var evict = pickAudioEvictions(map, total, MAX_AUDIO_BYTES, key);
          evict.forEach(function (k) {
            try { fs.unlinkSync(map[k].path); } catch (e) {}
            delete map[k];
          });
          writeAudioMap(map);
          resolve(target);
        }
      },
      fail: function (err) {
        reject(new Error((err && err.errMsg) || '音频下载失败'));
      }
    });
  });
}

// 获取索引：20s TTL 内走缓存；过期/force 时拉服务端最新 index.json（带时间戳参数破 CDN 缓存）
function getIndex(force) {
  var cached = getStorage(K_INDEX);
  var hasCache = !!(cached && cached.v && Array.isArray(cached.v.items));
  if (!force && hasCache && (Date.now() - (cached.t || 0) < INDEX_TTL)) {
    return Promise.resolve({ index: cached.v, fromCache: true, stale: false, changed: false });
  }
  var url = getBase() + '/index.json?_=' + Date.now();
  return requestJson(url).then(function (data) {
    if (typeof data.version === 'undefined' || !Array.isArray(data.items)) {
      throw new Error('索引格式不正确');
    }
    var prevVersion = hasCache ? cached.v.version : null;
    setStorage(K_INDEX, { t: Date.now(), v: data });
    return { index: data, fromCache: false, stale: false, changed: !!(hasCache && prevVersion !== data.version) };
  }).catch(function (err) {
    if (hasCache) {
      return { index: cached.v, fromCache: true, stale: true, changed: false, error: err.message };
    }
    throw err;
  });
}

function pruneItemCache() {
  try {
    var keys = (wx.getStorageInfoSync().keys || []).filter(function (k) {
      return k.indexOf(K_ITEM_PREFIX) === 0;
    });
    if (keys.length <= MAX_ITEM_CACHE) return;
    var entries = keys.map(function (k) {
      var v = getStorage(k) || {};
      return { k: k, t: v.t || 0 };
    }).sort(function (a, b) { return a.t - b.t; });
    entries.slice(0, keys.length - MAX_ITEM_CACHE).forEach(function (it) {
      removeStorage(it.k);
    });
  } catch (e) {}
}

// 获取单篇详情（含句子时间轴、译文、发音要点）：按 item.rev 比对缓存，改一篇只失效一篇
function getItem(itemSummary, force) {
  if (!itemSummary || !itemSummary.id) return Promise.reject(new Error('缺少篇目信息'));
  var key = K_ITEM_PREFIX + itemSummary.id;
  var cached = getStorage(key);
  var hasCache = !!(cached && cached.v && Array.isArray(cached.v.cues));
  var rev = itemSummary.rev || '';
  if (!force && hasCache && cached.rev === rev) {
    return Promise.resolve(cached.v);
  }
  var url = getBase() + '/items/' + encodeURIComponent(itemSummary.id) + '.json?v=' + encodeURIComponent(rev || String(Date.now()));
  return requestJson(url).then(function (data) {
    if (!Array.isArray(data.cues) || !data.cues.length) throw new Error('篇目文稿为空');
    setStorage(key, { rev: rev, t: Date.now(), v: data });
    pruneItemCache();
    return data;
  }).catch(function (err) {
    if (hasCache) return cached.v;
    throw err;
  });
}

function getCachedIndex() {
  var c = getStorage(K_INDEX);
  return (c && c.v) || null;
}

function clearAudioCache() {
  var map = readAudioMap();
  var fs = wx.getFileSystemManager();
  Object.keys(map).forEach(function (k) {
    try { fs.unlinkSync(map[k].path); } catch (e) {}
  });
  writeAudioMap({});
}

module.exports = {
  DEFAULT_BASE: DEFAULT_BASE,
  INDEX_TTL: INDEX_TTL,
  MAX_AUDIO_BYTES: MAX_AUDIO_BYTES,
  getBase: getBase,
  getIndex: getIndex,
  getItem: getItem,
  getCachedIndex: getCachedIndex,
  getLocalAudioPath: getLocalAudioPath,
  downloadAudio: downloadAudio,
  clearAudioCache: clearAudioCache,
  pickAudioEvictions: pickAudioEvictions,
  audioKeyFor: audioKeyFor,
  fileExists: fileExists,
  localDir: localDir,
  ensureDir: ensureDir
};
