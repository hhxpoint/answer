var speechApi = require('../../utils/speech-api.js');
var store = require('../../utils/practice-store.js');
var metrics = require('../../utils/audio-metrics.js');

var CHECKS_FALLBACK = ['元音读饱满、尾音不吞掉', '意群停顿位置与原声一致', '重读词清晰突出'];

Page(require('../../../utils/page-share').withShare({
  data: {
    itemId: '',
    mode: 'shadow',
    loading: true,
    errorMsg: '',
    detail: null,
    cueIdx: 0,
    cue: null,
    cueNumText: '',
    rate: 1.0,
    rates: [0.6, 0.75, 0.85, 1.0],
    recording: false,
    recSecondsText: '00:00',
    recAudio: false,
    myEnvelope: [],
    origEnvelope: [],
    hasRecord: false,
    recDurationText: '',
    origDurationText: '',
    compareResult: null,
    abPlaying: '',
    origWaveActive: false,
    myWaveActive: false,
    origProgress: 0,
    myProgress: 0,
    origTimeText: '0.0s',
    myTimeText: '0.0s',
    waveModeLabel: '待机 · 点击波形任意位置试播',
    checks: [],
    checkedIdx: [],
    history: [],
    fullEnvelope: [],
    origFullEnvelope: [],
    showZh: true,
    practicedCount: 0
  },

  onLoad: function (options) {
    var itemId = (options && options.itemId) || '';
    var mode = (options && options.mode) === 'full' ? 'full' : 'shadow';
    var cueIdx = options && options.cueIdx != null ? Number(options.cueIdx) : 0;
    if (isNaN(cueIdx) || cueIdx < 0) cueIdx = 0;
    this._itemId = itemId;
    this._origLocal = '';
    this._recTimer = null;
    this._recStartMs = 0;
    this._waveTimer = null;
    this._origPlaying = false;
    this._myPlaying = false;
    this._canPlayOrig = false;
    this._canPlayMine = false;
    this._origSegStart = 0;
    this._origSegEnd = 0;
    this._origPlayStartMs = 0;
    this._myPlayStartMs = 0;
    this._myOffsetSec = 0;
    this._myDurSec = 0;
    this._abPhase = '';
    this._unloaded = false;
    this.initPlayers();
    this.initRecorder();
    this.setData({ itemId: itemId, mode: mode });
    this.loadData(cueIdx);
  },

  onShow: function () {
    if (typeof getApp === 'function' && getApp().profileGuard && getApp().profileGuard.guard()) return;
  },

  onHide: function () {
    this.stopAllAudio();
    this.stopWaveTimer();
  },

  initPlayers: function () {
    var that = this;
    this.origAudio = wx.createInnerAudioContext();
    this.origAudio.obeyMuteSwitch = false;
    this.myAudio = wx.createInnerAudioContext();
    this.myAudio.obeyMuteSwitch = false;

    this.origAudio.onCanplay(function () {
      that._canPlayOrig = true;
      if (that._pendingOrigSeek != null) {
        try { that.origAudio.seek(that._pendingOrigSeek); } catch (e) {}
        that._pendingOrigSeek = null;
      }
      if (that.data.mode === 'full' && that.origAudio.duration > 0) {
        that._origSegEnd = that.origAudio.duration;
      }
    });
    this.origAudio.onPlay(function () {
      that._origPlaying = true;
      that.updateWaveState();
    });
    this.origAudio.onPause(function () {
      that._origPlaying = false;
      if (!that._abPending && !that._myPlaying && that._abPhase !== 'B') that.setData({ abPlaying: '' });
      that.updateWaveState();
    });
    this.origAudio.onStop(function () {
      that._origPlaying = false;
      that.updateWaveState();
    });
    this.origAudio.onTimeUpdate(function () {
      if (that._segMode && that.origAudio.currentTime >= that._segEnd) {
        that.origAudio.pause();
        if (that._abPending && that.myAudio) {
          var rec = that.data.mode === 'shadow' ? that._shadowRec : that._currentFullRec;
          if (rec && rec.path) {
            that._abPending = false;
            that._abPhase = 'B';
            that.setData({ abPlaying: 'mine' });
            that.updateWaveState();
            setTimeout(function () { that.playMyAudio(); }, 260);
            return;
          }
        }
        that.setData({ abPlaying: '' });
        that.updateWaveState();
      }
    });
    this.origAudio.onEnded(function () {
      that._origPlaying = false;
      if (that._abPending) {
        that._abPending = false;
        that._abPhase = 'B';
        that.setData({ abPlaying: 'mine' });
        that.updateWaveState();
        setTimeout(function () { that.playMyAudio(); }, 260);
      } else {
        that.setData({ abPlaying: '', origProgress: that.data.mode === 'full' ? 100 : that.data.origProgress });
        that.updateWaveState();
      }
    });

    this.myAudio.onCanplay(function () {
      that._canPlayMine = true;
      if (that._pendingMineSeek != null) {
        try { that.myAudio.seek(that._pendingMineSeek); } catch (e) {}
        that._pendingMineSeek = null;
      }
    });
    this.myAudio.onPlay(function () {
      that._myPlaying = true;
      that.updateWaveState();
    });
    this.myAudio.onPause(function () {
      that._myPlaying = false;
      if (!that._origPlaying && that._abPhase !== 'A') that.setData({ abPlaying: '' });
      that.updateWaveState();
    });
    this.myAudio.onEnded(function () {
      that._myPlaying = false;
      that._abPhase = '';
      that.setData({ abPlaying: '', myProgress: 100 });
      that.updateWaveState();
    });
    this.myAudio.onStop(function () {
      that._myPlaying = false;
      if (!that._origPlaying) that.setData({ abPlaying: '' });
      that.updateWaveState();
    });
  },

  initRecorder: function () {
    var that = this;
    var rm = wx.getRecorderManager();
    this.rm = rm;
    rm.onStart(function () {
      if (that._unloaded) return;
      that._recStartMs = Date.now();
      that.stopAllAudio();
      that.setData({ recording: true, recSecondsText: '00:00', abPlaying: '' });
      that.updateWaveState();
      that._recTimer = setInterval(function () {
        var sec = (Date.now() - that._recStartMs) / 1000;
        that.setData({ recSecondsText: metrics.formatTime(sec) });
      }, 200);
    });
    rm.onStop(function (res) {
      clearInterval(that._recTimer);
      if (that._unloaded) return;
      var fallbackDur = (Date.now() - that._recStartMs) / 1000;
      that.setData({ recording: false });
      that.updateWaveState();
      var dur = Number(res && res.duration ? res.duration / 1000 : fallbackDur) || fallbackDur;
      var savedPath = store.persistRecordingFile(res.tempFilePath, that._itemId + '-' + that.data.mode + '-' + that.data.cueIdx);
      that.handleRecorded(savedPath, dur);
    });
    rm.onError(function (err) {
      clearInterval(that._recTimer);
      if (that._unloaded) return;
      that.setData({ recording: false });
      that.updateWaveState();
      var msg = (err && err.errMsg) || '录音失败';
      if (msg.indexOf('auth') >= 0 || msg.indexOf('permission') >= 0) {
        wx.showModal({ title: '需要麦克风权限', content: '请在设置中允许麦克风权限，录音只存本机不上传。', showCancel: false });
      } else {
        wx.showToast({ title: '录音未开始，请重试', icon: 'none' });
      }
    });
  },

  loadData: function (cueIdx) {
    var that = this;
    speechApi.getIndex(false).then(function (res) {
      var items = (res.index && res.index.items) || [];
      var summary = null;
      for (var i = 0; i < items.length; i++) if (items[i].id === that._itemId) summary = items[i];
      if (!summary) throw new Error('未找到该篇目');
      that._summary = summary;
      return speechApi.getItem(summary, false);
    }).then(function (detail) {
      if (that._unloaded) return;
      detail.cues = (detail.cues || []).map(function (c) {
        c.duration = (c.duration != null) ? c.duration : Math.max(0.1, Number(c.end) - Number(c.start));
        c.wpm = metrics.computeWpm(c.text, c.duration);
        return c;
      });
      var idx = Math.min(detail.cues.length - 1, Math.max(0, cueIdx));
      that.setData({ detail: detail, loading: false, cueIdx: idx, practicedCount: 0 });
      that.origAudio.src = detail.audioUrl;
      that.refreshCueState();
      speechApi.downloadAudio({ id: detail.id, audioHash: detail.audioHash, rev: detail.rev, audioUrl: detail.audioUrl })
        .then(function (p) {
          if (that._unloaded || !p) return;
          that._origLocal = p;
          if (!that.data.abPlaying && that.origAudio.src !== p) {
            try { that.origAudio.src = p; } catch (e) {}
          }
          that.computeOrigEnvelope();
          if (that.data.mode === 'shadow') that.computeCueOrigEnvelope();
        }).catch(function () {});
    }).catch(function (err) {
      if (!that._unloaded) that.setData({ loading: false, errorMsg: (err && err.message) || '加载失败' });
    });
  },

  computeOrigEnvelope: function (attempt) {
    var that = this;
    if (!this._origLocal) return;
    var tries = attempt || 0;
    store.decodeEnvelope(this._origLocal, 80).then(function (r) {
      if (that._unloaded) return;
      if (r && r.envelope && r.envelope.length) that.setData({ origFullEnvelope: r.envelope });
      else if (tries < 2) setTimeout(function () { if (!that._unloaded) that.computeOrigEnvelope(tries + 1); }, 1500);
    });
  },

  computeCueOrigEnvelope: function (attempt) {
    var that = this;
    var c = this.data.cue;
    if (!c || !this._origLocal) return;
    var tries = attempt || 0;
    store.decodeEnvelope(this._origLocal, 48, { start: c.start, end: c.end + 0.15 }).then(function (r) {
      if (that._unloaded) return;
      if (r && r.envelope && r.envelope.some(function (v) { return v > 0; })) {
        that.setData({ origEnvelope: r.envelope });
      } else if (tries < 2) {
        setTimeout(function () { if (!that._unloaded) that.computeCueOrigEnvelope(tries + 1); }, 1200);
      }
    });
  },

  refreshCueState: function () {
    var d = this.data.detail;
    if (!d) return;
    var idx = Math.min(d.cues.length - 1, Math.max(0, this.data.cueIdx));
    var cue = d.cues[idx];
    var rec = store.getShadowRecord(d.id, idx);
    var checks = (d.checks && d.checks.length) ? d.checks : CHECKS_FALLBACK;
    var prog = store.getProgressMap()[d.id] || { cues: {} };
    var practiced = prog.cues ? Object.keys(prog.cues).length : 0;

    var fullHist = store.getFullHistory(d.id);
    var latestFull = this._currentFullRec || fullHist[0] || null;
    this._currentFullRec = latestFull;
    this.setData({
      cueIdx: idx,
      cue: cue,
      cueNumText: (idx + 1) + ' / ' + d.cues.length,
      checks: checks,
      checkedIdx: store.getChecks(d.id, idx),
      hasRecord: !!(rec && rec.path),
      recDurationText: rec && rec.durationSec ? Number(rec.durationSec).toFixed(1) + 's' : '',
      origDurationText: cue ? cue.duration.toFixed(1) + 's' : '',
      myEnvelope: (rec && rec.envelope) || [],
      compareResult: rec ? metrics.compareRhythm(cue.duration, rec.durationSec, cue.text) : null,
      history: fullHist,
      fullEnvelope: (latestFull && latestFull.envelope) || [],
      myFullEnvelope: (latestFull && latestFull.envelope) || [],
      practicedCount: practiced
    });
    this._shadowRec = rec;
    if (cue && this._origLocal) {
      this.computeCueOrigEnvelope();
    } else if (!this.data.origEnvelope || !this.data.origEnvelope.length) {
      this.setData({ origEnvelope: [] });
    }
  },

  switchMode: function (e) {
    var m = e.currentTarget.dataset.mode;
    if (m === this.data.mode) return;
    this.stopAllAudio();
    this.setData({
      mode: m, abPlaying: '',
      origProgress: 0, myProgress: 0, origTimeText: '0.0s', myTimeText: '0.0s',
      waveModeLabel: '待机 · 点击波形任意位置试播'
    });
    this._origSegStart = 0;
    this._origSegEnd = 0;
    this.refreshCueState();
    this.computeOrigEnvelope();
  },

  gotoCue: function (e) {
    var idx = Number(e.currentTarget.dataset.idx);
    if (isNaN(idx)) return;
    this.stopAllAudio();
    this.setData({
      cueIdx: idx, abPlaying: '',
      origProgress: 0, myProgress: 0, origTimeText: '0.0s', myTimeText: '0.0s'
    });
    this.refreshCueState();
  },

  prevCue: function () {
    if (this.data.cueIdx > 0) this.gotoCue({ currentTarget: { dataset: { idx: this.data.cueIdx - 1 } } });
  },
  nextCue: function () {
    if (this.data.detail && this.data.cueIdx < this.data.detail.cues.length - 1) {
      this.gotoCue({ currentTarget: { dataset: { idx: this.data.cueIdx + 1 } } });
    }
  },

  onRateTap: function (e) {
    var r = Number(e.currentTarget.dataset.rate) || 1;
    this.origAudio.playbackRate = r;
    this.setData({ rate: r });
  },

  onToggleZh: function () { this.setData({ showZh: !this.data.showZh }); },

  seekOrigTo: function (sec) {
    var t = Math.max(0, Number(sec) || 0);
    if (this._canPlayOrig) {
      try { this.origAudio.seek(t); } catch (e) { this._pendingOrigSeek = t; }
    } else {
      this._pendingOrigSeek = t;
    }
  },

  seekMineTo: function (sec) {
    var t = Math.max(0, Number(sec) || 0);
    if (this._canPlayMine) {
      try { this.myAudio.seek(t); } catch (e) { this._pendingMineSeek = t; }
    } else {
      this._pendingMineSeek = t;
    }
  },

  stopAllAudio: function () {
    this._segMode = false;
    this._abPending = false;
    this._abPhase = '';
    this._origPlaying = false;
    this._myPlaying = false;
    try { this.origAudio.pause(); } catch (e) {}
    try { this.myAudio.pause(); } catch (e) {}
    this.setData({ abPlaying: '' });
    this.updateWaveState();
  },

  onPlayOrig: function () {
    this.playOrigSegment(false);
  },

  playOrigSegment: function (chainNext) {
    var cue = this.data.cue;
    if (!cue) return;
    if (this._origLocal && this.origAudio.src !== this._origLocal && this._origLocal.indexOf('http') !== 0) {
      this.origAudio.src = this._origLocal;
    }
    try { this.myAudio.pause(); } catch (e) {}
    this._segMode = true;
    this._segEnd = cue.end + 0.2;
    this._origSegStart = Math.max(0, cue.start - 0.05);
    this._origSegEnd = this._segEnd;
    this._abPending = !!chainNext;
    this._abPhase = chainNext ? 'A' : '';
    var that = this;
    var rate = this.data.rate;
    this.origAudio.playbackRate = rate;
    var dest = this._origSegStart;
    this._origPlayStartMs = Date.now();
    if (this.origAudio.src) {
      try { this.origAudio.stop(); } catch (e) {}
      setTimeout(function () {
        if (that._unloaded) return;
        that._origPlayStartMs = Date.now();
        that.seekOrigTo(dest);
        that.origAudio.play();
      }, 60);
    }
    this.setData({ abPlaying: chainNext ? 'ab' : 'orig', origProgress: 0, origTimeText: '0.0s' });
    this.updateWaveState();
  },

  playMyAudio: function () {
    var rec = this.data.mode === 'shadow' ? this._shadowRec : this._currentFullRec;
    if (!rec || !rec.path) {
      wx.showToast({ title: '请先录音', icon: 'none' });
      return;
    }
    var that = this;
    if (this._abPhase !== 'B') this._abPhase = '';
    this._segMode = false;
    this._abPending = false;
    try { this.origAudio.pause(); } catch (e) {}
    try { this.myAudio.stop(); } catch (e) {}
    this.myAudio.src = rec.path;
    this.myAudio.playbackRate = 1.0;
    this._myDurSec = Number(rec.durationSec) || 3;
    this._myOffsetSec = 0;
    this._myPlayStartMs = Date.now();
    setTimeout(function () {
      if (!that._unloaded) {
        that._myPlayStartMs = Date.now();
        that.myAudio.play();
      }
    }, 40);
    this.setData({ abPlaying: 'mine', myProgress: 0, myTimeText: '0.0s' });
    this.updateWaveState();
  },

  playFullOrig: function () {
    this._segMode = false;
    this._abPending = false;
    this._abPhase = '';
    try { this.myAudio.pause(); } catch (e) {}
    try { this.origAudio.stop(); } catch (e) {}
    this._origSegStart = 0;
    this._origSegEnd = Number(this.origAudio.duration) || (this._summary && Number(this._summary.duration)) || 60;
    this._origPlayStartMs = Date.now();
    this.origAudio.playbackRate = this.data.rate;
    var that = this;
    setTimeout(function () {
      if (that._unloaded) return;
      that._origPlayStartMs = Date.now();
      that.seekOrigTo(0);
      that.origAudio.play();
    }, 40);
    this.setData({ abPlaying: 'orig', origProgress: 0, origTimeText: '0.0s' });
    this.updateWaveState();
  },

  onABCompare: function () {
    var rec = this.data.mode === 'shadow' ? this._shadowRec : this._currentFullRec;
    if (!rec || !rec.path) {
      wx.showToast({ title: '先录一遍再 AB 对比', icon: 'none' });
      return;
    }
    if (this.data.mode === 'shadow') this.playOrigSegment(true);
    else {
      this._segMode = true;
      this._segEnd = (this._summary && this._summary.duration) || 9999;
      this._abPending = true;
      this._abPhase = 'A';
      this._origSegStart = 0;
      this._origSegEnd = this._segEnd;
      this._origPlayStartMs = Date.now();
      this.origAudio.seek(0);
      this.origAudio.playbackRate = this.data.rate;
      this.origAudio.play();
      this.setData({ abPlaying: 'ab', origProgress: 0, origTimeText: '0.0s' });
      this.updateWaveState();
    }
  },

  onWaveSeek: function (e) {
    if (this.data.recording) {
      wx.showToast({ title: '录音中，停止后再试播', icon: 'none' });
      return;
    }
    var ratio = Math.max(0, Math.min(1, Number(e.detail && e.detail.ratio) || 0));
    var tone = (e.detail && e.detail.tone) || (e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.target) || 'orig';

    if (tone === 'orig') {
      var start = 0;
      var end = Number(this.origAudio.duration) || (this._summary && Number(this._summary.duration)) || 60;
      var isSeg = this.data.mode === 'shadow' && !!this.data.cue;
      if (isSeg) {
        start = Math.max(0, this.data.cue.start - 0.05);
        end = this.data.cue.end + 0.2;
      }
      var span = Math.max(0.2, end - start);
      var dest = start + ratio * span;
      var rate = this.data.rate || 1;
      try { this.myAudio.pause(); } catch (e) {}
      try { this.origAudio.pause(); } catch (e2) {}
      this._segMode = isSeg;
      this._segEnd = end;
      this._abPending = false;
      this._abPhase = '';
      this._origSegStart = start;
      this._origSegEnd = end;
      this._origPlayStartMs = Date.now() - (ratio * span * 1000) / rate;
      this.seekOrigTo(dest);
      this.origAudio.play();
      this.setData({
        abPlaying: 'orig',
        origProgress: Math.round(ratio * 1000) / 10,
        origTimeText: (ratio * span).toFixed(1) + 's'
      });
      this.updateWaveState();
    } else {
      var rec = this.data.mode === 'shadow' ? this._shadowRec : this._currentFullRec;
      if (!rec || !rec.path) {
        wx.showToast({ title: '请先录音', icon: 'none' });
        return;
      }
      var dur = Number(rec.durationSec) || Number(this.myAudio.duration) || 3;
      var mdest = ratio * dur;
      try { this.origAudio.pause(); } catch (e3) {}
      try { this.myAudio.pause(); } catch (e4) {}
      this._segMode = false;
      this._abPending = false;
      this._abPhase = '';
      this._myDurSec = dur;
      this._myOffsetSec = mdest;
      this._myPlayStartMs = Date.now();
      if (this.myAudio.src !== rec.path) this.myAudio.src = rec.path;
      this.myAudio.playbackRate = 1.0;
      this.seekMineTo(mdest);
      this.myAudio.play();
      this.setData({
        abPlaying: 'mine',
        myProgress: Math.round(ratio * 1000) / 10,
        myTimeText: mdest.toFixed(1) + 's'
      });
      this.updateWaveState();
    }
  },

  updateWaveState: function () {
    if (this._unloaded) return;
    var rec = !!this.data.recording;
    var origAct = !!this._origPlaying && !rec;
    var myAct = !!this._myPlaying && !rec;
    var label = '待机 · 点击波形任意位置试播';
    if (rec) label = 'REC · 正在实时采录你的声纹';
    else if (this._abPhase === 'B' && myAct) label = 'A/B 对比 · 当前播放 B 我的录音';
    else if (this._abPhase === 'A' && origAct) label = 'A/B 对比 · 当前播放 A 原声';
    else if (this._abPhase === 'B' && !origAct && !myAct) label = 'A/B 对比 · 即将切入 B 我的录音';
    else if (origAct) label = '原声播放中 · 朱砂游标随节奏推进';
    else if (myAct) label = '我的录音回放中 · 与原声逐柱对照';
    else if (this.data.origProgress > 0 || this.data.myProgress > 0) label = '已暂停 · 点击波形可从新位置继续';

    var patch = {};
    if (this.data.origWaveActive !== origAct) patch.origWaveActive = origAct;
    if (this.data.myWaveActive !== myAct) patch.myWaveActive = myAct;
    if (this.data.waveModeLabel !== label) patch.waveModeLabel = label;
    if (Object.keys(patch).length) this.setData(patch);

    if (origAct || myAct) this.startWaveTimer();
    else {
      this.stopWaveTimer();
      this.updateWaveProgress(true);
    }
  },

  startWaveTimer: function () {
    var that = this;
    if (this._waveTimer) return;
    this.updateWaveProgress(false);
    this._waveTimer = setInterval(function () {
      that.updateWaveProgress(false);
    }, 100);
  },

  stopWaveTimer: function () {
    if (this._waveTimer) {
      clearInterval(this._waveTimer);
      this._waveTimer = null;
    }
  },

  updateWaveProgress: function (force) {
    if (this._unloaded) return;
    var patch = {};
    if (this.data.mode === 'full' && this.origAudio.duration > 0) {
      this._origSegEnd = this.origAudio.duration;
    }
    if (this._origPlaying || (force && this.data.origProgress > 0)) {
      var segStart = this._origSegStart || 0;
      var segEnd = this._origSegEnd || (segStart + 5);
      var span = Math.max(0.2, segEnd - segStart);
      var rate = this.data.rate || 1;
      var ct = Number(this.origAudio.currentTime) || 0;
      var est = segStart + ((Date.now() - this._origPlayStartMs) / 1000) * rate;
      var pos = (ct > segStart - 0.25 && ct > 0.01) ? ct : est;
      if (pos < segStart) pos = segStart;
      if (pos > segEnd) pos = segEnd;
      var pct = Math.max(0, Math.min(100, Math.round(((pos - segStart) / span) * 1000) / 10));
      if (Math.abs(pct - this.data.origProgress) >= 0.4 || force) patch.origProgress = pct;
      var tTxt = Math.max(0, pos - segStart).toFixed(1) + 's';
      if (tTxt !== this.data.origTimeText) patch.origTimeText = tTxt;
    }
    if (this._myPlaying || (force && this.data.myProgress > 0)) {
      var mdur = this._myDurSec || Number(this.myAudio.duration) || 3;
      var mct = Number(this.myAudio.currentTime) || 0;
      var mEst = this._myOffsetSec + (Date.now() - this._myPlayStartMs) / 1000;
      var mpos = mct > 0.01 ? mct : mEst;
      if (mpos < this._myOffsetSec - 0.3) mpos = mEst;
      if (mpos > mdur) mpos = mdur;
      var mpct = Math.max(0, Math.min(100, Math.round((mpos / mdur) * 1000) / 10));
      if (Math.abs(mpct - this.data.myProgress) >= 0.4 || force) patch.myProgress = mpct;
      var mtTxt = Math.max(0, mpos).toFixed(1) + 's';
      if (mtTxt !== this.data.myTimeText) patch.myTimeText = mtTxt;
    }
    if (Object.keys(patch).length) this.setData(patch);
  },

  onToggleRecord: function () {
    var that = this;
    if (this.data.recording) {
      try { this.rm.stop(); } catch (e) {}
      this.setData({ recording: false });
      this.updateWaveState();
      clearInterval(this._recTimer);
      return;
    }
    this.ensureRecordAuth().then(function (ok) {
      if (!ok) return;
      try {
        that.rm.start({
          format: 'mp3',
          sampleRate: 16000,
          numberOfChannels: 1,
          encodeBitRate: 48000,
          duration: that.data.mode === 'full' ? 180000 : 45000
        });
      } catch (e) {
        wx.showToast({ title: '录音启动失败', icon: 'none' });
      }
    });
  },

  ensureRecordAuth: function () {
    return new Promise(function (resolve) {
      wx.getSetting({
        success: function (r) {
          var st = r.authSetting || {};
          if (st['scope.record'] === false) {
            wx.showModal({
              title: '需要麦克风权限',
              content: '录音仅保存在本机用于与原声对比，不上传服务器。请开启麦克风权限。',
              confirmText: '去开启',
              success: function (m) {
                if (!m.confirm) { resolve(false); return; }
                wx.openSetting({
                  success: function (s) { resolve(!!(s.authSetting && s.authSetting['scope.record'])); },
                  fail: function () { resolve(false); }
                });
              }
            });
          } else if (st['scope.record']) {
            resolve(true);
          } else {
            wx.authorize({
              scope: 'scope.record',
              success: function () { resolve(true); },
              fail: function () { resolve(true); }
            });
          }
        },
        fail: function () { resolve(true); }
      });
    });
  },

  handleRecorded: function (filePath, durationSec) {
    var that = this;
    if (this.data.mode === 'shadow') {
      store.saveShadowRecord(this.data.detail.id, this.data.cueIdx, filePath, durationSec, []);
      this.refreshCueState();
      store.decodeEnvelope(filePath, 48).then(function (r) {
        if (that._unloaded) return;
        var dur = (r && r.duration) || durationSec;
        var env = (r && r.envelope) || [];
        var saved = store.saveShadowRecord(that.data.detail.id, that.data.cueIdx, filePath, dur, env);
        that._shadowRec = saved;
        var cue = that.data.cue;
        that.setData({
          myEnvelope: env,
          recDurationText: Number(dur).toFixed(1) + 's',
          compareResult: metrics.compareRhythm(cue.duration, dur, cue.text),
          hasRecord: true,
          practicedCount: that.data.practicedCount
        });
      });
    } else {
      store.decodeEnvelope(filePath, 80).then(function (r) {
        if (that._unloaded) return;
        var dur = (r && r.duration) || durationSec;
        var env = (r && r.envelope) || [];
        var list = store.saveFullRecord(that.data.detail.id, filePath, dur, env);
        that._currentFullRec = list[0] || { path: filePath };
        that.setData({ myEnvelope: env, fullEnvelope: env });
        that.refreshFullHistory();
      });
    }
  },

  refreshFullHistory: function () {
    var list = store.getFullHistory(this.data.detail.id);
    if (!this._currentFullRec && list.length) this._currentFullRec = list[0];
    var cur = this._currentFullRec;
    var decorated = list.map(function (h, i) {
      return Object.assign({}, h, {
        idx: i,
        timeLabel: new Date(h.ts).toTimeString().slice(0, 5),
        durationLabel: Number(h.durationSec).toFixed(1) + 's',
        isCurrent: !!(cur && cur.path === h.path)
      });
    });
    this.setData({ history: decorated });
  },

  playHistoryItem: function (e) {
    var idx = Number(e.currentTarget.dataset.idx);
    var h = this.data.history[idx];
    if (!h || !h.path) return;
    this._segMode = false;
    this._abPending = false;
    this._abPhase = '';
    try { this.origAudio.pause(); } catch (e2) {}
    try { this.myAudio.stop(); } catch (e3) {}
    this._myDurSec = Number(h.durationSec) || 3;
    this._myOffsetSec = 0;
    this._myPlayStartMs = Date.now();
    this.myAudio.src = h.path;
    this.myAudio.play();
    this.setData({ abPlaying: 'mine', myProgress: 0, myTimeText: '0.0s' });
    this.updateWaveState();
  },

  deleteHistoryItem: function (e) {
    var that = this;
    var idx = Number(e.currentTarget.dataset.idx);
    wx.showModal({
      title: '删除这条录音？',
      content: '只删除本机录音文件，不影响其他记录。',
      success: function (m) {
        if (!m.confirm) return;
        var list = store.deleteFullRecord(that._itemId, idx);
        if (!list.length) that._currentFullRec = null;
        else if (!that._currentFullRec || that._currentFullRec.path !== list[0].path) that._currentFullRec = list[0];
        that.refreshFullHistory();
      }
    });
  },

  onToggleCheck: function (e) {
    var ci = Number(e.currentTarget.dataset.cidx);
    var arr = store.toggleCheck(this.data.detail.id, this.data.cueIdx, ci);
    this.setData({ checkedIdx: arr });
  },

  onUnload: function () {
    this._unloaded = true;
    clearInterval(this._recTimer);
    this.stopWaveTimer();
    this._segMode = false;
    this._abPending = false;
    if (this.data.recording) { try { this.rm.stop(); } catch (e) {} }
    try { if (this.origAudio) this.origAudio.destroy(); } catch (e) {}
    try { if (this.myAudio) this.myAudio.destroy(); } catch (e) {}
  }
}));
