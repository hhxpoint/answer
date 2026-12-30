var speechApi = require('../../utils/speech-api.js');
var store = require('../../utils/practice-store.js');
var metrics = require('../../utils/audio-metrics.js');

var CHECKS_FALLBACK = ['元音读饱满、尾音不吞掉', '意群停顿位置与原声一致', '重读词清晰突出'];

Page({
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
    this._unloaded = false;
    this.initPlayers();
    this.initRecorder();
    this.setData({ itemId: itemId, mode: mode });
    this.loadData(cueIdx);
  },

  initPlayers: function () {
    var that = this;
    this.origAudio = wx.createInnerAudioContext();
    this.origAudio.obeyMuteSwitch = false;
    this.myAudio = wx.createInnerAudioContext();
    this.myAudio.obeyMuteSwitch = false;

    this.origAudio.onTimeUpdate(function () {
      if (that._segMode && that.origAudio.currentTime >= that._segEnd) {
        that.origAudio.pause();
        that.setData({ abPlaying: '' });
        if (that._abPending && that.data.myAudio) {
          var rec = that.data.mode === 'shadow' ? that._shadowRec : that._currentFullRec;
          if (rec && rec.path) {
            that._abPending = false;
            setTimeout(function () { that.playMyAudio(); }, 260);
          }
        }
      }
    });
    this.origAudio.onEnded(function () {
      that.setData({ abPlaying: '' });
      if (that._abPending) {
        that._abPending = false;
        setTimeout(function () { that.playMyAudio(); }, 260);
      }
    });
    this.myAudio.onEnded(function () { that.setData({ abPlaying: '' }); });
    this.myAudio.onStop(function () { that.setData({ abPlaying: '' }); });
  },

  initRecorder: function () {
    var that = this;
    var rm = wx.getRecorderManager();
    this.rm = rm;
    rm.onStart(function () {
      if (that._unloaded) return;
      that._recStartMs = Date.now();
      that.setData({ recording: true, recSecondsText: '00:00', abPlaying: '' });
      that.stopAllAudio();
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
      var dur = Number(res && res.duration ? res.duration / 1000 : fallbackDur) || fallbackDur;
      var savedPath = store.persistRecordingFile(res.tempFilePath, that._itemId + '-' + that.data.mode + '-' + that.data.cueIdx);
      that.handleRecorded(savedPath, dur);
    });
    rm.onError(function (err) {
      clearInterval(that._recTimer);
      if (that._unloaded) return;
      that.setData({ recording: false });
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
    this.setData({ mode: m, abPlaying: '' });
    this.refreshCueState();
    this.computeOrigEnvelope();
  },

  gotoCue: function (e) {
    var idx = Number(e.currentTarget.dataset.idx);
    if (isNaN(idx)) return;
    this.stopAllAudio();
    this.setData({ cueIdx: idx, abPlaying: '' });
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

  stopAllAudio: function () {
    this._segMode = false;
    this._abPending = false;
    try { this.origAudio.pause(); } catch (e) {}
    try { this.myAudio.pause(); } catch (e) {}
    this.setData({ abPlaying: '' });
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
    this._segMode = true;
    this._segEnd = cue.end + 0.2;
    this._abPending = !!chainNext;
    var that = this;
    var rate = this.data.rate;
    this.origAudio.playbackRate = rate;
    if (this.origAudio.src) {
      try { this.origAudio.stop(); } catch (e) {}
      setTimeout(function () {
        if (that._unloaded) return;
        that.origAudio.seek(Math.max(0, cue.start - 0.05));
        that.origAudio.play();
      }, 60);
    }
    this.setData({ abPlaying: chainNext ? 'ab' : 'orig' });
  },

  playMyAudio: function () {
    var rec = this.data.mode === 'shadow' ? this._shadowRec : this._currentFullRec;
    if (!rec || !rec.path) {
      wx.showToast({ title: '请先录音', icon: 'none' });
      return;
    }
    var that = this;
    this._segMode = false;
    try { this.origAudio.pause(); } catch (e) {}
    this.myAudio.src = rec.path;
    this.myAudio.playbackRate = 1.0;
    setTimeout(function () {
      if (!that._unloaded) that.myAudio.play();
    }, 40);
    this.setData({ abPlaying: 'mine' });
  },

  playFullOrig: function () {
    this._segMode = false;
    this._abPending = false;
    this.origAudio.seek(0);
    this.origAudio.playbackRate = this.data.rate;
    this.origAudio.play();
    this.setData({ abPlaying: 'orig' });
  },

  onABCompare: function () {
    var rec = this.data.mode === 'shadow' ? this._shadowRec : this._currentFullRec;
    if (!rec || !rec.path) {
      wx.showToast({ title: '先录一遍再 AB 对比', icon: 'none' });
      return;
    }
    if (this.data.mode === 'shadow') this.playOrigSegment(true);
    else {
      var that = this;
      this._segMode = true;
      this._segEnd = (this._summary && this._summary.duration) || 9999;
      this._abPending = true;
      this.origAudio.seek(0);
      this.origAudio.playbackRate = this.data.rate;
      this.origAudio.play();
      this.setData({ abPlaying: 'ab' });
    }
  },

  onToggleRecord: function () {
    var that = this;
    if (this.data.recording) {
      try { this.rm.stop(); } catch (e) {}
      this.setData({ recording: false });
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
    try { this.origAudio.pause(); } catch (e2) {}
    this.myAudio.src = h.path;
    this.myAudio.play();
    this.setData({ abPlaying: 'mine' });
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
    this._segMode = false;
    this._abPending = false;
    if (this.data.recording) { try { this.rm.stop(); } catch (e) {} }
    try { if (this.origAudio) this.origAudio.destroy(); } catch (e) {}
    try { if (this.myAudio) this.myAudio.destroy(); } catch (e) {}
  }
});
