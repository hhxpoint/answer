#!/usr/bin/env node
// 英文朗读发音（packageSpeech）提审包上下线开关（幂等，绝不删除源码目录、不碰服务端已发布内容）
// 用法：
//   node tools/speech-offline.js status
//   node tools/speech-offline.js off   # 移除分包注册 + 上传忽略 packageSpeech + 关闭入口开关
//   node tools/speech-offline.js on    # 恢复分包注册与入口开关

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APP_JSON = path.join(ROOT, 'app.json');
const PROJ_JSON = path.join(ROOT, 'project.config.json');
const FLAGS_JS = path.join(ROOT, 'utils', 'feature-flags.js');
const PKG_ROOT = 'packageSpeech';
const PKG_PAGES = ['pages/home/home', 'pages/player/player', 'pages/practice/practice'];

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function writeJson(p, obj) { fs.writeFileSync(p, JSON.stringify(obj, null, 2) + '\n', 'utf8'); }

function setFlag(enabled) {
  const src = fs.readFileSync(FLAGS_JS, 'utf8');
  const next = src.replace(/SPEECH_ENABLED:\s*(true|false)/, 'SPEECH_ENABLED: ' + (enabled ? 'true' : 'false'));
  if (next !== src) fs.writeFileSync(FLAGS_JS, next, 'utf8');
}

function ensurePackIgnore(ignore, entry, present) {
  const list = Array.isArray(ignore) ? ignore.slice() : [];
  const idx = list.findIndex(x => x && x.type === 'folder' && x.value === entry.value);
  if (present && idx < 0) list.push(entry);
  if (!present && idx >= 0) list.splice(idx, 1);
  return list;
}

function status() {
  const app = readJson(APP_JSON);
  const proj = readJson(PROJ_JSON);
  const flags = fs.readFileSync(FLAGS_JS, 'utf8');
  const inSub = (app.subPackages || []).some(s => s.root === PKG_ROOT);
  const ignored = ((proj.packOptions && proj.packOptions.ignore) || []).some(x => x && x.type === 'folder' && x.value === PKG_ROOT);
  const flagOn = /SPEECH_ENABLED:\s*true/.test(flags);
  const info = { inAppJsonSubPackages: inSub, uploadIgnored: ignored, frontFlagEnabled: flagOn };
  console.log(JSON.stringify(info, null, 2));
  return info;
}

function off() {
  const app = readJson(APP_JSON);
  app.subPackages = (app.subPackages || []).filter(s => s.root !== PKG_ROOT);
  writeJson(APP_JSON, app);
  const proj = readJson(PROJ_JSON);
  proj.packOptions = proj.packOptions || { ignore: [], include: [] };
  proj.packOptions.ignore = ensurePackIgnore(proj.packOptions.ignore, { value: PKG_ROOT, type: 'folder' }, true);
  writeJson(PROJ_JSON, proj);
  setFlag(false);
  console.log('[speech-offline] OFF done.');
  status();
}

function on() {
  const app = readJson(APP_JSON);
  app.subPackages = app.subPackages || [];
  if (!app.subPackages.some(s => s.root === PKG_ROOT)) {
    app.subPackages.push({ root: PKG_ROOT, pages: PKG_PAGES.slice() });
  }
  writeJson(APP_JSON, app);
  const proj = readJson(PROJ_JSON);
  proj.packOptions = proj.packOptions || { ignore: [], include: [] };
  proj.packOptions.ignore = ensurePackIgnore(proj.packOptions.ignore, { value: PKG_ROOT, type: 'folder' }, false);
  writeJson(PROJ_JSON, proj);
  setFlag(true);
  console.log('[speech-offline] ON done.');
  status();
}

const cmd = process.argv[2] || 'status';
if (cmd === 'off') off();
else if (cmd === 'on') on();
else status();
