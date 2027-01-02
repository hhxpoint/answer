const api = require('../../utils/exam-api.js');
const store = require('../../utils/exam-store.js');
const share = require('../../utils/share.js');

Page(require('../../../utils/page-share').withShare({
  onShow() {
    if (typeof getApp === 'function' && getApp().profileGuard && getApp().profileGuard.guard()) return;
  },

  data: {
    loading: true,
    title: '',
    total: 0,
    answered: 0,
    correct: 0,
    cells: []
  },

  onLoad(options) {
    share.enableMenu();
    const key = (options && options.paper) || '';
    if (!key) {
      this.setData({ loading: false });
      return;
    }
    this.key = key;
    this.load();
  },

  load() {
    const that = this;
    api.loadPaper(this.key)
      .then(function (raw) {
        const paper = api.normalizePaper(raw);
        const prog = store.getProgress(paper.key);
        const answers = prog.answers || {};
        let answered = 0;
        let correct = 0;
        const cells = paper.questions.map(function (q, i) {
          const rec = answers[q.id];
          if (rec) {
            answered += 1;
            if (rec.correct) correct += 1;
          }
          return {
            i: i,
            no: i + 1,
            state: rec ? (rec.correct ? 'right' : 'wrong') : 'todo'
          };
        });
        that.setData({
          loading: false,
          title: paper.title,
          total: paper.questions.length,
          answered: answered,
          correct: correct,
          cells: cells
        });
      })
      .catch(function () {
        that.setData({ loading: false });
      });
  },

  jump(e) {
    const i = e.currentTarget.dataset.i;
    wx.setStorageSync('exam:jump', i);
    wx.navigateBack({ delta: 1 });
  },
  onShareAppMessage: function () {
    const s = share.practice(this.key, null, -1);
    return { title: '这套行测真题，来挑战一下', path: s.path, imageUrl: share.cover('practice') };
  },

  onShareTimeline: function () {
    return share.timeline(share.practice(this.key, null, -1), 'practice');
  }
}));
