// 全站页面分享兜底（朋友 + 朋友圈）：保留各页已有自定义分享，仅补缺方法、清洗路径参数并显式开启分享菜单
const HOME_PATH = '/pages/index/index';
const DEFAULT_TITLE = '故事的开始 - I had all the answers';

// 外发容易误导接收人的中转页，统一分享首页
const SHARE_AS_HOME = {
  'pages/welcome/welcome': true,
  'pages/loginscan/loginscan': true
};

const ROUTE_TITLES = {
  'pages/index/index': '机器学习问答',
  'pages/welcome/welcome': '个人资料设置',
  'pages/search/search': '搜索知识点',
  'pages/quiz/quiz': '开始答题',
  'pages/calc/calc': '计算器',
  'pages/user/user': '个人中心',
  'pages/loginscan/loginscan': '快捷登录',
  'pages/about/about': '关于作者',
  'pages/process/process': '图像处理',
  'pages/emotion-analysis/emotion-analysis': '语音情感分析',
  'pages/emotion-history/emotion-history': '语音情感分析',
  'packageTrade/pages/home/home': '二手估价',
  'packageTrade/pages/list/list': '游戏本行情',
  'packageTrade/pages/detail/detail': '游戏本详情',
  'packageTrade/pages/estimate/estimate': '生成估价单',
  'packageTrade/pages/poster/poster': '生成专属估价海报',
  'packageTrade/pages/my/my': '游戏本行情与估价',
  'packageTrade/pages/sources/sources': '数据与边界',
  'packageTrade/pages/share/share': '游戏本行情估价单',
  'packageRecipe/pages/home/home': '今天吃什么',
  'packageRecipe/pages/detail/detail': '菜谱详情',
  'packageRecipe/pages/fridge/fridge': '冰箱模式',
  'packageRecipe/pages/favorites/favorites': '我的收藏菜谱',
  'packageRecipe/pages/sources/sources': '图片来源与许可',
  'packagepdf/pages/hash/hash': '数独迷宫',
  'packagepdf/pages/lab/lab': '数字探索',
  'packagepdf/pages/puzzle/puzzle': '脑力风暴',
  'packagepdf/pages/img2pdf/img2pdf': '图片转PDF工具',
  'packagepdf/pages/memo/memo': '椰子记事',
  'packagetoken/pages/word/word': '背单词',
  'packagetoken/pages/algorithm/algorithm': '算法合集',
  'packagetoken/pages/exam/exam': '考研真题练习',
  'packageWeather/pages/weather/weather': '天气系统',
  'resume/pages/resume/resume': '简历制作小工具',
  'resume/pages/edit/edit': '简历制作小工具',
  'resume/pages/preview/preview': '简历制作小工具',
  'bitcoin/pages/bitcoin/bitcoin': 'Blockchain Explorer',
  'bitcoin/pages/news-detail/news-detail': '区块链新闻详情',
  'particle/pages/t': 'PIXEL PANTRY',
  'course/pages/course/course': '课程表',
  'course/pages/course-copy/course-copy': '一键复制课程表',
  'packageSport/pages/sport/sport': '运动打卡',
  'packageSport/pages/history/history': '运动记录',
  'packageSport/pages/detail/detail': '运动详情',
  'packageSport/pages/achievements/achievements': '运动成就',
  'packageGithub/pages/journal/journal': 'Paper Geek',
  'packageGithub/pages/article/article': '论文精读',
  'packageGithub/pages/conference/conference': '顶会荟萃',
  'packageGithub/pages/translate/translate': '学术翻译工具',
  'packageAI/pages/loader/index': 'AI 引擎',
  'packageGame/pages/coach/index': 'AI 姿态教练',
  'packageGame/pages/report/index': '运动练习报告',
  'packageAR/pages/ar/ar': 'AR 实景体验',
  'packageFinance/pages/index/index': '指数破壁',
  'packageDetect/pages/detect/detect': 'AI 目标检测',
  'packageJwzx/pages/login/login': '教务在线查询',
  'packageJwzx/pages/scores/scores': '教务成绩查询工具',
  'packageJwzx/pages/timetable/timetable': '教务课表查询工具',
  'packageExam/pages/home/home': '公考题库',
  'packageExam/pages/papers/papers': '公考历年真题',
  'packageExam/pages/practice/practice': '公考刷题练习',
  'packageExam/pages/card/card': '公考答题卡',
  'packageExam/pages/section/section': '公考专项练习',
  'packageExam/pages/wrong/wrong': '公考错题本',
  'packageExam/pages/report/report': '公考学习报告',
  'packageExam/pages/essay-home/essay-home': '申论精练',
  'packageExam/pages/essay-practice/essay-practice': '申论作答练习',
  'packageExam/pages/essay-review/essay-review': '申论要点自评',
  'packageDusk/pages/play/play': '一路向晚 — 拾光点灯看晚霞',
  'packageCrab/pages/play/play': '蟹蟹你 — 看你能跑多远！',
  'packageSpeech/pages/home/home': '英文朗读发音练习',
  'packageSpeech/pages/player/player': '英文原声精听',
  'packageSpeech/pages/practice/practice': '英文朗读跟读练习'
};

function rootGlobal() {
  if (typeof globalThis !== 'undefined') return globalThis;
  if (typeof global !== 'undefined') return global;
  return null;
}

function currentRoute(page) {
  const r = page && page.route ? String(page.route) : '';
  return r.replace(/^\/+/, '').split('?')[0];
}

