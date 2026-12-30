// 纯函数音频节奏与波形计算（不使用大模型、不依赖 wx，可在 Node 单测中直接测试）

function formatTime(sec) {
  var s = Math.max(0, Math.floor(Number(sec) || 0));
  var m = Math.floor(s / 60);
  var r = s % 60;
  return (m < 10 ? '0' + m : '' + m) + ':' + (r < 10 ? '0' + r : '' + r);
}

function countWords(text) {
  var s = String(text || '').trim();
  if (!s) return 0;
  return s.split(/\s+/).filter(function (w) { return /[A-Za-z0-9]/.test(w); }).length;
}

function computeWpm(textOrCount, durationSec) {
  var words = typeof textOrCount === 'number' ? textOrCount : countWords(textOrCount);
  var d = Number(durationSec) || 0;
  if (d <= 0.3 || words <= 0) return 0;
  return Math.round((words * 60) / d);
}

// 将一维 PCM 采样数组压成 buckets 个 6..100 的高度值（RMS 能量归一化）
function computeEnvelope(samples, buckets) {
  var n = buckets || 40;
  var len = samples && samples.length ? samples.length : 0;
  var out = [];
  var i;
  if (!len) {
    for (i = 0; i < n; i++) out.push(6);
    return out;
  }
  var rmsArr = [];
  var maxRms = 0;
  for (i = 0; i < n; i++) {
    var s0 = Math.floor((i * len) / n);
    var s1 = Math.max(s0 + 1, Math.floor(((i + 1) * len) / n));
    var sum = 0;
    for (var j = s0; j < s1 && j < len; j++) {
      var v = Number(samples[j]) || 0;
      sum += v * v;
    }
    var r = Math.sqrt(sum / Math.max(1, s1 - s0));
    rmsArr.push(r);
    if (r > maxRms) maxRms = r;
  }
  for (i = 0; i < n; i++) {
    if (maxRms <= 1e-6) { out.push(6); continue; }
    var norm = rmsArr[i] / maxRms;
    out.push(Math.max(6, Math.min(100, Math.round(8 + norm * 92))));
  }
  return out;
}

// 原声 vs 我的朗读：时长、语速与节奏对比提示（纯规则，不评分单音素对错）
function compareRhythm(origDur, myDur, text) {
  var od = Number(origDur) || 0;
  var md = Number(myDur) || 0;
  var words = countWords(text);
  var origWpm = computeWpm(words, od);
  var myWpm = computeWpm(words, md);
  if (md < 0.6) {
    return {
      origWpm: origWpm, myWpm: 0, speedRatio: 0,
      label: '录音太短',
      tip: '试着完整读完这一句（至少说满 1 秒）再与原声对比。'
    };
  }
  if (od <= 0) {
    return {
      origWpm: 0, myWpm: myWpm, speedRatio: 1,
      label: '已录制约 ' + md.toFixed(1) + 's',
      tip: '结合下方原声/我的波形对比停顿位置是否接近。'
    };
  }
  var ratio = od / md; // >1 表示用户读得比原声快
  if (ratio >= 0.86 && ratio <= 1.15) {
    return {
      origWpm: origWpm, myWpm: myWpm, speedRatio: Number(ratio.toFixed(2)),
      label: '节奏接近原声',
      tip: '语速与原声接近。重点对照两组波形：停顿位置和高起位置是否落在一样的意群上。'
    };
  }
  if (ratio > 1.15) {
    var fastPct = Math.max(1, Math.round((od / ratio - 1) * -100)) || Math.round((ratio - 1) * 100);
    return {
      origWpm: origWpm, myWpm: myWpm, speedRatio: Number(ratio.toFixed(2)),
      label: '语速偏快 · 用时偏短',
      tip: '你比原声少用约 ' + Math.max(1, Math.round((1 - md / od) * 100)) + '% 的时间。试着在逗号和意群边界多留半秒停顿，长元音读饱满。'
    };
  }
  return {
    origWpm: origWpm, myWpm: myWpm, speedRatio: Number(ratio.toFixed(2)),
    label: '语速偏慢 · 用时不短',
    tip: '你的用时比原声多约 ' + Math.round((md / od - 1) * 100) + '%。先确保单词连读处不断开，再逐步收紧意群内的速度。'
  };
}

// 当前时间对应的句子下标；在片头第一段开始前返回 -1
function findActiveCue(cues, currentTime) {
  if (!Array.isArray(cues) || !cues.length) return -1;
  var t = Number(currentTime) || 0;
  if (t < Number(cues[0].start || 0) - 0.05) return -1;
  for (var i = cues.length - 1; i >= 0; i--) {
    if (t >= Number(cues[i].start || 0)) return i;
  }
  return 0;
}

module.exports = {
  formatTime: formatTime,
  countWords: countWords,
  computeWpm: computeWpm,
  computeEnvelope: computeEnvelope,
  compareRhythm: compareRhythm,
  findActiveCue: findActiveCue
};
