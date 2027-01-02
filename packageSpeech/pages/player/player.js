var speechApi = require('../../utils/speech-api.js');
var store = require('../../utils/practice-store.js');
var metrics = require('../../utils/audio-metrics.js');

var RATES = [0.6, 0.75, 0.85, 1.0, 1.15];

Page(require('../../../utils/page-share').withShare({
  data: {
    itemId: '',
    loading: true,
    errorMsg: '',
    detail: null,
    activeIdx: 0,
    playing: false,
    currentTime: 0,
    duration: 0,
    currentText: '00:00',
    totalText: '00:00',
    rate: 1.0,
    rates: RATES,
    loopOne: false,
    showZh: true,
    showTip: true,
    followScroll: true,
    scrollId: '',
    cueEnvelopes: {},
    audioReady: false
  },

  onLoad: function (options) {
    var itemId = (options && options.itemId) || '';
    var cueIdx = options && options.cueIdx != null ? Number(options.cueIdx) : 0;
    this._initCueIdx = isNaN(cueIdx) ? 0 : cueIdx;
    this._lastSeekAt = 0;
    this._pendingSeek = null;
    this._canPlay = false;
    this._loopEnd = 0;
    this._loopStart = 0;
    this.setData({ itemId: itemId });
    if (!itemId) {
      this.setData({ loading: false, errorMsg: '缺少篇目参数' });
      return;
    }
    this.initAudio();
    this.loadDetail();
  },

  onShow: function () {
    if (typeof getApp === 'function' && getApp().profileGuard && getApp().profileGuard.guard()) return;
  },

  initAudio: function () {
    var that = this;
    var a = wx.createInnerAudioContext();
    a.obeyMuteSwitch = false;
    this.audio = a;
    a.onCanplay(function () {
      that._canPlay = true;
      if (that._pendingSeek != null) {
        a.seek(that._pendingSeek);
        that._pendingSeek = null;
      }
      if (that.data.duration <= 0 && a.duration > 0) {
        that.setData({ duration: a.duration, totalText: metrics.formatTime(a.duration) });
      }
    });
    a.onPlay(function () { that.setData({ playing: true }); });
    a.onPause(function () { that.setData({ playing: false }); });
    a.onStop(function () { that.setData({ playing: false }); });
    a.onEnded(function () {
      if (that.data.loopOne) {
        that.seekAndPlay(that._loopStart);
      } else {
        that.setData({ playing: false });
      }
    });
    a.onError(function (e) {
      that.setData({ playing: false });
      wx.showToast({ title: '音频播放失败', icon: 'none' });
    });
    a.onTimeUpdate(function () {
      var t = a.currentTime || 0;
      if (that.data.loopOne && t >= that._loopEnd - 0.03) {
        if (Date.now() - that._lastSeekAt > 600) {
          that.seekAndPlay(that._loopStart);
        }
        return;
      }
      var d = that.data;
      var idx = metrics.findActiveCue(d.detail ? d.detail.cues : [], t);
      var patch = { currentTime: t, currentText: metrics.formatTime(t) };
      if (!d.duration && a.duration) {
        patch.duration = a.duration;
        patch.totalText = metrics.formatTime(a.duration);
      }
      if (idx >= 0 && idx !== d.activeIdx) {
        patch.activeIdx = idx;
        if (d.followScroll) patch.scrollId = 'cue-' + idx;
      }
      that.setData(patch);
    });
  },

  loadDetail: function () {
    var that = this;
    speechApi.getIndex(false).then(function (res) {
      var items = (res.index && res.index.items) || [];
      var summary = null;
      for (var i = 0; i < items.length; i++) {
        if (items[i].id === that.data.itemId) { summary = items[i]; break; }
      }
      if (!summary) throw new Error('服务端篇目列表中未找到该篇目（可能已下架）');
      that._summary = summary;
      return speechApi.getItem(summary, false);
    }).then(function (detail) {
      detail.cues = (detail.cues || []).map(function (c, i) {
        c.duration = Math.max(0.1, c.end - c.start);
        c.wpm = metrics.computeWpm(c.text, c.duration);
        return c;
      });
      var initIdx = Math.min(detail.cues.length - 1, Math.max(0, that._initCueIdx));
      that.setData({
        detail: detail,
        loading: false,
        duration: detail.duration || 0,
        totalText: metrics.formatTime(detail.duration || 0),
        activeIdx: initIdx
      });
      that.prepareAudio(detail, that._summary);
      var loopIdx = detail.cues[initIdx] ? initIdx : 0;
      that._loopStart = detail.cues[loopIdx].start;
      that._loopEnd = detail.cues[loopIdx].end + 0.18;
      if (that._autoPlay) that.seekAndPlay(detail.cues[initIdx].start);
    }).catch(function (err) {
      that.setData({ loading: false, errorMsg: (err && err.message) || '篇目加载失败' });
    });
  },

  prepareAudio: function (detail, summary) {
    var that = this;
    speechApi.downloadAudio({
      id: detail.id,
      audioHash: detail.audioHash,
      rev: detail.rev,
      audioUrl: detail.audioUrl
    }).then(function (local) {
      that._localAudio = local;
      that.audio.src = local;
      that.setData({ audioReady: true });
    }).catch(function () {
      that.audio.src = detail.audioUrl;
      that.setData({ audioReady: true });
    });
  },

  seekTo: function (sec) {
    var t = Math.max(0, Math.min(sec, this.data.duration || sec));
    if (this._canPlay) this.audio.seek(t);
    else this._pendingSeek = t;
    this.setData({ currentTime: t, currentText: metrics.formatTime(t) });
  },

  seekAndPlay: function (sec) {
    this._lastSeekAt = Date.now();
    this.seekTo(sec);
    this.audio.play();
  },

  togglePlay: function () {
    if (!this.data.detail) return;
    if (this.data.playing) {
      this.audio.pause();
    } else {
      var idx = this.data.activeIdx;
      var cues = this.data.detail.cues;
      if (this.data.loopOne && cues[idx]) {
        this.seekAndPlay(cues[idx].start);
      } else {
        this.audio.play();
      }
    }
  },

  onSeekChange: function (e) {
    var t = Number(e.detail.value) || 0;
    this._lastSeekAt = Date.now();
    this.seekTo(t);
  },

  playCue: function (idx, forcePlay) {
    var cues = this.data.detail && this.data.detail.cues;
    if (!cues || !cues[idx]) return;
    this._loopStart = cues[idx].start;
    this._loopEnd = cues[idx].end + 0.18;
    this.setData({ activeIdx: idx, scrollId: this.data.followScroll ? 'cue-' + idx : this.data.scrollId });
    if (forcePlay || this.data.playing || this.data.loopOne) {
      this.seekAndPlay(cues[idx].start);
    } else {
      this.seekTo(cues[idx].start);
    }
  },

  onCueTap: function (e) {
    var idx = Number(e.currentTarget.dataset.idx);
    this.playCue(idx, false);
  },

  onPrevCue: function () {
    this.playCue(Math.max(0, this.data.activeIdx - 1), false);
  },

  onNextCue: function () {
    var maxIdx = this.data.detail ? this.data.detail.cues.length - 1 : 0;
    this.playCue(Math.min(maxIdx, this.data.activeIdx + 1), false);
  },

  onRateTap: function (e) {
    var r = Number(e.currentTarget.dataset.rate) || 1;
    this.audio.playbackRate = r;
    this.setData({ rate: r });
  },

  onToggleLoop: function () {
    var next = !this.data.loopOne;
    this.setData({ loopOne: next });
    if (next) {
      var c = this.data.detail.cues[this.data.activeIdx];
      if (c) {
        this._loopStart = c.start;
        this._loopEnd = c.end + 0.18;
        this.seekAndPlay(c.start);
      }
    }
  },

  onCueLoop: function (e) {
    var idx = Number(e.currentTarget.dataset.idx);
    this.setData({ loopOne: true });
    this.playCue(idx, true);
  },

  onToggleZh: function () { this.setData({ showZh: !this.data.showZh }); },
  onToggleTip: function () { this.setData({ showTip: !this.data.showTip }); },
  onToggleFollow: function () { this.setData({ followScroll: !this.data.followScroll }); },

  onRetryAudio: function () {
    if (this._localAudio) this.audio.src = this._localAudio;
    else if (this.data.detail) this.audio.src = this.data.detail.audioUrl;
  },

  goPractice: function (e) {
    var mode = e.currentTarget.dataset.mode || 'shadow';
    var idx = this.data.activeIdx;
    wx.navigateTo({
      url: '/packageSpeech/pages/practice/practice?itemId=' + encodeURIComponent(this.data.itemId) +
        '&mode=' + mode + '&cueIdx=' + idx
    });
  },

  onUnload: function () {
    try { if (this.audio) this.audio.destroy(); } catch (e) {}
  }
}));
