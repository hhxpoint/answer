// packageSpeech 纯函数音频节奏/波形/句索引测试（零大模型、零 wx 依赖）
const assert = require('assert');
const path = require('path');

const m = require(path.join(__dirname, '..', 'packageSpeech', 'utils', 'audio-metrics.js'));

assert.strictEqual(m.formatTime(0), '00:00');
assert.strictEqual(m.formatTime(65), '01:05');
assert.strictEqual(m.formatTime(600), '10:00');
assert.strictEqual(m.formatTime(-5), '00:00');

assert.strictEqual(m.countWords('Shall I compare thee to a summer day?'), 8);
assert.strictEqual(m.countWords(''), 0);
assert.strictEqual(m.computeWpm(10, 5), 120);
assert.strictEqual(m.computeWpm('one two three four', 2), 120);
assert.strictEqual(m.computeWpm(10, 0.1), 0);

const samples = new Float32Array(1600);
for (let i = 0; i < 1600; i++) samples[i] = i < 800 ? Math.sin(i * 0.1) * 0.8 : 0.01;
const env = m.computeEnvelope(samples, 32);
assert.strictEqual(env.length, 32);
assert(env[0] > env[31], '前半段有声音，后半段近静音，包络前半应高于后半');
assert(env.every(v => v >= 6 && v <= 100));
assert(m.computeEnvelope([], 10).length === 10);

const close = m.compareRhythm(4.0, 4.2, 'one two three four five');
assert.strictEqual(close.label, '节奏接近原声');
assert.strictEqual(close.myWpm, Math.round(5 * 60 / 4.2));
const fast = m.compareRhythm(5.0, 3.0, 'one two three four five six seven');
assert(fast.label.indexOf('快') >= 0);
const slow = m.compareRhythm(3.0, 6.0, 'one two three');
assert(slow.label.indexOf('慢') >= 0);
assert.strictEqual(m.compareRhythm(4.0, 0.3, 'hello').label, '录音太短');

const cues = [{ start: 10, end: 12 }, { start: 14, end: 16 }];
assert.strictEqual(m.findActiveCue(cues, 5), -1);
assert.strictEqual(m.findActiveCue(cues, 10), 0);
assert.strictEqual(m.findActiveCue(cues, 13), 0);
assert.strictEqual(m.findActiveCue(cues, 15), 1);
assert.strictEqual(m.findActiveCue([], 5), -1);

console.log('[PASS] speech-metrics.test.js');
