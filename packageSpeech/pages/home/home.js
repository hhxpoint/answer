var speechApi = require('../../utils/speech-api.js');
var store = require('../../utils/practice-store.js');
var metrics = require('../../utils/audio-metrics.js');

function decorateItems(items, progressMap, favs, onlyFav) {
  var prog = progressMap || {};
  var favList = Array.isArray(favs) ? favs : [];
  var out = [];
  (items || []).forEach(function (it) {
    if (onlyFav && favList.indexOf(it.id) < 0) return;
    var p = prog[it.id] || {};
    var practiced = p.cues ? Object.keys(p.cues).length : 0;
    var total = it.cueCount || 0;
    out.push(Object.assign({}, it, {
      durationText: metrics.formatTime(it.duration),
      practicedCues: practiced,
      fullCount: p.fullCount || 0,
      progressPct: total ? Math.min(100, Math.round(practiced * 100 / total)) : 0,
      isFav: favList.indexOf(it.id) >= 0
    }));
  });
  return out;
}

Page(require('../../../utils/page-share').withShare({
  data: {
    loading: true,
    errorMsg: '',
    categories: [],
    activeCategory: 'all',
    onlyFav: false,
    rawItems: [],
    items: [],
    updatedAt: '',
    stale: false,
    syncTip: ''
  },

  onLoad: function () {
    this._loaded = false;
    this.loadIndex(false);
  },

  onShow: function () {
    if (typeof getApp === 'function' && getApp().profileGuard && getApp().profileGuard.guard()) return;
    if (this._loaded) this.loadIndex(false, true);
  },

  onPullDownRefresh: function () {
    this.loadIndex(true).then(function () {
      wx.stopPullDownRefresh();
    }).catch(function () {
      wx.stopPullDownRefresh();
    });
  },

  loadIndex: function (force, silent) {
    var that = this;
    if (!silent) this.setData({ loading: !this.data.rawItems.length, errorMsg: '' });
    return speechApi.getIndex(!!force).then(function (res) {
      var idx = res.index || {};
      that._rawIndex = idx;
      var favs = store.getFavorites();
      var raw = (idx.items || []).filter(function (it) {
        return that.data.activeCategory === 'all' || it.category === that.data.activeCategory;
      });
      that.setData({
        loading: false,
        rawItems: raw,
        items: decorateItems(raw, store.getProgressMap(), favs, that.data.onlyFav),
        categories: idx.categories || [{ key: 'all', label: '全部' }],
        updatedAt: idx.updatedAt || '',
        stale: !!res.stale,
        syncTip: res.changed && silent ? '已同步服务端最新内容' : (res.stale ? '网络不可用，展示本地缓存' : '')
      });
      that._loaded = true;
    }).catch(function (err) {
      that.setData({ loading: false, errorMsg: (err && err.message) || '加载失败，请检查网络后重试' });
      throw err;
    });
  },

  onCategoryTap: function (e) {
    var key = e.currentTarget.dataset.key;
    this.setData({ activeCategory: key });
    var raw = ((this._rawIndex && this._rawIndex.items) || []).filter(function (it) {
      return key === 'all' || it.category === key;
    });
    this.setData({
      rawItems: raw,
      items: decorateItems(raw, store.getProgressMap(), store.getFavorites(), this.data.onlyFav)
    });
  },

  onToggleOnlyFav: function () {
    var next = !this.data.onlyFav;
    this.setData({
      onlyFav: next,
      items: decorateItems(this.data.rawItems, store.getProgressMap(), store.getFavorites(), next)
    });
  },

  onManualRefresh: function () {
    var that = this;
    wx.showLoading({ title: '同步内容中' });
    this.loadIndex(true).then(function () {
      wx.hideLoading();
      wx.showToast({ title: '已获取最新内容', icon: 'success' });
    }).catch(function () {
      wx.hideLoading();
    });
  },

  onToggleFav: function (e) {
    var id = e.currentTarget.dataset.id;
    var favs = store.toggleFavorite(id);
    this.setData({
      items: decorateItems(this.data.rawItems, store.getProgressMap(), favs, this.data.onlyFav)
    });
  },

  openPlayer: function (e) {
    var id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: '/packageSpeech/pages/player/player?itemId=' + encodeURIComponent(id) });
  },

  openPractice: function (e) {
    var id = e.currentTarget.dataset.id;
    var mode = e.currentTarget.dataset.mode || 'shadow';
    wx.navigateTo({
      url: '/packageSpeech/pages/practice/practice?itemId=' + encodeURIComponent(id) + '&mode=' + mode + '&cueIdx=0'
    });
  }
}));
