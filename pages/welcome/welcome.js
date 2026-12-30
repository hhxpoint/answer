const guard = require('../../utils/profile-guard.js');

Page({
  data: {
    from: '',
    pfOpen: true,
  },

  onLoad(options) {
    let from = '';
    try { from = options && options.from ? decodeURIComponent(options.from) : ''; } catch (e) { from = (options && options.from) || ''; }
    if (!from || from.indexOf('/') !== 0 || from.indexOf('/pages/welcome') === 0) from = guard.takeFrom();
    if (!from || from.indexOf('/pages/welcome') === 0) from = '/pages/index/index';
    this.setData({ from, pfOpen: true });
  },

  onUnload() {
    guard.clearFrom();
  },

  onSheetClose() {
    this.leave();
  },

  onSheetSaved() {
    try { wx.showToast({ title: '已保存，全网通用', icon: 'none' }); } catch (e) {}
    this.leave();
  },

  leave() {
    if (this._left) return;
    this._left = true;
    const from = this.data.from || '/pages/index/index';
    guard.clearFrom();
    let finished = false;
    const fallbackTimer = setTimeout(() => {
      if (finished) return;
      finished = true;
      wx.reLaunch({
        url: '/pages/index/index',
        fail: () => wx.switchTab({ url: '/pages/index/index' }),
      });
    }, 1800);
    const done = () => { finished = true; clearTimeout(fallbackTimer); };
    wx.reLaunch({
      url: from,
      success: done,
      fail: () => {
        clearTimeout(fallbackTimer);
        if (finished) return;
        finished = true;
        wx.switchTab({
          url: from,
          fail: () => {
            wx.reLaunch({
              url: '/pages/index/index',
              fail: () => wx.switchTab({ url: '/pages/index/index' }),
            });
          },
        });
      },
    });
  },
});
