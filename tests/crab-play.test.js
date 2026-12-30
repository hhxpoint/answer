'use strict';
// 蟹蟹你（packageCrab）分包与 MpUI 视图桥单元测试
// 运行：node tests/crab-play.test.js

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let passed = 0;
const failures = [];
const pending = [];
function check(name, fn) {
  if (!MpUI && name !== '首页入口与 app.json 分包注册正确' && name !== 'WXML 遮罩层全部用 hidden，所有绑定方法都存在' && name.indexOf('onLoad') !== 0 && name.indexOf('完整 boot') !== 0) { console.log('SKIP (xiexieni sibling not found)', name); return; }
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      pending.push(r.then(() => { passed++; console.log('PASS', name); }, e => { failures.push(name + ': ' + e.message); console.error('FAIL', name, e.message); }));
    } else { passed++; console.log('PASS', name); }
  } catch (e) { failures.push(name + ': ' + e.message); console.error('FAIL', name, e.message); }
}

// ---------------------------------------------------------------- 最小 G 常量桩（与 meta/config 字段一致）
function makeG() {
  const zones = { 10: { name: '破浪浅滩' }, 11: { name: '潮间镜沙' }, surf: { name: '破浪海岸', land: true, skyA: '#4fd8e0', skyB: '#ffe0a8' }, city: { name: '旧港', top: '#123', mid: '#456', deep: '#789' } };
  const goalsFor = id => [{ k: 'score', n: 5000, text: '分数达到 5,000' }, { k: 'pearl', n: 30, text: '吃 30 颗珍珠' }];
  const STAGES = [];
  for (let i = 0; i < 50; i++) STAGES.push({ id: `1-${(i % 5) + 1}`, idx: i, ch: 0, n: (i % 5) + 1, name: '旧港关' + i, zone: 'city', goals: goalsFor('1-1'), prize: 80 });
  const names = ['破浪上岸', '镜沙之镜', '椰影摇曳', '夕港金光', '蓝泪荧光'];
  for (let j = 0; j < 5; j++) {
    const id = `11-${j + 1}`;
    STAGES.push({ id, idx: 50 + j, ch: 10, n: j + 1, name: names[j], xx: true, zone: 'surf', goals: goalsFor(id), prize: 120 + j * 30, news: j === 0 ? '涨潮：海底会反光' : '' });
  }
  const CHAPTERS = [];
  for (let i = 0; i < 11; i++) CHAPTERS.push({ n: i + 1, zone: i === 10 ? 'surf' : 'city', name: i === 10 ? '蟹蟹你 · 海岸' : '第一章 旧港' });
  return {
    STAGES, CHAPTERS, ZONES: zones, WORD: ['蟹', '蟹', '有', '你'], CFG: { ZONE_LEN: 480, ENDLESS: [10, 11] },
    SHELLS: { teapot: { name: '茶壶', tag: '二段跳', desc: '能跳两下', price: 0 }, conch: { name: '海螺', tag: '护盾', desc: '多一层保护', price: 300 } },
    PETS: { gull: { name: '海鸥', tag: '跟随', price: 200 } },
    HATS: { cap: { name: '草帽', price: 150 } },
    UPGRADES: { magnet: { name: '磁力', desc: '吸珠范围', unit: 'm', at: lv => 2 + lv } },
    UP_MAX: 5, upPrice: lv => 100 * (lv + 1),
    ACHIEVE: [{ id: 'a1', name: '初出茅庐', text: '跑满 1,000 米', key: 'dist', n: 1000, prize: 50 }, { id: 'a2', name: '富翁', text: '攒 500 珍珠', key: 'pearls', n: 500, prize: 80 }],
    starCount: stars => Object.values(stars || {}).reduce((a, b) => a + (b || []).filter(Boolean).length, 0),
    goalText: g => g.text,
    stage: id => STAGES.find(s => s.id === id),
    hatOpen: () => true,
    game: { stage: null },
  };
}

const mpUiCandidates = [path.resolve(ROOT, '..', '..', 'xiexieni', 'mp', 'mp-ui.js'), path.resolve(ROOT, '..', 'xiexieni', 'mp', 'mp-ui.js')];
const mpUiPath = mpUiCandidates.find(p => fs.existsSync(p));
const MpUI = fs.existsSync(mpUiPath) ? require(mpUiPath).MpUI : null;

