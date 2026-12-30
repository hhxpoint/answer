// practice-store.js 本地录音持久化 / 进度 / 自评清单 / 收藏测试
const assert = require('assert');
const path = require('path');
const fs = require('fs');

const storage = {};
const fsFiles = { '/tmp/rec0.mp3': true, '/tmp/rec-other.mp3': true };
let unlinked = [];

global.wx = {
  env: { USER_DATA_PATH: '/userdata' },
  getStorageSync(k) { return k in storage ? storage[k] : ''; },
  setStorageSync(k, v) { storage[k] = v; },
  getFileSystemManager() {
    return {
      mkdirSync() {},
      copyFileSync(src, dst) { fsFiles[dst] = true; },
      unlinkSync(p) { unlinked.push(p); delete fsFiles[p]; },
      saveFileSync(p) { return p; }
    };
  }
};

const store = require(path.join(__dirname, '..', 'packageSpeech', 'utils', 'practice-store.js'));

// 收藏
store.toggleFavorite('sonnet-18');
assert.deepStrictEqual(store.getFavorites(), ['sonnet-18']);
store.toggleFavorite('sonnet-18');
assert.deepStrictEqual(store.getFavorites(), []);

// 自评清单
store.toggleCheck('sonnet-18', 2, 1);
store.toggleCheck('sonnet-18', 2, 0);
assert.deepStrictEqual(store.getChecks('sonnet-18', 2).sort(), [0, 1]);
store.toggleCheck('sonnet-18', 2, 1);
assert.deepStrictEqual(store.getChecks('sonnet-18', 2), [0]);

// 跟读录音持久化 + 旧录音清理（只清理 USER_DATA_PATH 内的文件）
const p1 = store.persistRecordingFile('/tmp/rec0.mp3', 'sonnet-18:0');
assert(p1.indexOf('/userdata/speech/recordings/') === 0);
store.saveShadowRecord('sonnet-18', 0, p1, 3.456, [10, 50]);
const p2 = store.persistRecordingFile('/tmp/rec-other.mp3', 'sonnet-18:0');
store.saveShadowRecord('sonnet-18', 0, p2, 4.0, [20, 60]);
assert(!fsFiles[p1], '重录后旧跟读文件应被清理');
assert(fsFiles[p2]);
assert.strictEqual(store.getShadowRecord('sonnet-18', 0).durationSec, 4);
const prog = store.getProgressMap()['sonnet-18'];
assert(prog.cues['0'] === true && prog.lastTs > 0);

// 外部路径绝不删除
unlinked = [];
store.removeFileQuietly('/etc/passwd');
assert.deepStrictEqual(unlinked, []);

// 整篇历史最多保留 8 次
let lastPath = '';
for (let i = 0; i < 10; i++) {
  fsFiles['/tmp/full' + i + '.mp3'] = true;
  lastPath = store.persistRecordingFile('/tmp/full' + i + '.mp3', 'full');
  store.saveFullRecord('sonnet-18', lastPath, 60 + i, []);
}
const hist = store.getFullHistory('sonnet-18');
assert.strictEqual(hist.length, 8);
assert.strictEqual(hist[0].path, lastPath);
assert.strictEqual(store.getProgressMap()['sonnet-18'].fullCount, 10);
store.deleteFullRecord('sonnet-18', 0);
assert.strictEqual(store.getFullHistory('sonnet-18').length, 7);

// 文稿元数据完整性（4 篇源文稿必须齐全且无遗留 weight）
const itemsDir = path.join(__dirname, '..', 'tools', 'speech-content', 'items');
const ids = [];
fs.readdirSync(itemsDir).filter(f => f.endsWith('.json')).forEach(f => {
  const m = JSON.parse(fs.readFileSync(path.join(itemsDir, f), 'utf8'));
  ids.push(m.id);
  assert(m.title && m.author && m.audioUrl !== undefined || m.downloadUrl, f);
  assert(Array.isArray(m.lines) && m.lines.length >= 10, f);
  m.lines.forEach(l => {
    assert(typeof l.text === 'string' && l.text.length > 3);
    assert(typeof l.zh === 'string' && l.zh.length > 0, f + ' 每句需中文释义');
    assert(!('weight' in l), f + ' 不应残留手工 weight');
  });
});
assert.deepStrictEqual(ids.sort(), ['gettysburg', 'road-not-taken', 'sonnet-18', 'stopping-by-woods', 'stopping-by-woods-alt']);

console.log('[PASS] speech-store.test.js');
