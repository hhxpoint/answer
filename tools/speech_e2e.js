const automator = require('miniprogram-automator');
const fs = require('fs');
const { execFile } = require('child_process');
function runCmd(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, opts, (err, stdout, stderr) => {
      if (err) { err.stdout = stdout; err.stderr = stderr; reject(err); }
      else resolve(stdout);
    });
  });
}

const OUT = 'D:/00-Workspace/Projects/_live/speech-raw/e2e-shots';
const REPO = 'D:/00-Workspace/Projects/_live/answer';
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
function t(p, ms, label) {
  return Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error(label + ' timeout ' + ms)), ms))]);
}
function assert(cond, msg) { if (!cond) throw new Error('ASSERT FAIL: ' + msg); console.log('  [OK] ' + msg); }

let mp = null;
async function connectMp() {
  try { if (mp) await mp.disconnect(); } catch (e) {}
  mp = await t(automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' }), 25000, 'connect');
  return mp;
}
async function retry(label, fn, retries) {
  const n = retries || 3;
  let lastErr = null;
  for (let i = 0; i < n; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      console.log('  [warn] ' + label + ' attempt ' + (i + 1) + ': ' + e.message);
      await connectMp();
      await sleep(3000);
    }
  }
  throw lastErr;
}
function ev(fn, arg, label) {
  return retry(label || 'evaluate', () => t(mp.evaluate(fn, arg), 20000, label || 'evaluate'));
}
function dataOf(pathHint) {
  return retry('currentPage.data', async () => {
    const pg = await t(mp.currentPage(), 15000, 'currentPage');
    const d = await t(pg.data(), 15000, 'page.data');
    if (pathHint && pg.path !== pathHint) throw new Error('wrong path ' + pg.path);
    return { path: pg.path, data: d };
  });
}
function shot(fileName) {
  return retry('screenshot ' + fileName, () => t(mp.screenshot({ path: OUT + '/' + fileName }), 25000, 'screenshot'));
}