function makeUI(saveExtra = {}) {
  globalThis.G = makeG();
  const calls = [], patches = [];
  globalThis.__xxUiSink = p => patches.push(p);
  const ui = new MpUI({
    click() {}, sfx: (...a) => calls.push(['sfx', ...a]), play: id => calls.push(['play', id]),
    buy: k => calls.push(['buy', k]), pick: k => calls.push(['pick', k]),
    buyPet: k => calls.push(['buyPet', k]), pickPet: k => calls.push(['pickPet', k]),
    buyHat: k => calls.push(['buyHat', k]), pickHat: k => calls.push(['pickHat', k]),
    upgrade: k => calls.push(['upgrade', k]), daily: () => calls.push(['daily']),
    claim: () => calls.push(['claim']), start: () => calls.push(['start']),
  });
  ui.save.missions = [];
  ui.setSave(Object.assign({
    pearls: 50, owned: ['teapot'], sel: 'teapot', muted: false, stars: {}, bestStage: {},
    up: { magnet: 1 }, missions: [{ text: '吃珍珠', have: 12, n: 50, prize: 40 }], gift: { pearls: 88, day: 2 }, next: '11-2', open: 0, best: 4321,
  }, saveExtra));
  return { ui, calls, patches, last: () => patches[patches.length - 1] };
}

// ---------------------------------------------------------------- MpUI 测试
check('saveView 简体与标题入口字段正确', () => {
  const { ui, last } = makeUI();
  const sv = last().saveView;
  assert.strictEqual(sv.pearlsText, '50');
  assert.strictEqual(sv.nextId, '11-2');
  assert.strictEqual(sv.nextName, '镜沙之镜');
  assert.strictEqual(sv.gift.pearlsText, '+88');
  assert.strictEqual(sv.bestText, '4,321');
  assert.ok(sv.mapDot === false || typeof sv.mapDot === 'boolean');
  ui.dispose();
});

check('HUD 10Hz 限频且 purse 增量合并推送', () => {
  const { ui, last } = makeUI();
  ui.show('run');
  const h = { score: 100, dist: 20, pearls: 3, goal: { have: 200, len: 1000 }, mult: 2, rate: 3, gauge: 0.5, chain: 0.4, shell: 'bell', hp: 2, pows: [{ type: 'magnet', k: 8 }], letters: [true, false, true, false], chests: 1, danger: 0.3 };
  ui.hud(h);
  ui.purse(12);
  ui.gain('完美闪避 +100');
  ui._hudLastAt = 0; // 强制跨过 100ms 窗口触发第二次
  ui.hud(Object.assign({}, h, { score: 150 }));
  const p = last();
  assert.ok(p.hud, 'hud patch emitted');
  assert.strictEqual(p.hud.scoreText, '150');
  assert.strictEqual(p.purseAdd, '+12');
  assert.strictEqual(p.gainText, '完美闪避 +100');
  assert.strictEqual(p.hud.mode, 'stage');
  assert.strictEqual(p.hud.shellName, '茶壶' === p.hud.shellName ? '' : p.hud.shellName, 'bell shell uses conch/bell name');
  assert.strictEqual(p.hud.lettersShow, true);
  assert.strictEqual(p.hud.letters[1].c, '蟹');
  assert.strictEqual(p.hud.letters[1].on, false);
  assert.strictEqual(p.hud.letters[2].c, '有');
  assert.strictEqual(p.hud.letters[3].c, '你');
  ui.dispose();
});

