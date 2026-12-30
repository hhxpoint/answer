// 本地练习数据与录音文件存储（录音只存本机 USER_DATA_PATH，不上传服务器，不走 10MB saveFile 配额）
var speechApi = require('./speech-api.js');
var metrics = require('./audio-metrics.js');

var K_FAV = 'speech:fav:v1';
var K_CHECKS = 'speech:checks:v1';
var K_SHADOW = 'speech:shadow-rec:v1';
var K_FULL = 'speech:full-rec:v1';
var K_PROGRESS = 'speech:progress:v1';

var MAX_FULL_ATTEMPTS = 8;

function getJson(k, defVal) {
  try {
    var v = wx.getStorageSync(k);
    return (v && typeof v === 'object') ? v : defVal;
  } catch (e) {
    return defVal;
  }
}

function setJson(k, v) {
  try { wx.setStorageSync(k, v); } catch (e) {}
}

function recordingDir() {
  var dir = speechApi.localDir('recordings');
  speechApi.ensureDir(dir);
  return dir;
}

function safeTag(s) {
  return String(s || 'rec').replace(/[^A-Za-z0-9_-]/g, '_');
}

// 把 recorderManager 的临时文件转存到 USER_DATA_PATH 持久目录
function persistRecordingFile(tempPath, tag) {
  if (!tempPath) throw new Error('录音文件为空');
  var fs = wx.getFileSystemManager();
  var dest = recordingDir() + '/' + safeTag(tag) + '-' + Date.now() + '-' + Math.floor(Math.random() * 9999) + '.mp3';
  try {
    fs.copyFileSync(tempPath, dest);
    return dest;
  } catch (e) {
    try {
      return fs.saveFileSync(tempPath);
    } catch (e2) {
      // 某些场景临时路径本身即可播放，兜底使用
      return tempPath;
    }
  }
}

function removeFileQuietly(p) {
  if (!p) return;
  try {
    var root = (wx.env && wx.env.USER_DATA_PATH) || '';
    if (root && p.indexOf(root) !== 0) return; // 只清理我们自己持久化目录里的文件
    wx.getFileSystemManager().unlinkSync(p);
  } catch (e) {}
}

// 本地录音文件时长：用 WebAudio 解码后的准确 duration（解码失败则用计时器时长）
function decodeEnvelope(filePath, buckets, windowRange) {
  return new Promise(function (resolve) {
    if (!filePath || typeof wx.createWebAudioContext !== 'function') {
      resolve(null);
      return;
    }
    var done = false;
    function finish(val) {
      if (done) return;
      done = true;
      resolve(val);
    }
    var ctx;
    try {
      ctx = wx.createWebAudioContext();
    } catch (e) {
      finish(null);
      return;
    }
    function closeCtx() {
      try { if (ctx && ctx.close) ctx.close(); } catch (e) {}
    }
    try {
      wx.getFileSystemManager().readFile({
        filePath: filePath,
        success: function (r) {
          if (!r || !r.data) { closeCtx(); finish(null); return; }
          try {
            ctx.decodeAudioData(r.data, function (buf) {
              closeCtx();
              if (!buf) { finish(null); return; }
              try {
                var ch = buf.getChannelData(0);
                if (windowRange && ch && ch.subarray) {
                  var sr = buf.sampleRate || 16000;
                  var s0 = Math.max(0, Math.floor((windowRange.start || 0) * sr));
                  var s1 = Math.min(ch.length, Math.floor((windowRange.end || 0) * sr));
                  if (s1 > s0) ch = ch.subarray(s0, s1);
                }
                finish({ envelope: metrics.computeEnvelope(ch, buckets || 40), duration: buf.duration || 0 });
              } catch (e) {
                finish(null);
              }
            }, function () {
              closeCtx();
              finish(null);
            });
          } catch (e) {
            closeCtx();
            finish(null);
          }
        },
        fail: function () {
          closeCtx();
          finish(null);
        }
      });
    } catch (e) {
      closeCtx();
      finish(null);
    }
  });
}

// 收藏
function getFavorites() {
  var v = getJson(K_FAV, []);
  return Array.isArray(v) ? v : [];
}

function toggleFavorite(itemId) {
  var arr = getFavorites();
  var idx = arr.indexOf(itemId);
  if (idx >= 0) arr.splice(idx, 1);
  else arr.push(itemId);
  setJson(K_FAV, arr);
  return arr;
}

