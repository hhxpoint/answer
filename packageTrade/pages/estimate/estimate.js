const catalog = require('../../utils/catalog.js');
const estimate = require('../../utils/estimate.js');
const storage = require('../../utils/storage.js');
const share = require('../../utils/share.js');

Page(require('../../../utils/page-share').withShare({
  onShow() {
    if (typeof getApp === 'function' && getApp().profileGuard && getApp().profileGuard.guard()) return;
  },

  data: {
    model: null,
    variant: null,
    conditions: estimate.CONDITIONS,
    batteries: estimate.BATTERIES,
    repairs: estimate.REPAIRS,
    accessories: estimate.ACCESSORIES,
    warranties: estimate.WARRANTY,
    screens: estimate.SCREENS,
    answers: Object.assign({}, estimate.DEFAULTS),
    result: null,
    photos: [],
    photoNote: '照片只保存在本机，不上传服务器',
    notFound: false,
    generating: false
  },

  onLoad: function (options) {
    const id = (options && options.id) || '';
    const variantId = (options && options.variant) || '';
    const model = catalog.getModel(id);
    if (!model) {
      this.setData({ notFound: true });
      return;
    }
    const variant = catalog.getVariant(model, variantId);
    wx.setNavigationBarTitle({ title: model.model });
    this.setData({
      model: model,
      variant: variant,
      answers: Object.assign({}, estimate.DEFAULTS)
    });
    this.recalc();
  },

  recalc: function () {
    if (!this.data.model || !this.data.variant) return;
    const result = estimate.calc(this.data.model, this.data.variant, this.data.answers);
    this.setData({ result: result });
  },

  selectOption: function (e) {
    const group = e.currentTarget.dataset.group;
    const id = e.currentTarget.dataset.id;
    if (!group || !id) return;
    const answers = Object.assign({}, this.data.answers);
    answers[group] = id;
    this.setData({ answers: answers }, () => this.recalc());
  },

    // ===== 暂时注释：估价输入区已隐藏，只保留分享 =====
    /*
  onCustomPrice: function (e) {
    const answers = Object.assign({}, this.data.answers, { customPrice: e.detail.value });
    this.setData({ answers: answers }, () => this.recalc());
  },

    */

    // ===== 暂时注释：估价输入区已隐藏，只保留分享 =====
    /*
  choosePhotos: function () {
    const that = this;
    const remain = 4 - this.data.photos.length;
    if (remain <= 0) return;
    const add = function (paths) {
      const photos = that.data.photos.concat(paths.filter(Boolean)).slice(0, 4);
      that.setData({ photos: photos });
    };
    if (wx.chooseMedia) {
      wx.chooseMedia({
        count: remain,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
        success: function (res) {
          add((res.tempFiles || []).map(function (f) { return f.tempFilePath; }));
        }
      });
      return;
    }
    wx.chooseImage({
      count: remain,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: function (res) { add(res.tempFilePaths || []); }
    });
  },

    */

    // ===== 暂时注释：估价输入区已隐藏，只保留分享 =====
    /*
  removePhoto: function (e) {
    const index = Number(e.currentTarget.dataset.index);
    const photos = this.data.photos.slice();
    photos.splice(index, 1);
    this.setData({ photos: photos });
  },

    */

  sharePayload: function () {
    const now = new Date();
    const dateText = (now.getMonth() + 1) + '月' + now.getDate() + '日';
    return {
      modelId: this.data.model.id,
      variantId: this.data.variant.id,
      answers: this.data.answers,
      dateText: dateText
    };
  },

  onShareAppMessage: function () {
    if (!this.data.model || !this.data.variant) {
      return { title: '游戏本二手估价', path: '/packageTrade/pages/home/home' };
    }
    const d = share.encode(this.sharePayload());
    const range = this.data.result && this.data.result.rangeText ? ' · ' + this.data.result.rangeText : '';
    return {
      title: this.data.model.brand + ' ' + this.data.model.model + range,
      path: '/packageTrade/pages/share/share?d=' + d,
      imageUrl: this.data.model.image
    };
  },

  goDetail: function () {
    if (this.data.model) {
      wx.navigateTo({ url: '/packageTrade/pages/detail/detail?id=' + this.data.model.id });
    }
  }
}));