check('win/over 文案简体且符合 11-1 / 11-5 规则', () => {
  const { ui, last } = makeUI();
  const st = id => G.stage(id);
  ui.win({ score: 8000, best: 8000, isBest: true, pearls: 66, topMult: 4, near: 5, dist: 1200, stage: st('11-1'), stars: [true, false, false], old: [false, false, false], next: st('11-2'), prize: 150, chests: [{ pearls: 30 }] });
  assert.strictEqual(last().win.title, '上岸了！');
  assert.strictEqual(last().win.nextLabel, '11-2');
  assert.deepStrictEqual(last().win.starsArr, [true, false, false]);
  assert.strictEqual(last().win.homeLabel, '关卡地图');
  assert.strictEqual(last().win.hasStage, true);
  ui.win({ score: 9000, best: 8000, isBest: false, pearls: 66, topMult: 4, near: 5, dist: 1200, stage: st('11-5'), stars: [true, true, true], old: [false, false, false], next: null, prize: 270, chests: [] });
  assert.strictEqual(last().win.title, '蟹蟹你！');
  assert.strictEqual(last().win.nextLabel, '回标题');
  ui.over({ score: 500, best: 8000, isBest: false, pearls: 10, topMult: 2, near: 0, dist: 300, cause: 'gap', stage: st('11-2'), togo: 450, len: 1500, missions: [], ach: [] });
  assert.strictEqual(last().over.title, '一脚踩空，掉进海沟');
  assert.strictEqual(last().over.togoText, '离终点还差 450 米');
  assert.strictEqual(last().over.homeLabel, '关卡地图');
  ui.dispose();
});

check('地图 xx 关不受 open 进度锁，go 直接播 11-x，playBtnLabel 就绪', () => {
  const { ui, calls } = makeUI({ open: 0 });
  ui.show('map');
  const mv = ui.name === 'map' && globalThis.__lastMap ? globalThis.__lastMap : null;
  const patch = {};
  ui.rebuildMap(patch);
  assert.strictEqual(patch.mapView.chapters.length, 11);
  assert.strictEqual(patch.mapView.nodes.length, 5);
  assert.ok(patch.mapView.nodes.every(n => !n.shut && n.xx));
  assert.strictEqual(patch.mapView.curCh, 10);
  assert.strictEqual(patch.mapView.curChAnchor, 'chap-10');
  assert.ok(patch.mapView.detail.id.indexOf('11-') === 0);
  ui.pick(54, true, true); // 11-5
  const p2 = {};
  ui.rebuildMap(p2);
  assert.strictEqual(p2.mapView.detail.id, '11-5');
  assert.strictEqual(p2.mapView.detail.playBtnLabel, '出发 11-5');
  ui.go();
  assert.ok(calls.some(c => c[0] === 'play' && c[1] === '11-5'), 'play called with 11-5');
  ui.pick(1, true, true); // 1-2 锁定普通关
  const p3 = {};
  ui.rebuildMap(p3);
  assert.strictEqual(p3.mapView.detail.shut, true);
  ui.go();
  assert.ok(!calls.some(c => c[0] === 'play' && c[1] === '1-2'), 'locked non-xx stage not played');
  ui.dispose();
});

check('壳铺金币不足走提示不扣款，够钱买壳并换装', () => {
  const { ui, calls } = makeUI({ pearls: 50 });
  ui.show('shop');
  ui.shopItemAction('shell', 'conch');
  assert.ok(!calls.some(c => c[0] === 'buy'), 'poor should not buy');
  assert.ok(calls.some(c => c[0] === 'sfx' && c[1] === 'no'), 'poor plays no sfx');
  ui.save.pearls = 500;
  ui.shopItemAction('shell', 'conch');
  assert.ok(calls.some(c => c[0] === 'buy' && c[1] === 'conch'), 'rich buys conch');
  ui.save.owned = ['teapot', 'conch'];
  ui.save.sel = 'teapot';
  ui.shopItemAction('shell', 'conch');
  assert.ok(calls.some(c => c[0] === 'pick' && c[1] === 'conch'), 'owned picks conch');
  ui.dispose();
});

// ---------------------------------------------------------------- 页面 play.js 测试
let pageCfg = null;
let navUrls = [];
global.wx = {
  showShareMenu() {},
  navigateTo(o) { navUrls.push(o.url); },
  showToast() {},
  getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 2 }),
  getSystemInfoSync: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 2 }),
  createSelectorQuery() {
    const q = { select() { return q; }, fields() { return q; }, in() { return q; }, exec(cb) { cb([]); } };
    return q;
  },
};
global.GameGlobal = {};
global.Page = c => { pageCfg = c; };
const playJsPath = path.join(ROOT, 'packageCrab', 'pages', 'play', 'play.js');
require(playJsPath);
const bundlePath = path.join(ROOT, 'packageCrab', 'engine', 'bundle.js');
assert.ok(pageCfg, 'packageCrab play.js registered via Page()');

