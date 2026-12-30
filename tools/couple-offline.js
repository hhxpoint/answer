#!/usr/bin/env node
// 小火苗（packageCouple）提审包上下线开关（幂等，绝不删除源码目录、不碰后端与数据库）
// 用法：
//   node tools/couple-offline.js status   # 查看当前状态
//   node tools/couple-offline.js off      # 仅在提审包下线：移除 app.json 分包注册 + project.config.json 上传忽略 + 入口开关关闭
//   node tools/couple-offline.js on       # 恢复分包注册与入口开关

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APP_JSON = path.join(ROOT, 'app.json');
const PROJ_JSON = path.join(ROOT, 'project.config.json');
const FLAGS_JS = path.join(ROOT, 'utils', 'feature-flags.js');

const COUPLE_ROOT = 'packageCouple';

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}
function writeJson(p, obj) {
  fs.writeFileSync(p, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

function setFlag(enabled) {
  const src = fs.readFileSync(FLAGS_JS, 'utf8');
  const next = src.replace(/COUPLE_SOCIAL_ENABLED:\s*(true|false)/, 'COUPLE_SOCIAL_ENABLED: ' + (enabled ? 'true' : 'false'));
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
  const inSub = (app.subPackages || []).some(s => s.root === COUPLE_ROOT);
  const ignored = ((proj.packOptions && proj.packOptions.ignore) || []).some(x => x && x.type === 'folder' && x.value === COUPLE_ROOT);
  const backupsIgnored = ((proj.packOptions && proj.packOptions.ignore) || []).some(x => x && x.type === 'folder' && x.value === 'backups');
  const flagOn = /COUPLE_SOCIAL_ENABLED:\s*true/.test(flags);
  const srcExists = fs.existsSync(path.join(ROOT, 'packageCouple', 'pages', 'spaces', 'spaces.js'));
  const info = { inAppJsonSubPackages: inSub, uploadIgnored: ignored, backupsUploadIgnored: backupsIgnored, frontFlagEnabled: flagOn, sourceDirPresent: srcExists };
  console.log(JSON.stringify(info, null, 2));
  return info;
}

function off() {
  const app = readJson(APP_JSON);
  const sub = (app.subPackages || []).filter(s => s.root !== COUPLE_ROOT);
  app.subPackages = sub;
  writeJson(APP_JSON, app);

  const proj = readJson(PROJ_JSON);
  proj.packOptions = proj.packOptions || { ignore: [], include: [] };
  proj.packOptions.ignore = ensurePackIgnore(proj.packOptions.ignore, { value: 'packageCouple', type: 'folder' }, true);
  proj.packOptions.ignore = ensurePackIgnore(proj.packOptions.ignore, { value: 'backups', type: 'folder' }, true);
  writeJson(PROJ_JSON, proj);

  setFlag(false);
  console.log('[couple-offline] OFF done: packageCouple removed from app.json subPackages, ignored in upload, entry flag=false.');
  status();
}

function on() {
  const app = readJson(APP_JSON);
  if (!(app.subPackages || []).some(s => s.root === COUPLE_ROOT)) {
    const entry = { root: 'packageCouple', pages: require('./couple-offline-pages.json') };
    const idx = (app.subPackages || []).findIndex(s => s.root === 'packagepdf');
    app.subPackages = app.subPackages || [];
    if (idx >= 0) app.subPackages.splice(idx, 0, entry);
    else app.subPackages.push(entry);
  }
  writeJson(APP_JSON, app);

  const proj = readJson(PROJ_JSON);
  proj.packOptions = proj.packOptions || { ignore: [], include: [] };
  proj.packOptions.ignore = ensurePackIgnore(proj.packOptions.ignore, { value: 'packageCouple', type: 'folder' }, false);
  writeJson(PROJ_JSON, proj);

  setFlag(true);
  console.log('[couple-offline] ON done: packageCouple restored in app.json, upload ignore removed, entry flag=true.');
  status();
}

const cmd = process.argv[2] || 'status';
if (cmd === 'off') off();
else if (cmd === 'on') on();
else status();
