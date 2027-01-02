// app.js
const profileGuard = require('./utils/profile-guard.js');

App({
  profileGuard: profileGuard,
  onLaunch(options) {
    profileGuard.onAppLaunch(options || {});
  },
  onShow(options) {
    profileGuard.onAppShow(options || {});
  },
  globalData: {
    profileGuard: profileGuard,
    gameProfile: null,
  }
})
