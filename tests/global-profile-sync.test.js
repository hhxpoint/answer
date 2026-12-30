// 全局资料同步集成测试：真实 utils/global-profile.js + 桩 wx 网络/文件系统 + 真实 Crab 页面逻辑
// 覆盖：
//   1. 微信 chooseAvatar 的 http://tmp 临时头像必须读成 base64 上传（旧 bug 是 http:// 直接丢弃）；
//   2. 头像读取失败不拖垮昵称 POST；
//   3. 任意页面保存 → subscribe 订阅者（个人页/另一款游戏）同一事件循环内立即收到；
//   4. 连续修改串行同步，最后一笔昵称不被旧请求覆盖丢失；
//   5. 一路向晚填过后，蟹蟹你读取同一份本地资料 → 不再弹登录且静默 ensureIdentity。
const assert = require('assert');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const GP_PATH = require.resolve(path.join(ROOT, 'utils/global-profile.js'));

const storage = {};
const posts = [];
let serverUser = { nickname: '', avatar: '' };
let readFailPaths = new Set();
let postDelayMs = 30;

global.wx = {
  getStorageSync(k) { return k in storage ? storage[k] : ''; },
  setStorageSync(k, v) { storage[k] = v; },
  removeStorageSync(k) { delete storage[k]; },
  login(opts) { setTimeout(() => opts.success({ code: 'mock-code-1' }), 5); },
  getFileSystemManager() {
    return {
      readFile(opts) {
        setTimeout(() => {
          if (readFailPaths.has(opts.filePath)) {
            opts.fail && opts.fail({ errMsg: 'read fail' });
          } else {
            opts.success({ data: Buffer.from('IMG:' + opts.filePath).toString('base64') });
          }
        }, 5);
      },
    };
  },
  request(opts) {
    const url = opts.url.replace('https://hhxpoint.me/couple-api', '');
    setTimeout(() => {
      if (url === '/login') {
        opts.success({ statusCode: 200, data: { ok: true, token: 'tok-1', user: { id: 99 }, active_space_id: 1 } });
      } else if (url === '/me') {
        opts.success({ statusCode: 200, data: { ok: true, user: Object.assign({ id: 99 }, serverUser) } });
      } else if (url === '/profile') {
        posts.push(Object.assign({}, opts.data));
        setTimeout(() => {
          serverUser = { nickname: opts.data.nickname, avatar: opts.data.avatar ? '/couple-api/files/avatars/saved.png' : (serverUser.avatar || '/couple-api/files/avatars/server.png') };
          opts.success({ statusCode: 200, data: { ok: true, user: Object.assign({ id: 99 }, serverUser) } });
        }, postDelayMs);
      } else {
        opts.success({ statusCode: 404, data: { ok: false, error: { code: '404' } } });
      }
    }, 5);
  },
};
global.getApp = () => ({ globalData: {} });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 注入 Crab 依赖桩（gp 用真实的）
const rankCalls = { ensure: 0 };
require.cache[require.resolve(path.join(ROOT, 'utils/crab-rank.js'))] = {
  id: 'crab-rank', filename: 'crab-rank', loaded: true,
  exports: {
    ensureIdentity() { rankCalls.ensure++; return Promise.resolve(true); },
    getLocalRuns() { return []; },
    saveLocalRun() { return []; },
    submitScore() { return Promise.resolve(null); },
    fetchRank() { return Promise.resolve(null); },
    fetchPublic() { return Promise.resolve(null); },
  },
};

const gp = require(GP_PATH);
let crabCfg = null;
global.Page = (c) => { crabCfg = c; };
require(path.join(ROOT, 'packageCrab/pages/play/play.js'));
assert.ok(crabCfg, 'Crab play.js 注册成功');

function makeCrabPage() {
  const p = Object.assign({}, crabCfg);
  p.data = JSON.parse(JSON.stringify(crabCfg.data));
  p.setData = function (patch) { Object.assign(this.data, patch); };
  p._unloaded = false;
  p._hidden = false;
  p._pageGen = 1;
  p._tasks = {};
  p._seq = 0;
  p._rafCount = 0;
  p._wdLastCount = 0;
  p._wdLastAt = Date.now();
  p._driver = 'timer';
  p._uiCall = () => {};
  p._onUi = crabCfg._onUi;
  return p;
}