function cleanQueryFromOptions(options) {
  if (!options || typeof options !== 'object') return '';
  const parts = [];
  let total = 0;
  Object.keys(options).sort().forEach(function (k) {
    if (parts.length >= 12) return;
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(k)) return;
    const v = options[k];
    if (v === undefined || v === null || v === '') return;
    const t = typeof v;
    if (t !== 'string' && t !== 'number' && t !== 'boolean') return;
    const pair = encodeURIComponent(k) + '=' + encodeURIComponent(String(v).slice(0, 180));
    if (pair.length > 240 || total + pair.length + 1 > 450) return;
    total += pair.length + 1;
    parts.push(pair);
  });
  return parts.join('&');
}

function normalizeFriendPath(rawPath, fallbackPath) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return fallbackPath;
  let p = rawPath.trim();
  if (p.length > 1024 || p.indexOf('://') >= 0 || p.indexOf('\\') >= 0 || p.indexOf('//') === 0) return fallbackPath;
  p = '/' + p.replace(/^\/+/, '');
  if (p.length <= 1) return fallbackPath;
  return p;
}

function defaultFriendShare(page) {
  const r = currentRoute(page);
  const special = !!SHARE_AS_HOME[r];
  const target = special || !r ? 'pages/index/index' : r;
  const qs = special ? '' : cleanQueryFromOptions(page && page.options);
  const title = (special ? '机器学习问答' : (ROUTE_TITLES[r] || DEFAULT_TITLE));
  return { title: title, path: '/' + target + (qs ? '?' + qs : '') };
}

function normalizeFriendResult(res, page) {
  const fb = defaultFriendShare(page);
  if (!res || typeof res !== 'object') return fb;
  const out = Object.assign({}, res);
  out.path = normalizeFriendPath(out.path, fb.path);
  if (typeof out.title !== 'string' || !out.title.trim()) out.title = fb.title;
  if (out.title.length > 60) out.title = out.title.slice(0, 60);
  return out;
}

function cleanTimelineQuery(q) {
  return String(q || '').replace(/^[?\s]+/, '').trim().slice(0, 512);
}

function normalizeTimelineResult(res, page) {
  const base = normalizeFriendResult(null, page);
  if (!res || typeof res !== 'object') return { title: base.title, query: cleanTimelineQuery(base.path.split('?')[1] || '') };
  const out = Object.assign({}, res);
  delete out.path;
  if (typeof out.title !== 'string' || !out.title.trim()) out.title = base.title;
  if (out.title.length > 60) out.title = out.title.slice(0, 60);
  out.query = cleanTimelineQuery(out.query);
  return out;
}

function enableShareMenu() {
  try {
    if (typeof wx !== 'undefined' && wx && typeof wx.showShareMenu === 'function') {
      wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
    }
  } catch (e) {}
}

// 未单独定义朋友圈时复用好友分享的标题/配图/路径参数（保留房间号、商品 id 等关键参数）
function defaultTimelineFor(page) {
  let title = '';
  let query = '';
  let imageUrl = '';
  try {
    const fr = page && typeof page.onShareAppMessage === 'function' ? page.onShareAppMessage.call(page) : null;
    if (fr && typeof fr === 'object' && typeof fr.then !== 'function') {
      if (fr.title) title = String(fr.title);
      if (typeof fr.imageUrl === 'string' && fr.imageUrl) imageUrl = fr.imageUrl;
      const p = typeof fr.path === 'string' ? fr.path : '';
      const qi = p.indexOf('?');
      if (qi >= 0) query = p.slice(qi + 1);
    }
  } catch (err) {}
  const fb = normalizeFriendResult(null, page);
  const out = { title: title || fb.title, query: cleanTimelineQuery(query || fb.path.split('?')[1] || '') };
  if (imageUrl) out.imageUrl = imageUrl;
  return out;
}

function wrapPageConfig(config) {
  if (!config || typeof config !== 'object' || config.__pageShareWrapped) return config;
  const cfg = Object.assign({}, config);
  const origShow = cfg.onShow;
  const origMsg = typeof cfg.onShareAppMessage === 'function' ? cfg.onShareAppMessage : null;
  const origTl = typeof cfg.onShareTimeline === 'function' ? cfg.onShareTimeline : null;

  cfg.onShareAppMessage = function (e) {
    if (!origMsg) return defaultFriendShare(this);
    let res = null;
    try { res = origMsg.call(this, e); } catch (err) { res = null; }
    if (res && typeof res.then === 'function') {
      const self = this;
      return res.then(function (v) { return normalizeFriendResult(v, self); }, function () { return defaultFriendShare(self); });
    }
    return normalizeFriendResult(res, this);
  };

  cfg.onShareTimeline = function (e) {
    if (origTl) {
      let res = null;
      try { res = origTl.call(this, e); } catch (err) { res = null; }
      if (res && typeof res.then === 'function') {
        const self = this;
        return res.then(function (v) { return normalizeTimelineResult(v, self); }, function () { return defaultTimelineFor(self); });
      }
      if (res === null) return defaultTimelineFor(this);
      return normalizeTimelineResult(res, this);
    }
    return defaultTimelineFor(this);
  };

  cfg.onShow = function () {
    try {
      return origShow ? origShow.apply(this, arguments) : undefined;
    } finally {
      enableShareMenu();
    }
  };

  cfg.__pageShareWrapped = true;
  return cfg;
}

module.exports = {
  HOME_PATH: HOME_PATH,
  SHARE_AS_HOME: SHARE_AS_HOME,
  withShare: wrapPageConfig,
  wrapPageConfig: wrapPageConfig,
  defaultFriendShare: defaultFriendShare,
  cleanQueryFromOptions: cleanQueryFromOptions
};
