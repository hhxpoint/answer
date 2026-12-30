// 功能开关：只控制小程序前端入口与提审分包，绝不影响线上后端与数据。
module.exports = {
  // 「我们的小火苗」因涉及社交类目，自 1.66.0 起在提交审核/发布的小程序包中下线路由与入口；
  // 源码目录 packageCouple/ 完整保留，线上 couple-api / couple.service 与数据库照常运行。
  // 恢复方式：node tools/couple-offline.js on
  COUPLE_SOCIAL_ENABLED: false,
};
