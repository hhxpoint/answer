#!/usr/bin/env node
// 英文朗读内容发布入口（转调 Python 实现，支持 paramiko 上传与公网校验）
// 用法：
//   node tools/speech-publish.js                 # 构建并发布到服务器 + 公网校验
//   node tools/speech-publish.js --dry-run       # 仅本地构建不发布
//   node tools/speech-publish.js --only id1,id2  # 只重发指定篇目（未变篇目自动复用对齐缓存）
const path = require('path');
const { spawnSync } = require('child_process');

const script = path.join(__dirname, 'speech_publish.py');
const args = [script].concat(process.argv.slice(2));

for (const cmd of ['python', 'python3']) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: false });
  if (r.error && r.error.code === 'ENOENT') continue;
  process.exit(r.status === null ? 1 : r.status);
}
console.error('未找到 python，请安装 Python 3（含 paramiko）');
process.exit(1);