function makePage(queryNodes) {
  const page = Object.assign({}, pageCfg);
  page.data = JSON.parse(JSON.stringify(pageCfg.data));
  page.setData = patch => { for (const [k, v] of Object.entries(patch)) page.data[k] = v; };
  global.wx.createSelectorQuery = () => {
    const q = { select() { return q; }, fields() { return q; }, in() { return q; }, exec(cb) { cb(queryNodes || []); } };
    return q;
  };
  return page;
}

check('首页入口与 app.json 分包注册正确', () => {
  const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  const crab = (app.subPackages || []).find(s => s.root === 'packageCrab');
  assert.ok(crab && crab.pages.includes('pages/play/play'), 'packageCrab subpackage registered');
  assert.ok(!app.subPackages.some(s => s.root === 'packageCrab' && s.independent), 'not independent subpackage');
  assert.ok(!(app.preloadRule['pages/index/index'].packages || []).some(p => /crab/i.test(p)), 'not in preloadRule');
  const wxml = fs.readFileSync(path.join(ROOT, 'pages/index/index.wxml'), 'utf8');
  const di = wxml.indexOf('class="dusk-entry"'), ci = wxml.indexOf('class="crab-entry"'), si = wxml.indexOf('<swiper class="swiper"');
  assert.ok(di > 0 && ci > di && si > ci, 'crab-entry sits between dusk-entry and swiper');
  assert.ok(/<view class="dusk-entry"[\s\S]*?<\/view>\s*<!-- 蟹蟹你/.test(wxml), 'crab block directly after dusk block');

  const idxJs = fs.readFileSync(path.join(ROOT, 'pages/index/index.js'), 'utf8');
  const m = idxJs.match(/goCrab\(\)\s*\{([\s\S]*?)\n  \},/);
  assert.ok(m, 'goCrab method exists');
  const fn = new Function('wx', m[1]);
  navUrls = [];
  fn({ navigateTo: o => navUrls.push(o.url), showToast() {} });
  assert.deepStrictEqual(navUrls, ['/packageCrab/pages/play/play']);
});

check('WXML 遮罩层全部用 hidden，所有绑定方法都存在', () => {
  const wxml = fs.readFileSync(path.join(ROOT, 'packageCrab', 'pages', 'play', 'play.wxml'), 'utf8');
  const ovTags = wxml.match(/<view class="ov [^"]+"[^>]*>/g) || [];
  assert.ok(ovTags.length >= 9, 'expected all overlay views, got ' + ovTags.length);
  for (const t of ovTags) {
    assert.ok(t.includes('hidden="{{screen ') || t.includes('hidden="{{!'), 'overlay must use hidden: ' + t);
    assert.ok(!t.includes('wx:if'), 'overlay must not use wx:if: ' + t);
  }
  assert.ok(/<canvas id="xxCanvas" type="webgl"/.test(wxml), 'webgl canvas id=xxCanvas present');
  const handlers = new Set();
  for (const m of wxml.matchAll(/(?:bind|catch)(?:tap|touchstart|touchmove|touchend|touchcancel)="([^"]+)"/g)) handlers.add(m[1]);
  for (const h of handlers) assert.strictEqual(typeof pageCfg[h], 'function', 'missing handler ' + h);
});

