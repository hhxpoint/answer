// 功能开关：只控制小程序前端入口与提审分包，绝不影响线上后端与数据。
module.exports = {
  // 英文朗读发音（PGC 服务端内容下发 + 本机录音不上传，无社交 UGC）：
  // 紧急下线执行 node tools/speech-offline.js off
  SPEECH_ENABLED: true,
};
