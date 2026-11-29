// app.js
const profileGuard = require('./utils/profile-guard.js');

App({
  globalData: {
    profileGuard: profileGuard,
    gameProfile: null,
    chessSocket: null,
  }
})