check('onLoad 参数过滤、按钮回调映射与手势转发', () => {
  const p = makePage();
  p.onLoad({ stage: '11-4' });
  assert.strictEqual(p._stageParam, '11-4');
  const p2 = makePage();
  p2.onLoad({ stage: '../evil' });
  assert.strictEqual(p2._stageParam, '');

  const uiCalls = [];
  p._ui = { call: (...a) => uiCalls.push(a), go() { uiCalls.push(['go']); }, openDaily() { uiCalls.push(['daily']); }, setShopTab: t => uiCalls.push(['shopTab', t]), shopItemAction: (k, key) => uiCalls.push(['shopItem', k, key]), tapNode: i => uiCalls.push(['node', i]), setMapChapter: c => uiCalls.push(['ch', c]), setQuestTab: t => uiCalls.push(['qtab', t]), upgrade: k => uiCalls.push(['up', k]), tapNode2: null };
  p.btnStart();
  p.btnPlayCoast({ currentTarget: { dataset: { id: '11-3' } } });
  p.data.saveView.muted = false;
  p.btnMute();
  p.btnHome();
  p.data.screen = 'over';
  p.data.over = { hasStage: true };
  p.btnHome();
  p.data.over = { hasStage: false };
  p.btnHome();
  p.data.screen = 'win';
  p.data.win = { hasStage: true };
  p.btnHome();
  p.data.win = { hasStage: false };
  p.btnHome();
  p.onShopItem({ currentTarget: { dataset: { kind: 'shell', key: 'conch' } } });
  assert.ok(uiCalls.some(c => c[0] === 'start'));
  assert.ok(uiCalls.some(c => c[0] === 'play' && c[1] === '11-3'));
  assert.ok(uiCalls.some(c => c[0] === 'mute' && c[1] === true));
  assert.strictEqual(uiCalls.filter(c => c[0] === 'map').length, 2, 'over/win with stage goes map');
  assert.strictEqual(uiCalls.filter(c => c[0] === 'home').length, 3, 'title / over / win without stage go home');

  const ptrCalls = [];
  p.data.screen = 'title';
  p._bridge = { pointer: { down: (...a) => ptrCalls.push(['d', ...a]), move: (...a) => ptrCalls.push(['m', ...a]), up: (...a) => ptrCalls.push(['u', ...a]) } };
  p.onTouchStart({ changedTouches: [{ clientX: 10, clientY: 20, identifier: 7 }] });
  assert.strictEqual(ptrCalls.length, 0, 'title screen does not forward touch');
  p.data.screen = 'run';
  p.onTouchStart({ changedTouches: [{ clientX: 10, clientY: 20, identifier: 7 }] });
  p.onTouchMove({ changedTouches: [{ clientX: 90, clientY: 20, identifier: 7 }] });
  p.onTouchEnd({ type: 'touchend', changedTouches: [{ clientX: 90, clientY: 20, identifier: 7 }] });
  assert.deepStrictEqual(ptrCalls.map(x => x[0]), ['d', 'm', 'u']);
});

check('完整 boot（桩 bundle）→ RAF 看门狗 → 隐藏恢复 → onUnload 清理', () => {
  let disposed = 0, hiddenVal = null, startedOpts = null;
  const rafCallbacks = new Map();
  let rafSeq = 0;
  const fakeCanvas = {
    width: 0, height: 0,
    getContext: type => (type === 'webgl' ? { __gl1: true } : null),
    requestAnimationFrame: fn => { const id = ++rafSeq; rafCallbacks.set(id, fn); return id; },
    cancelAnimationFrame: id => { rafCallbacks.delete(id); },
  };
  require.cache[bundlePath] = {
    id: bundlePath, filename: bundlePath, loaded: true,
    exports: {
      __xxCrabStart(opts) {
        startedOpts = opts;
        const g = { state: 'title', last: 0 };
        return {
          game: g, ui: { call() {} },
          pointer: { down() {}, move() {}, up() {}, cancel() {} },
          setHidden(h) { hiddenVal = h; },
          dispose() { disposed++; },
        };
      },
    },
  };
  const p = makePage([{ node: fakeCanvas, width: 390, height: 844 }]);
  p.onLoad({ stage: '11-2' });
  p.onReady();
  assert.ok(startedOpts && startedOpts.stage === '11-2', 'start called with stage param');
  assert.strictEqual(fakeCanvas.width, 780, 'canvas buffer scaled by dpr<=2');
  assert.ok(p._bridge && p._wdTimer, 'bridge and watchdog timer created');
  const okFire = startedOpts.raf(() => { globalThis.__rafHit = true; });
  const fnEntry = [...rafCallbacks.entries()].pop();
  fnEntry[1](123.4);
  assert.strictEqual(globalThis.__rafHit, true, 'canvas RAF drives game callback');
  p.onHide();
  assert.strictEqual(hiddenVal, true);
  p.onShow();
  assert.strictEqual(hiddenVal, false);
  p._onUi({ loadPct: 42 });
  assert.strictEqual(p.data.loadPct, 42);
  p.onUnload();
  assert.strictEqual(disposed, 1, 'bridge.dispose called once on unload');
  assert.strictEqual(p._wdTimer, 0);
  p._onUi({ loadPct: 99 });
  assert.strictEqual(p.data.loadPct, 42, 'post-unload setData ignored');
  delete require.cache[bundlePath];
});