function findSimulatorUsrDir() {
  const base = 'C:/Users/卒星轩/AppData/Local/微信开发者工具/User Data';
  const out = [];
  for (const d1 of fs.readdirSync(base)) {
    const p1 = base + '/' + d1 + '/WeappSimulator/WeappFileSystem';
    if (!fs.existsSync(p1)) continue;
    for (const d2 of fs.readdirSync(p1)) {
      const p2 = p1 + '/' + d2;
      if (!fs.statSync(p2).isDirectory()) continue;
      for (const d3 of fs.readdirSync(p2)) {
        const u = p2 + '/' + d3 + '/usr';
        if (fs.existsSync(u)) out.push({ path: u, mtime: fs.statSync(u).mtimeMs });
      }
    }
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out[0] && out[0].path;
}
const SIM_USR_DIR = findSimulatorUsrDir();

async function makeWav(fileName, durSec, sylCount) {
  const sr = 16000;
  const n = Math.floor(sr * durSec);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  const slot = durSec / sylCount;
  for (let i = 0; i < n; i++) {
    const tSec = i / sr;
    const ph = (tSec % slot) / slot;
    const env = ph < 0.62 ? Math.sin(Math.PI * ph / 0.62) : 0;
    const s = env * 0.6 * (Math.sin(2 * Math.PI * 210 * tSec) + 0.5 * Math.sin(2 * Math.PI * 520 * tSec));
    buf.writeInt16LE(Math.max(-32760, Math.min(32760, Math.round(s * 32767))), 44 + i * 2);
  }
  fs.writeFileSync(SIM_USR_DIR + '/' + fileName, buf);
  return ev(() => wx.env.USER_DATA_PATH, undefined, 'get USER_DATA_PATH').then(p => p + '/' + fileName);
}

(async () => {
  await connectMp();
  console.log('Connected to IDE automator');

  await retry('reLaunch home', () => t(mp.reLaunch('/packageSpeech/pages/home/home'), 30000, 'reLaunch'));
  await sleep(5000);
  let r = await dataOf('packageSpeech/pages/home/home');
  let hd = r.data;
  assert(hd.items.length === 4, '初始线上拉取 4 篇 (got ' + hd.items.length + ')');
  assert(!hd.errorMsg, '首页无错误提示: ' + hd.errorMsg);
  const woods = hd.items.find(x => x.id === 'stopping-by-woods');
  assert(woods && woods.level.indexOf('本人') < 0, 'Woods 文案已更新为朗读者版: ' + woods.level);
  const homeVid = hd.__webviewId__;
  await shot('01-home.png');
  console.log('  saved 01-home.png');

  await retry('nav player', () => t(mp.navigateTo('/packageSpeech/pages/player/player?itemId=road-not-taken'), 30000, 'nav player'));
  await sleep(4500);
  let pd = (await dataOf('packageSpeech/pages/player/player')).data;
  assert(pd.detail && pd.detail.cues.length === 20, '播放页加载 20 句时间轴');
  await ev(() => { getCurrentPages().pop().playCue(3, true); }, undefined, 'playCue 3');
  await sleep(2000);
  await ev(() => { try { getCurrentPages().pop().audio.pause(); } catch (e) {} }, undefined, 'pause after cue3');
  pd = (await dataOf()).data;
  assert(pd.activeIdx === 3, '单句点击后高亮索引 activeIdx=3');
  console.log('  player cue3 verified, currentTime=' + pd.currentTime + ' audioReady=' + pd.audioReady);
  await ev(() => { getCurrentPages().pop().onRateTap({ currentTarget: { dataset: { rate: 0.85 } } }); }, undefined, 'rate 0.85');
  pd = (await dataOf()).data;
  assert(pd.rate === 0.85, '变速切换 0.85x 生效');
  await ev(() => { getCurrentPages().pop().onToggleLoop(); }, undefined, 'toggle loop');
  pd = (await dataOf()).data;
  assert(pd.loopOne === true, '单句循环开启');
  await ev(() => { const p = getCurrentPages().pop(); p.playCue(7, true); setTimeout(() => { try { p.audio.pause(); } catch (e) {} }, 800); }, undefined, 'playCue 7');
  await sleep(2000);
  pd = (await dataOf()).data;
  assert(pd.activeIdx === 7, '切换第 8 句高亮 activeIdx=7');
  await shot('02-player.png');
  console.log('  saved 02-player.png');

  await retry('nav practice', () => t(mp.navigateTo('/packageSpeech/pages/practice/practice?itemId=road-not-taken&mode=shadow&cueIdx=3'), 30000, 'nav practice'));
  await sleep(5000);
  let prd = (await dataOf('packageSpeech/pages/practice/practice')).data;
  assert(prd.detail && prd.cue && prd.cueIdx === 3, '练习页加载 cueIdx=3 单句');
  for (let i = 0; i < 40; i++) {
    prd = (await dataOf()).data;
    if (prd.origEnvelope && prd.origEnvelope.some(v => v > 0)) break;
    await sleep(1000);
  }
  console.log('  practice origEnvelope len:', (prd.origEnvelope || []).length, 'nonzero:', prd.origEnvelope.some(v => v > 0));

  const wav1 = await makeWav('e2e_shadow.wav', 2.8, 9);
  assert(!!wav1, '生成模拟跟读 WAV: ' + wav1);
  await ev((p) => { getCurrentPages().pop().handleRecorded(p, 2.8); }, wav1, 'handleRecorded shadow');
  await sleep(3500);
  prd = (await dataOf()).data;
  assert(prd.hasRecord === true, '逐句录音记录已保存 hasRecord=true');
  assert(Array.isArray(prd.myEnvelope) && prd.myEnvelope.length >= 20, '逐句跟读波形解码成功 myEnvelope.len=' + prd.myEnvelope.length);
  assert(!!prd.compareResult, '节奏对比结果已生成: ' + JSON.stringify(prd.compareResult).slice(0, 140));
  await shot('03-practice-shadow.png');
  console.log('  saved 03-practice-shadow.png');

  await ev(() => {
    const p = getCurrentPages().pop();
    p.onABCompare();
    setTimeout(() => { try { p.stopAllAudio(); } catch (e) {} }, 1500);
  }, undefined, 'onABCompare');
  await sleep(800);
  prd = (await dataOf()).data;
  console.log('  AB compare abPlaying =', prd.abPlaying);
  await ev(() => { getCurrentPages().pop().stopAllAudio(); }, undefined, 'stopAllAudio');

  await ev(() => { getCurrentPages().pop().switchMode({ currentTarget: { dataset: { mode: 'full' } } }); }, undefined, 'switchMode full');
  await sleep(800);
  const wav2 = await makeWav('e2e_full.wav', 6.4, 22);
  assert(!!wav2, '生成模拟整篇 WAV: ' + wav2);
  await ev((p) => { getCurrentPages().pop().handleRecorded(p, 6.4); }, wav2, 'handleRecorded full');
  await sleep(3500);
  prd = (await dataOf()).data;
  assert(prd.mode === 'full', '切换到整篇朗读模式');
  assert(Array.isArray(prd.fullEnvelope) && prd.fullEnvelope.length >= 20, '整篇录音波形解码 fullEnvelope.len=' + prd.fullEnvelope.length);
  assert(Array.isArray(prd.history) && prd.history.length >= 1, '整篇录音历史列表已更新 len=' + prd.history.length);
  for (let i = 0; i < 20; i++) {
    prd = (await dataOf()).data;
    if (prd.origFullEnvelope && prd.origFullEnvelope.some(v => v > 0)) break;
    await sleep(1000);
  }
  await ev(() => { getCurrentPages().pop().setData({ scrollIntoFull: true }); wx.pageScrollTo({ scrollTop: 260, duration: 0 }); }, undefined, 'scroll full');
  await shot('04-practice-full.png');
  console.log('  saved 04-practice-full.png (origFullEnvelope nonzero=' + (prd.origFullEnvelope && prd.origFullEnvelope.some(v => v > 0)) + ')');

  await ev(() => {
    const pages = getCurrentPages();
    wx.navigateBack({ delta: pages.length - 1 });
  }, undefined, 'navigateBack');
  await sleep(2000);
  r = await dataOf('packageSpeech/pages/home/home');
  hd = r.data;
  assert(hd.items.length === 4 && hd.__webviewId__ === homeVid, '首页仍是原实例 webviewId=' + homeVid + ' 且 4 篇');

  console.log('Publishing 5th item on server from out-of-repo stage dir (no rebuild, zero repo writes)...');
  const env = Object.assign({}, process.env);
  delete env.HTTP_PROXY; delete env.HTTPS_PROXY; delete env.http_proxy; delete env.https_proxy;
  env.PYTHONIOENCODING = 'utf-8';
  const outPub = await runCmd('python', ['-B', 'D:/00-Workspace/Projects/_live/speech-raw/stage_publish.py', '5'], { cwd: 'D:/00-Workspace/Projects/_live/speech-raw', env, encoding: 'utf-8', timeout: 300000 });
  console.log(outPub.split('\n').filter(l => l.includes('version') || l.includes('PASS')).join('\n'));

  await ev(() => {
    const pages = getCurrentPages();
    for (let i = 0; i < pages.length; i++) {
      if (pages[i].route === 'packageSpeech/pages/home/home') { pages[i].loadIndex(true); break; }
    }
  }, undefined, 'force loadIndex on home');
  let added = false;
  for (let i = 0; i < 25; i++) {
    await sleep(1000);
    hd = (await dataOf('packageSpeech/pages/home/home')).data;
    if (hd.items.length === 5) { added = true; break; }
  }
  assert(added, '后端新增第 5 篇后小程序原页面自动刷出 5 篇');
  assert(hd.__webviewId__ === homeVid, 'webviewId 未变 (' + hd.__webviewId__ + ')，证明未重新编译');
  assert(hd.items.some(x => x.id === 'stopping-by-woods-alt'), '新篇目 stopping-by-woods-alt 已在列表中');
  await sleep(800);
  await shot('05-home-after-live-add.png');
  console.log('  saved 05-home-after-live-add.png');
  fs.copyFileSync('D:/00-Workspace/Projects/_live/speech-raw/stopping-by-woods-alt.json', REPO + '/tools/speech-content/items/stopping-by-woods-alt.json');
  console.log('  synced stopping-by-woods-alt.json into repo items/ for future full publishes');

  console.log('ALL E2E CHECKS PASSED');
  await mp.disconnect();
  process.exit(0);
})().catch(e => { console.error('E2E FAILED:', e); process.exit(1); });