// 自评清单：key = itemId:cueIdx，值为被勾选的下标数组
function getChecks(itemId, cueIdx) {
  var all = getJson(K_CHECKS, {});
  var v = all[String(itemId) + ':' + cueIdx];
  return Array.isArray(v) ? v : [];
}

function toggleCheck(itemId, cueIdx, checkIdx) {
  var all = getJson(K_CHECKS, {});
  var key = String(itemId) + ':' + cueIdx;
  var arr = Array.isArray(all[key]) ? all[key].slice() : [];
  var pos = arr.indexOf(checkIdx);
  if (pos >= 0) arr.splice(pos, 1);
  else arr.push(checkIdx);
  all[key] = arr;
  setJson(K_CHECKS, all);
  return arr;
}

// 逐句跟读最新录音：key = itemId:cueIdx
function getShadowRecord(itemId, cueIdx) {
  var all = getJson(K_SHADOW, {});
  return all[String(itemId) + ':' + cueIdx] || null;
}

function saveShadowRecord(itemId, cueIdx, filePath, durationSec, envelope) {
  var all = getJson(K_SHADOW, {});
  var key = String(itemId) + ':' + cueIdx;
  var old = all[key];
  if (old && old.path && old.path !== filePath) removeFileQuietly(old.path);
  var rec = {
    path: filePath,
    durationSec: Number(durationSec.toFixed ? durationSec.toFixed(2) : durationSec) || 0,
    envelope: envelope || [],
    ts: Date.now()
  };
  all[key] = rec;
  setJson(K_SHADOW, all);

  // 进度统计：累计练过哪些句子
  var prog = getJson(K_PROGRESS, {});
  var p = prog[itemId] || { cues: {}, fullCount: 0, lastTs: 0 };
  if (!p.cues) p.cues = {};
  p.cues[String(cueIdx)] = true;
  p.lastTs = Date.now();
  prog[itemId] = p;
  setJson(K_PROGRESS, prog);
  return rec;
}

// 整篇朗读历史（保留最近 8 次）
function getFullHistory(itemId) {
  var all = getJson(K_FULL, {});
  var arr = all[itemId];
  return Array.isArray(arr) ? arr : [];
}

function saveFullRecord(itemId, filePath, durationSec, envelope) {
  var all = getJson(K_FULL, {});
  var list = Array.isArray(all[itemId]) ? all[itemId].slice() : [];
  list.unshift({
    path: filePath,
    durationSec: Number(durationSec.toFixed ? durationSec.toFixed(2) : durationSec) || 0,
    envelope: envelope || [],
    ts: Date.now()
  });
  while (list.length > MAX_FULL_ATTEMPTS) {
    var removed = list.pop();
    if (removed && removed.path) removeFileQuietly(removed.path);
  }
  all[itemId] = list;
  setJson(K_FULL, all);

  var prog = getJson(K_PROGRESS, {});
  var p = prog[itemId] || { cues: {}, fullCount: 0, lastTs: 0 };
  p.fullCount = (p.fullCount || 0) + 1;
  p.lastTs = Date.now();
  prog[itemId] = p;
  setJson(K_PROGRESS, prog);
  return list;
}

function deleteFullRecord(itemId, index) {
  var all = getJson(K_FULL, {});
  var list = Array.isArray(all[itemId]) ? all[itemId].slice() : [];
  if (index >= 0 && index < list.length) {
    if (list[index] && list[index].path) removeFileQuietly(list[index].path);
    list.splice(index, 1);
  }
  all[itemId] = list;
  setJson(K_FULL, all);
  return list;
}

function getProgressMap() {
  return getJson(K_PROGRESS, {});
}

module.exports = {
  persistRecordingFile: persistRecordingFile,
  removeFileQuietly: removeFileQuietly,
  decodeEnvelope: decodeEnvelope,
  getFavorites: getFavorites,
  toggleFavorite: toggleFavorite,
  getChecks: getChecks,
  toggleCheck: toggleCheck,
  getShadowRecord: getShadowRecord,
  saveShadowRecord: saveShadowRecord,
  getFullHistory: getFullHistory,
  saveFullRecord: saveFullRecord,
  deleteFullRecord: deleteFullRecord,
  getProgressMap: getProgressMap
};