(async function run() {
  // 1. http://tmp 头像 base64 上传 + 订阅者立即收到
  const received = [];
  const off = gp.subscribe((p, kind) => received.push([p && p.nickName, p && p.avatarUrl, kind]));
  const r1 = gp.saveProfile({ nickName: '小星', avatarUrl: 'http://tmp/avatar-1.jpg' });
  assert.strictEqual(received.length, 1, '保存同一帧内必须同步广播给所有订阅者');
  assert.strictEqual(received[0][0], '小星');
  const out1 = await r1.sync;
  assert.ok(posts.length >= 1, '必须发起 /profile POST');
  const pBody = posts[posts.length - 1];
  assert.strictEqual(pBody.nickname, '小星');
  assert.ok(/^data:image\/jpeg;base64,/.test(pBody.avatar), 'http://tmp 头像必须转 base64 上传，实际: ' + String(pBody.avatar).slice(0, 30));
  off();
  console.log('PASS http://tmp 临时头像转 base64 上传 + 本地立即广播');

  // 2. 头像读取失败不拖垮昵称
  readFailPaths.add('http://tmp/broken.png');
  const before = posts.length;
  const r2 = gp.saveProfile({ nickName: '昵称照常', avatarUrl: 'http://tmp/broken.png' });
  await r2.sync;
  assert.strictEqual(posts.length, before + 1, '头像读取失败仍必须发昵称 POST');
  assert.strictEqual(posts[posts.length - 1].nickname, '昵称照常');
  assert.strictEqual(posts[posts.length - 1].avatar, undefined, '无有效头像时不传空 avatar 覆盖服务端原头像');
  console.log('PASS 头像读取失败降级为仅同步昵称，不阻塞');

  // 3. 连续修改串行队列不丢最后一笔
  readFailPaths.clear();
  posts.length = 0;
  const a = gp.saveProfile({ nickName: '第一版昵称', avatarUrl: 'https://hhxpoint.me/couple-api/files/avatars/a.png' });
  await sleep(12);
  const b = gp.saveProfile({ nickName: '最终昵称', avatarUrl: 'https://hhxpoint.me/couple-api/files/avatars/b.png' });
  await Promise.all([a.sync, b.sync]);
  await sleep(120);
  assert.strictEqual(posts[posts.length - 1].nickname, '最终昵称', '最后一笔服务端昵称必须是最终修改值');
  console.log('PASS 连续修改串行同步，最后一笔不丢');

  // 4. 一路向晚已填过（本地完整）→ 蟹蟹你不再弹
  gp.saveLocalProfile({ nickName: '一路填好的名字', avatarUrl: 'https://hhxpoint.me/couple-api/files/avatars/x.png' });
  const c1 = makeCrabPage();
  c1._maybePromptCrabProfile();
  assert.strictEqual(c1.data.pfOpen, false, '蟹蟹你不应再弹资料浮层');
  assert.strictEqual(rankCalls.ensure > 0, true, '应静默 ensureIdentity 复用身份');
  console.log('PASS 一路向晚填过 → 蟹蟹你不弹且复用同一身份');

  // 5. 本地无资料 → 蟹蟹你弹软提示、暂停 RAF、关闭后恢复循环
  gp.clearSession();
  gp.markLoggedIn(); // 仅清除 loggedOut 标记，storage userProfile 已空
  const c2 = makeCrabPage();
  c2._game = { last: 0 };
  c2._maybePromptCrabProfile();
  assert.strictEqual(c2.data.pfOpen, true);
  assert.strictEqual(c2._profileLoopPaused, true);
  let loopTicks = 0;
  c2._raf(() => { loopTicks++; });
  assert.strictEqual(loopTicks, 0, '弹层期间帧任务应被挂起');
  c2.onPfSheetClose();
  await sleep(20);
  assert.strictEqual(c2.data.pfOpen, false);
  assert.strictEqual(c2._profileLoopPaused, false);
  assert.strictEqual(loopTicks, 1, '关闭弹层后挂起的循环应重新点火');
  console.log('PASS 蟹蟹你可跳过软提示挂起/恢复帧循环正常');

  console.log('\nGLOBAL_SYNC_OK');
  process.exit(0);
})().catch(e => {
  console.error('GLOBAL_SYNC_FAIL', e && e.stack || e);
  process.exit(1);
});
