// 一路向晚 · 客户端模块对真实后端的联调测试
//
// 前面两个测试用的都是桩，验证的是页面逻辑；这一条验证的是**真实链路**：
//   utils/dusk-rank.js → https://hhxpoint.me/couple-api（Nginx → 5011 → SQLite）
//
// 需要一个临时账号的 token（由运维脚本在服务器上签出，测完即删）。
// 没设环境变量时自动跳过，保证这个文件留在仓库里不会误伤 CI。
//
// 运行：DUSK_TEST_TOKEN=xxx node tests/dusk-rank-live.test.js

const assert = require('assert');
const path = require('path');
const https = require('https');
const { URL } = require('url');

const TOKEN = process.env.DUSK_TEST_TOKEN || '';
if (!TOKEN) {
  console.log('SKIP: 未提供 DUSK_TEST_TOKEN，跳过联调测试');
  process.exit(0);
}

// ---------------------------------------------------------------- wx 桩（只做真实网络转发）
const store = { couple_token: TOKEN };

global.wx = {
  getStorageSync: (k) => (store[k] === undefined ? '' : store[k]),
  setStorageSync: (k, v) => { store[k] = v; },
  removeStorageSync: (k) => { delete store[k]; },
  login: (o) => o && o.fail && o.fail({ errMsg: 'no wx.login in test' }),
  request(opt) {
    let u;
    try {
      u = new URL(opt.url);
    } catch (e) {
      opt.fail && opt.fail({ errMsg: 'bad url' });
      return;
    }
    const body = opt.method && opt.method !== 'GET' ? JSON.stringify(opt.data || {}) : null;
    const headers = Object.assign({}, opt.header || {});
    if (body) headers['Content-Length'] = Buffer.byteLength(body);
    const req = https.request(
      { hostname: u.hostname, port: 443, path: u.pathname + u.search, method: opt.method || 'GET', headers, timeout: 20000 },
      (res) => {
        let buf = '';
        res.on('data', (c) => (buf += c));
        res.on('end', () => {
          let data = buf;
          try { data = JSON.parse(buf); } catch (e) { /* 保留原始文本 */ }
          opt.success && opt.success({ statusCode: res.statusCode, data: data });
        });
      }
    );
    req.on('timeout', () => { req.destroy(); opt.fail && opt.fail({ errMsg: 'timeout' }); });
    req.on('error', (e) => opt.fail && opt.fail({ errMsg: e.message }));
    if (body) req.write(body);
    req.end();
  },
};

const rank = require(path.join(__dirname, '..', 'utils', 'dusk-rank.js'));

let n = 0;
function ok(cond, label, extra) {
  n++;
  console.log((cond ? '  PASS  ' : '  FAIL  ') + label + (extra === undefined ? '' : '  ->  ' + JSON.stringify(extra)));
  if (!cond) process.exitCode = 1;
}

(async () => {
  // 1. 提交一局：字段必须齐全且类型正确
  const a = await rank.submitScore({ dist: 431, lit: 4, cause: 'night' });
  ok(!!a, '联调: 提交返回非 null');
  ok(a && a.dist === 431, '联调: 回显本轮里程', a && a.dist);
  ok(a && a.best >= 431, '联调: 最佳里程 >= 本轮', a && a.best);
  ok(a && a.rank >= 1, '联调: 名次是有效数字', a && a.rank);
  ok(a && typeof a.isNewBest === 'boolean', '联调: isNewBest 是布尔');
  ok(a && typeof a.rankDelta === 'number', '联调: rankDelta 是数字（页面靠它显示名次变化）', a && a.rankDelta);
  ok(a && a.total >= 1, '联调: 总人数有效', a && a.total);

  // 2. 再跑一局更远的：名次不该后退
  const b = await rank.submitScore({ dist: 888, lit: 6, cause: 'night' });
  ok(b && b.best >= 888, '联调: 刷新后最佳里程正确', b && b.best);
  ok(b && b.rank <= a.rank, '联调: 跑更远名次不应后退', { before: a.rank, after: b.rank });
  ok(b && b.isNewBest === true, '联调: 破纪录标记正确');

  // 3. 拉榜单：字段齐全、降序、能定位到自己
  const r = await rank.fetchRank(50);
  ok(!!r && Array.isArray(r.list), '联调: 榜单返回数组');
  ok(r && r.list.length >= 1, '联调: 榜单非空', r && r.list.length);
  const me = r && r.list.find((x) => x.dist === b.best);
  ok(!!me, '联调: 榜上能找到本局成绩');
  ok(me && me.nickname !== undefined && me.avatar !== undefined, '联调: 榜单带昵称与头像字段');
  ok(!JSON.stringify(r).includes('openid'), '联调: 不泄漏 openid');
  let desc = true;
  for (let i = 1; i < r.list.length; i++) if (r.list[i - 1].dist < r.list[i].dist) desc = false;
  ok(desc, '联调: 榜单里程降序');
  ok(r && r.me && r.me.rank >= 1, '联调: 我的名次可读', r && r.me && r.me.rank);

  // 4. 脏数据必须被拒（返回 null，不抛错）
  const bad = await rank.submitScore({ dist: 0 });
  ok(bad === null, '联调: 0 里程被拒且返回 null（不抛错）');
  const bad2 = await rank.submitScore({ dist: 999999 });
  ok(bad2 === null, '联调: 超范围里程被拒且返回 null');

  console.log(process.exitCode ? '\nRESULT: FAILED' : `\nRESULT: ALL PASS (${n} 项)`);
})();
