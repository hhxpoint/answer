const flags = require('../../utils/feature-flags.js');
const gp = require('../../utils/global-profile.js');
const profileGuard = require('../../utils/profile-guard.js');

Page(require('../../utils/page-share').withShare({
  data: {
    speechEnabled: !!flags.SPEECH_ENABLED,
    homeAvatar: '',
    homeNick: '',
    pfOpen: false,
  },

  onLoad() {
    this._refreshHomePf();
    this._gpOff = gp.subscribe(() => this._refreshHomePf());
  },

  onUnload() {
    if (typeof this._gpOff === 'function') { try { this._gpOff(); } catch (e) {} this._gpOff = null; }
  },

  onShow() {
    this._refreshHomePf();
    if (profileGuard.canAutoPromptHome() && !this.data.pfOpen) {
      profileGuard.markHomePromptShown();
      this.setData({ pfOpen: true });
    }
  },

  _refreshHomePf() {
    const p = gp.getLocalProfile() || {};
    if ((p.avatarUrl || '') !== this.data.homeAvatar || (p.nickName || '') !== this.data.homeNick) {
      this.setData({ homeAvatar: p.avatarUrl || '', homeNick: p.nickName || '' });
    }
  },

  openHomeProfile() {
    this.setData({ pfOpen: true });
  },

  onHomePfClose() {
    profileGuard.passThrough();
    this.setData({ pfOpen: false });
  },

  onHomePfSaved() {
    profileGuard.passThrough();
    this.setData({ pfOpen: false });
    this._refreshHomePf();
  },

  // 今天吃什么（纯本地菜谱模块）
  goRecipe() {
    wx.navigateTo({
      url: '/packageRecipe/pages/home/home'
    })
  },

  // 二手估价（本地工具）
  goTrade() {
    wx.navigateTo({
      url: '/packageTrade/pages/home/home'
    })
  },

  // 英文朗读发音（经典原声 + 本机跟读对比，录音仅本机）
  goSpeech() {
    if (!this.data.speechEnabled) return;
    wx.navigateTo({
      url: '/packageSpeech/pages/home/home',
      fail: function () {
        wx.showToast({ title: '模块加载失败，请重试', icon: 'none' });
      }
    });
  },

  // 公考题库（行测刷题 + 申论精练）
  // 注意：不能叫 goExam —— 下方「考研」卡片已占用该名字，同对象重复键会互相覆盖
  // 门禁：首次进入先补头像昵称（老用户已有资料，直接进）
  goGongkao() {
    const target = '/packageExam/pages/home/home';
    try {
      const identity = require('../../packageExam/utils/exam-identity.js');
      identity.enter(target);
    } catch (e) {
      // 兜底：身份/门禁模块异常时也必须能进题库，不能点了没反应
      console.error('[gongkao] enter failed', e);
      wx.navigateTo({
        url: target,
        fail: function () {
          wx.showToast({ title: '打开失败，请重试', icon: 'none' });
        }
      });
    }
  },

  // 一路向晚（休闲无尽跑酷 · three.js WebGL，独立分包按需加载）
  goDusk() {
    wx.navigateTo({
      url: '/packageDusk/pages/play/play',
      fail: function () {
        wx.showToast({ title: '打开失败，请重试', icon: 'none' });
      }
    })
  },

  // 蟹蟹你（竖版海滩跑酷 · 独立分包按需加载）
  goCrab() {
    wx.navigateTo({
      url: '/packageCrab/pages/play/play',
      fail: function () {
        wx.showToast({ title: '打开失败，请重试', icon: 'none' });
      }
    })
  },

  // 1. 开始答题 (因为是底部的 Tab 之一，必须用 switchTab)
  goQuiz() {
    wx.switchTab({
      url: '/pages/quiz/quiz'
    })
  },

  // 2. 搜索知识点 (因为是底部的 Tab 之一，必须用 switchTab)
  goSearch() {
    wx.switchTab({
      url: '/pages/search/search'
    })
  },

  // 3. 随机知识点 (跳转到详情页，非 Tab 页面，用 navigateTo 会自动产生返回键)
  // randomQA() {
  //   wx.navigateTo({
  //     url: '/pages/detail/detail'
  //   })
  // },

  // 4. 科学计算器 (跳转到计算器，非 Tab 页面，用 navigateTo 会自动产生返回键)
  goCalc() {
    wx.navigateTo({
      url: '/pages/calc/calc'
    })
  },

  

  // 新增的跳转函数
  goExam: function(e) {
    // 获取 wxml 中 data-type 传过来的值 ("408" 或 "math1")
    const type = e.currentTarget.dataset.type;
    
    wx.navigateTo({
      // 跳转到 exam 页面，顺便带上 type 参数
      url: `/packagetoken/pages/exam/exam?type=${type}`
    });
  },


  goAlgorithm() {
    wx.navigateTo({
      url: '/packagetoken/pages/algorithm/algorithm',
    })
  },

  // 1. 实现“发送给朋友”功能
  onShareAppMessage: function () {
    return {
      title: '故事的开始 - I had all the answers', // 分享显示的标题
      path: '/pages/index/index', // 用户点击分享链接后进入的页面路径
      imageUrl: '/assets/banner1.png' // 分享出的卡片图片，不填则默认截屏
    }
  },

  // 2. 实现“分享到朋友圈”功能
  onShareTimeline: function () {
    return {
      title: '故事的开始 - I had all the answers', // 朋友圈显示的标题
      query: 'id=share', // 点击朋友圈进入时带的参数
      imageUrl: '/assets/banner1.png' // 朋友圈显示的配图
    }
  },



  goWords: function() {
    wx.navigateTo({
      url: '/packagetoken/pages/word/word'
    })
  },

  goprocess: function() {
    wx.navigateTo({
      url: '/pages/process/process'
    })
  },

  goemotion: function() {
    wx.navigateTo({
      url: '/pages/emotion-analysis/emotion-analysis'
    })
  },


  golab: function() {
    wx.navigateTo({
      url: '/packagepdf/pages/lab/lab'
    })
  },


  gohash: function() {
    wx.navigateTo({
      url: '/packagepdf/pages/hash/hash'
    })
  },

  gomemo: function() {
    wx.navigateTo({
      url: '/packagepdf/pages/memo/memo'
    })
  },

  gopuzzle: function() {
    wx.navigateTo({
      url: '/packagepdf/pages/puzzle/puzzle'
    })
  },

  goimg2pdf: function() {
    wx.navigateTo({
      url: '/packagepdf/pages/img2pdf/img2pdf'
    })
  },

  goWeather: function() {
    wx.navigateTo({
      url: '/packageWeather/pages/weather/weather'
    })
  },


  got: function() {
    wx.navigateTo({
      url: '/particle/pages/t'
    })
  },

  
  goc: function() {
    wx.navigateTo({
      url: '/course/pages/course/course'
    })
  },

  // 教务在线 - 成绩查询
  goScores: function() {
    wx.navigateTo({
      url: '/packageJwzx/pages/scores/scores'
    })
  },

  // 教务在线 - 课表
  goJwzxTimetable: function() {
    wx.navigateTo({
      url: '/packageJwzx/pages/timetable/timetable'
    })
  },


  gob: function() {
    wx.navigateTo({
      url: '/bitcoin/pages/bitcoin/bitcoin'
    })
  },


  gor: function() {
    wx.navigateTo({
      url: '/resume/pages/resume/resume'
    })
  },

  goSport: function() {
    wx.navigateTo({
      url: '/packageSport/pages/sport/sport'
    })
  },

  goGithub: function() {
    wx.navigateTo({
      url: '/packageGithub/pages/journal/journal'
    })
  },

  goCoach: function() {
    wx.navigateTo({
      url: '/packageAI/pages/loader/index'
    })
  },

  goAR: function() {
    wx.navigateTo({
      url: '/packageAR/pages/ar/ar'
    })
  },

  goFinance: function() {
    wx.navigateTo({
      url: '/packageFinance/pages/index/index'
    })
  },

  goDetect: function() {
    wx.navigateTo({
      url: '/packageDetect/pages/detect/detect'
    })
  },

  // gocode: function() {
  //   wx.navigateTo({
  //     url: '/packagepdf/pages/code/code'
  //   })
  // },


}))