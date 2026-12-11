// 一路向晚 · canvas 节点查询的故障仿真测试
//
// 复现真机现场：wx.createSelectorQuery().in(this) 的 exec 回调静默不触发，
// 页面永远停在 0%「读取画布」。验证 play.js 的多策略轮询 + 超时看门狗能：
//   A) 某一轮挂住时，自动换下一种策略并在 1s 内拿到节点；
//   B) 全部策略都挂住时，约 6s 内明确失败（而不是无限干等）；
//   C) 正常设备第一轮就成功，不引入额外延迟。
//
// 运行：node tests/dusk-canvas-query.test.js

const assert = require('assert');
const path = require('path');

// ---------------------------------------------------------------- wx / Page 桩
let queriesIssued = 0;
let onExec = () => {};

function makeQuery() {
  queriesIssued++;
  const n = queriesIssued;
  const q = {
    select() { return q; },
    fields() { return q; },
    in() { return q; },
    exec(cb) { onExec(n, cb); },
  };
  return q;
}

global.wx = {
  createSelectorQuery: makeQuery,
  getWindowInfo: () => ({
    windowWidth: 390,
    windowHeight: 844,
    pixelRatio: 2,
    safeArea: { top: 0, left: 0, right: 390, bottom: 844 },
  }),
  onError() {},
  onUnhandledRejection() {},
};

let cfg = null;
global.Page = (c) => { cfg = c; };

require(path.join(__dirname, '..', 'packageDusk', 'pages', 'play', 'play.js'));
assert.ok(cfg, 'play.js 应通过 Page() 注册配置');

function makePage() {
  const page = Object.assign({}, cfg);
  page.data = JSON.parse(JSON.stringify(cfg.data));
  page.setData = function (patch, cb) {
    Object.assign(this.data, patch);
    if (typeof cb === 'function') cb();
  };
  // 拦截真正的游戏启动：本测试只关心"能不能拿到 canvas 节点"
  page._started = null;
  page.startGame = function (canvas, w, h) {
    this._started = { canvas, w, h };
  };
  return page;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function scenarioA() {
  // 第 1 次查询挂住（模拟 in(this) 静默失败），第 2 次正常返回
  queriesIssued = 0;
  onExec = (n, cb) => {
    if (n === 1) return; // 静默：不回调
    setImmediate(() => cb([{ node: { fake: true }, width: 390, height: 844 }]));
  };

  const page = makePage();
  let t0 = 0;
  page.startGame = function (canvas, w, h) {
    this._started = { canvas, w, h };
    this._t = Date.now() - t0;
  };
  page.onLoad({});
  t0 = Date.now();
  page.onReady();
  await wait(1000);
  const cost = page._t || 99999;

  assert.ok(page._started, 'A: 第 1 轮挂住后应能换策略拿到节点');
  assert.strictEqual(page._started.w, 390, 'A: 应带上查询到的宽度');
  assert.ok(cost < 1000, `A: 恢复耗时 ${cost}ms 应远小于 1s`);
  assert.ok(page._qLog.some((x) => /回调未触发/.test(x)), 'A: 诊断日志应记录到回调未触发');
  console.log(`  场景A 通过：${cost}ms 恢复，共查询 ${queriesIssued} 次`);
  console.log(`    日志：${page._qLog.join(' | ')}`);
}

async function scenarioB() {
  // 所有轮次全部静默：必须在有限时间内失败，不能永远停在 0%
  queriesIssued = 0;
  onExec = () => {};

  const page = makePage();
  page.onLoad({});
  const t0 = Date.now();
  page.onReady();
  await wait(6800);
  const cost = Date.now() - t0;

  assert.strictEqual(page.data.failed, true, 'B: 全部失败时必须进入失败兜底页');
  assert.ok(/timeout|节点/.test(page.data.errorMsg || ''), 'B: 错误信息应说明节点获取超时');
  assert.ok(cost < 7000, `B: 应在 7s 内失败，实际 ${cost}ms`);
  assert.ok(page.data.pct === 0 || page.data.pct < 16, 'B: 进度应可见地停在 0% 阶段');
  console.log(`  场景B 通过：${cost}ms 明确失败，查询 ${queriesIssued} 次`);
  console.log(`    错误：${String(page.data.errorMsg).replace(/\n/g, ' / ')}`);
}

async function scenarioC() {
  // 正常设备：第一轮立即成功，不应有额外等待
  queriesIssued = 0;
  onExec = (n, cb) => {
    setImmediate(() => cb([{ node: { fake: true }, width: 390, height: 844 }]));
  };

  const page = makePage();
  page.onLoad({});
  const t0 = Date.now();
  page.onReady();
  // 首轮成功的判定点是 startGame 被同步调用（setImmediate 后），所以等一小会儿再断言
  await wait(60);
  const cost = Date.now() - t0;

  assert.ok(page._started, 'C: 正常设备第一轮应拿到节点');
  assert.strictEqual(queriesIssued, 1, 'C: 正常路径不应多余重试');
  assert.ok(cost < 200, `C: 正常路径耗时应 < 200ms，实际 ${cost}ms`);
  console.log(`  场景C 通过：${cost}ms 首轮成功，查询 ${queriesIssued} 次`);
}

(async () => {
  console.log('dusk canvas 查询 · 故障仿真');
  await scenarioC();
  await scenarioA();
  await scenarioB();
  console.log('\n全部通过 ✔');
})().catch((e) => {
  console.error('\n失败 ✘', e && e.message);
  process.exit(1);
});