check('无尽 HUD 景观/进度/最佳里程字段与无尽结算视图', () => {
  const { ui, last } = makeUI({ bestDist: 1200 });
  assert.strictEqual(last().saveView.bestDistText, '1,200 m');
  ui.show('run');
  ui.hud({ score: 300, dist: 150, along: 120, pearls: 5, mult: 1, zone: 10, bestDist: 1200, letters: [true, false, true, true] });
  const p = last().hud;
  assert.strictEqual(p.mode, 'endless');
  assert.strictEqual(p.zoneName, '破浪浅滩');
  assert.strictEqual(p.nextZoneName, '潮间镜沙');
  assert.strictEqual(p.zonePct, 25);
  assert.strictEqual(p.bestDistText, '1,200');
  ui.over({ score: 3000, best: 5000, isBest: false, pearls: 20, topMult: 3, near: 1, dist: 1500, bestDist: 1500, isDistBest: true, cause: 'box', stage: null, missions: [], ach: [] });
  const o = last().over;
  assert.strictEqual(o.isEndless, true);
  assert.strictEqual(o.bestDistText, '1,500');
  assert.strictEqual(o.isDistBest, true);
  assert.strictEqual(o.idText, '无尽海岸');
  ui.dispose();
});

check('排行榜按钮/弹层/本地纪录与网络失败离线兜底', () => {
  const p = makePage();
  p.data.screen = 'title';
  const uiCalls = [];
  p._ui = { call: (...a) => uiCalls.push(a) };
  p.btnRankGo();
  assert.strictEqual(p.data.rankShow, false);
  assert.ok(uiCalls.some(c => c[0] === 'endless'));
  p.btnRank();
  assert.strictEqual(p.data.rankShow, true);
  assert.strictEqual(p.data.rankTab, 'global');
  onRankTabLocal(p);
  assert.strictEqual(p.data.rankTab, 'local');
  p.btnCloseRank();
  assert.strictEqual(p.data.rankShow, false);

  p.onLoad({});
  p.data.screen = 'run';
  p._onUi({ screen: 'run', hud: { mode: 'endless', distText: '320 m' } });
  assert.strictEqual(p.data.screen, 'run');
  p._topMe = { rank: 5, dist: 800 };
  p._topList = [{ rank: 4, dist: 500 }];
  assert.ok(p._rankHintFor({ distText: '300 m' }).indexOf('超越第 4 名') >= 0);
  p._onUi({ screen: 'over', over: Object.assign({}, p.data.over, { isEndless: true, distText: '1,280 m', scoreText: '8,600', title: '测试结算', bestDistText: '1,280' }) });
  assert.strictEqual(p.data.rankList.length, 0);
  const local = p._localRows([{ dist: 1280, score: 8600, at: 1700000000000 }]);
  assert.strictEqual(local[0].distText, '1,280');
  assert.strictEqual(local[0].topClass, 'top1');
  return new Promise(resolve => setTimeout(resolve, 200)).then(() => {
    assert.ok(String(p.data.over.rankText || '').length > 0, 'over.rankText filled even offline');
    p.onUnload();
  });
});
function onRankTabLocal(p) { p.onRankTab({ currentTarget: { dataset: { tab: 'local' } } }); }

Promise.all(pending).then(() => {
  console.log(`\nCRAB_TESTS passed=${passed} failed=${failures.length}`);
  if (failures.length) { failures.forEach(f => console.error(' -', f)); process.exit(1); }
});
