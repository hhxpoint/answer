// speech-api.js 缓存/版本失效/CDN 破缓存/音频 LRU 测试（桩 wx）
const assert = require('assert');
const path = require('path');

const storage = {};
const files = {};
let reqLog = [];
let netHandler = null;
let dlHandler = null;

global.wx = {
  env: { USER_DATA_PATH: '/userdata' },
  getStorageSync(k) { return k in storage ? storage[k] : ''; },
  setStorageSync(k, v) { storage[k] = v; },
  removeStorageSync(k) { delete storage[k]; },
  getStorageInfoSync() { return { keys: Object.keys(storage) }; },
  request(opts) {
    reqLog.push(opts.url);
    setTimeout(() => {
      try {
        const r = netHandler(opts.url);
        opts.success(r);
      } catch (e) {
        opts.fail({ errMsg: e.message });
      }
    }, 2);
  },
  downloadFile(opts) {
    setTimeout(() => dlHandler(opts.url, opts), 2);
  },
  getFileSystemManager() {
    return {
      mkdirSync() {},
      accessSync(p) { if (!files[p]) throw new Error('not found'); },
      copyFileSync(src, dst) { files[dst] = { size: 100000 }; },
      statSync(p) { return files[p] || { size: 100000 }; },
      unlinkSync(p) { delete files[p]; },
      saveFile(opts) { opts.success({ savedFilePath: opts.tempFilePath }); }
    };
  }
};

const api = require(path.join(__dirname, '..', 'packageSpeech', 'utils', 'speech-api.js'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async function () {
  let version = 1000;
  netHandler = (url) => {
    assert(url.indexOf('_=') > 0 || url.indexOf('?v=') > 0, '请求必须带破缓存参数: ' + url);
    if (url.indexOf('index.json') >= 0) {
      return { statusCode: 200, data: { version: version, items: [{ id: 'a', rev: 'r1' }] } };
    }
    if (url.indexOf('items/a.json') >= 0) {
      const rev = decodeURIComponent(url.split('?v=')[1]);
      return { statusCode: 200, data: { id: 'a', rev: rev, cues: [{ start: 0, end: 2, text: 'hi' }] } };
    }
    return { statusCode: 404, data: {} };
  };

  const r1 = await api.getIndex(false);
  assert.strictEqual(r1.changed, false);
  assert.strictEqual(r1.fromCache, false);
  const r2 = await api.getIndex(false);
  assert.strictEqual(r2.fromCache, true, 'TTL 内走本地缓存');
  assert.strictEqual(reqLog.length, 1);

  version = 1001;
  await sleep(5);
  const r3 = await api.getIndex(true);
  assert.strictEqual(r3.changed, true, '服务端 version 变化时 changed=true');
  assert.strictEqual(r3.index.version, 1001);

  // 断网回退 stale
  netHandler = () => { throw new Error('network down'); };
  const r4 = await api.getIndex(true);
  assert.strictEqual(r4.stale, true);
  assert.strictEqual(r4.index.version, 1001);

  // getItem 按 rev 缓存
  netHandler = (url) => {
    const rev = decodeURIComponent(url.split('?v=')[1]);
    return { statusCode: 200, data: { id: 'a', rev: rev, cues: [{ start: 0, end: 2, text: rev }] } };
  };
  const before = reqLog.length;
  const i1 = await api.getItem({ id: 'a', rev: 'r1' }, false);
  assert.strictEqual(i1.rev, 'r1');
  const i2 = await api.getItem({ id: 'a', rev: 'r1' }, false);
  assert.strictEqual(reqLog.length, before + 1, 'rev 未变不重复请求详情');
  const i3 = await api.getItem({ id: 'a', rev: 'r2' }, false);
  assert.strictEqual(i3.rev, 'r2');
  assert.strictEqual(reqLog.length, before + 2);

  // 音频下载与 LRU 淘汰
  dlHandler = (url, opts) => {
    const fname = url.split('/').pop();
    opts.success({ statusCode: 200, tempFilePath: '/tmp/' + fname });
  };
  const p1 = await api.downloadAudio({ id: 'x', audioHash: 'h1', audioUrl: 'https://hhxpoint.me/a/x-h1.mp3' });
  assert(p1.indexOf('/userdata/speech/audio/') === 0);
  assert.strictEqual(files[p1].size, 100000);
  // 未超 120MB 时不淘汰
  assert.strictEqual(api.pickAudioEvictions({ k1: { bytes: 50, usedAt: 1 } }, 50, 120, null).length, 0);
  // 超限时按 usedAt 从老到新淘汰且保护 keepKey
  const ev = api.pickAudioEvictions(
    { k1: { bytes: 40, usedAt: 10 }, k2: { bytes: 40, usedAt: 20 }, k3: { bytes: 40, usedAt: 30 } },
    120, 80, 'k2'
  );
  assert.deepStrictEqual(ev, ['k1']);

  console.log('[PASS] speech-api.test.js');
})().catch(e => { console.error(e); process.exit(1); });
