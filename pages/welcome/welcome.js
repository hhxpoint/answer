const guard = require('../../utils/profile-guard.js');

Page(require('../../utils/page-share').withShare({
  data: {
    from: '',
    pfOpen: true,
  },

  onLoad(options) {
    guard.noteWelcomeShown();
    let from = '';
    try { from = options && options.from ? decodeURIComponent(options.from) : ''; } catch (e) { from = (options && options.from) || ''; }
    from = guard.sanitizeTarget(from);
    if (!from) from = guard.sanitizeTarget(guard.takeFrom());
    if (!from) from = '/pages/index/index';
    this._left = false;
    this.setData({ from, pfOpen: !guard.ready() });
  },

  onShow() {
    if (!this._left && guard.ready()) this.leave();
  },

  onUnload() {
    guard.clearFrom();
  },

  onSheetClose() {
    this.leave();
  },

  onSheetSaved() {
    try { wx.showToast({ title: '已保存', icon: 'none' }); } catch (e) {}
    this.leave();
  },

  leave() {
    if (this._left) return;
    this._left = true;
    const from = guard.sanitizeTarget(this.data.from) || '/pages/index/index';
    guard.passThrough();
    guard.clearFrom();
    this.setData({ pfOpen: false });
    let finished = false;
    const goHome = () => {
      if (finished) return;
      finished = true;
      wx.reLaunch({
        url: '/pages/index/index',
        fail: () => { try { wx.switchTab({ url: '/pages/index/index' }); } catch (e) {} },
      });
    };
    const fallbackTimer = setTimeout(goHome, 2000);
    if (fallbackTimer && typeof fallbackTimer.unref === 'function') fallbackTimer.unref();
    const done = () => { finished = true; clearTimeout(fallbackTimer); };
    wx.reLaunch({
      url: from,
      success: done,
      fail: () => {
        if (finished) return;
        wx.switchTab({
          url: from.split('?')[0],
          success: done,
          fail: goHome,
        });
      },
    });
  },
}));
