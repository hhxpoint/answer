// 全站分享兜底契约测试（朋友 + 朋友圈：补缺不覆盖、路径参数清洗、菜单开启）
const assert = require('assert');
const share = require('../utils/page-share.js');

let showMenuCalls = [];
global.wx = {
  showShareMenu: function (o) { showMenuCalls.push(o); },
};

function makePage(cfg, route, options) {
  const wrapped = share.wrapPageConfig(cfg);
  const page = Object.assign({}, wrapped, { route: route || '', options: options || {} });
  page.setData = function () {};
  return page;
}

(function run() {
  // 1) 未定义分享时自动补全，带当前页完整参数
  const p1 = makePage({}, 'packageSpeech/pages/practice/practice', { itemId: 'road-not-taken', mode: 'shadow', cueIdx: 2 });
  const s1 = p1.onShareAppMessage({ from: 'menu' });
  assert(s1.path === '/packageSpeech/pages/practice/practice?cueIdx=2&itemId=road-not-taken&mode=shadow', s1.path);
  assert(s1.title && s1.title.length > 0, 'default title non-empty');
  const t1 = p1.onShareTimeline();
  assert(t1.title.length > 0 && t1.query.indexOf('itemId=road-not-taken') >= 0 && t1.query.charAt(0) !== '?', 'timeline query ok');
  assert(!('path' in t1), 'timeline must not contain path');

  // 2) 过滤非法参数值与危险 key，超长截断保护
  const p2 = makePage({}, 'packageTrade/pages/detail/detail', {
    id: '9', bad: { a: 1 }, arr: [1, 2], empty: '', nil: null, 'bad key!': 'x',
    longv: 'a'.repeat(500), ok: true,
  });
  const s2 = p2.onShareAppMessage();
  assert(s2.path.indexOf('id=9') >= 0 && s2.path.indexOf('ok=true') >= 0, s2.path);
  assert(s2.path.indexOf('bad=') < 0 && s2.path.indexOf('arr=') < 0 && s2.path.indexOf('empty=') < 0, s2.path);
  assert(s2.path.length <= 600, 'path length capped: ' + s2.path.length);

  // 3) 特殊中转页外发统一落首页且不带内部 query
  ['pages/welcome/welcome', 'pages/loginscan/loginscan'].forEach(function (r) {
    const p = makePage({}, r, { from: 'x' });
    assert(p.onShareAppMessage().path === '/pages/index/index', r);
    assert(p.onShareTimeline().query === '', r + ' timeline query empty');
  });

  // 4) 已有好友分享保留文案并修复非斜杠路径；无 onShareTimeline 时朋友圈自动复用其 query
  const p4 = makePage({
    onShareAppMessage: function () { return { title: '我的专属卡片', path: 'packageDusk/pages/play/play?room=888', imageUrl: '/assets/banner1.png' }; },
  }, 'packageDusk/pages/play/play', {});
  assert(p4.onShareAppMessage().path === '/packageDusk/pages/play/play?room=888', p4.onShareAppMessage().path);
  assert(p4.onShareAppMessage().title === '我的专属卡片', 'custom title kept');
  const t4 = p4.onShareTimeline();
  assert(t4.query === 'room=888' && t4.title === '我的专属卡片' && t4.imageUrl === '/assets/banner1.png', JSON.stringify(t4));

  // 5) 已有 onShareTimeline 保留并去掉 query 前导 ?、剥离 path；异常处理
  const p5 = makePage({
    onShareTimeline: function () { return { title: '圈文案', query: '?a=1&b=2', path: '/wrong' }; },
  }, 'pages/quiz/quiz', {});
  const t5 = p5.onShareTimeline();
  assert(t5.query === 'a=1&b=2' && !('path' in t5), JSON.stringify(t5));
  const p5b = makePage({ onShareTimeline: function () { throw new Error('boom'); }, onShareAppMessage: function () { return { title: '友', path: '/pages/quiz/quiz?x=3' }; } }, 'pages/quiz/quiz', {});
  assert(p5b.onShareTimeline().query === 'x=3', 'throwing timeline falls back cleanly');

  // 6) 好友分享返回 null / 抛错 / 外部链接 → 全部兜底为合法页面路径
  const bad1 = makePage({ onShareAppMessage: function () { return null; } }, 'pages/calc/calc', {});
  assert(bad1.onShareAppMessage().path === '/pages/calc/calc');
  const bad2 = makePage({ onShareAppMessage: function () { throw new Error('x'); } }, 'pages/calc/calc', {});
  assert(bad2.onShareAppMessage().path.indexOf('/pages/calc/calc') === 0);
  const bad3 = makePage({ onShareAppMessage: function () { return { title: 'a', path: 'https://evil.com/x' }; } }, 'pages/calc/calc', {});
  assert(bad3.onShareAppMessage().path.indexOf('://') < 0, bad3.path);

  // 7) onShow 保留原逻辑并显式开启朋友+朋友圈菜单
  let called = 0;
  showMenuCalls = [];
  const p7 = makePage({ onShow: function () { called++; } }, 'pages/index/index', {});
  p7.onShow();
  assert(called === 1, 'original onShow called');
  assert(showMenuCalls.length === 1 && showMenuCalls[0].menus.indexOf('shareAppMessage') >= 0 && showMenuCalls[0].menus.indexOf('shareTimeline') >= 0, JSON.stringify(showMenuCalls));

  // 8) 异步 Promise 分享与幂等包装
  const asyncP = makePage({ onShareAppMessage: function () { return Promise.resolve({ title: '异步', path: 'pages/calc/calc?a=1' }); } }, 'pages/calc/calc', {});
  return asyncP.onShareAppMessage().then(function (r) {
    assert(r.path === '/pages/calc/calc?a=1' && r.title === '异步', JSON.stringify(r));
    assert(share.wrapPageConfig(share.wrapPageConfig({})).__pageShareWrapped === true);

    // 9) 静态红线：app.json 全部注册页要么包了 withShare，要么是独立分包内自包含两种分享方法
    const fs = require('fs');
    const path = require('path');
    const root = path.join(__dirname, '..');
    const appJson = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
    const all = [...appJson.pages];
    const indepRoots = new Set((appJson.subPackages || []).filter(s => s.independent).map(s => s.root));
    (appJson.subPackages || []).forEach(s => (s.pages || []).forEach(p => all.push(s.root + '/' + p)));
    const uncovered = [];
    all.forEach(r => {
      const src = fs.readFileSync(path.join(root, r + '.js'), 'utf8');
      const inIndep = [...indepRoots].some(rt => r.indexOf(rt + '/') === 0);
      const ok = inIndep
        ? (/onShareAppMessage\s*[:(]/.test(src) && /onShareTimeline\s*[:(]/.test(src))
        : src.indexOf('withShare(') >= 0;
      if (!ok) uncovered.push(r);
    });
    assert.strictEqual(all.length, 73);
    assert(!all.some(r => r.indexOf('chess/') === 0 || r.indexOf('packageCouple/') === 0), 'review build must not register chess or packageCouple');
    assert.strictEqual(uncovered.length, 0, 'uncovered share pages: ' + uncovered.join(','));
    console.log('PAGE_SHARE_UNIT_OK (all ' + all.length + ' registered pages covered)');
  });
})().catch(function (e) { console.error('PAGE_SHARE_UNIT_FAILED', e); process.exit(1); });
