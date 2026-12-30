const gp = require('../../utils/global-profile.js');

Component({
  options: {
    styleIsolation: 'isolated',
    virtualHost: false,
  },

  properties: {
    open: { type: Boolean, value: false },
    theme: { type: String, value: 'warm' },
    eyebrow: { type: String, value: '' },
    title: { type: String, value: '留下你的名片' },
    subtitle: { type: String, value: '只需填一次：个人中心、一路向晚、蟹蟹你和里程榜一起同步' },
    saveText: { type: String, value: '保存并同步' },
    skipText: { type: String, value: '先逛逛，稍后再填' },
    autoCloseServer: { type: Boolean, value: true },
  },

  data: {
    shown: false,
    avatarUrl: '',
    nickName: '',
    tip: '',
    saving: false,
    padBottom: 0,
    defaultAvatar: gp.DEFAULT_AVATAR || '/assets/default-avatar.png',
  },

  lifetimes: {
    ready() {
      this._applyOpen(!!this.data.open, true);
    },
    detached() {
      this._clearTapTimer();
      if (this._isOpen) this._notifyOpen(false);
    },
  },

  observers: {
    open(val) {
      this._applyOpen(!!val, false);
    },
  },

  methods: {
    noop() {},

    _applyOpen(open, force) {
      if (open === this._isOpen && !force) return;
      if (!open && !this._isOpen && !this.data.shown) return;
      this._isOpen = open;
      if (open) this._onOpen();
      else this._onCloseCleanup();
    },

    _notifyOpen(open) {
      this.triggerEvent('openchange', { open: !!open });
    },

    _onOpen() {
      let p = null;
      try { p = gp.getLocalProfile(); } catch (e) {}
      this._touched = false;
      this._avatarFails = 0;
      this._avatarGotSinceTap = false;
      this._privacyDenied = false;
      this.setData({
        shown: true,
        avatarUrl: (p && p.avatarUrl) || '',
        nickName: (p && p.nickName) || '',
        tip: '',
        saving: false,
        padBottom: 0,
      });
      this._notifyOpen(true);
      this._ensurePrivacy();
      if (this.data.autoCloseServer && !(p && p.nickName && p.avatarUrl)) {
        Promise.resolve(gp.syncFromServer()).then(p2 => {
          if (!this._isOpen || this._touched) return;
          if (p2 && p2.nickName && p2.avatarUrl) this._doClose('auto', p2);
        }).catch(() => {});
      }
    },

    _onCloseCleanup() {
      this._clearTapTimer();
      this.setData({ shown: false, padBottom: 0, saving: false });
      this._notifyOpen(false);
    },

    _doClose(reason, profile) {
      this._isOpen = false;
      this._onCloseCleanup();
      this.triggerEvent('close', { reason: reason || 'cancel', profile: profile || null });
    },

    onClose() {
      this._touched = true;
      this._doClose('cancel');
    },

    onSkip() {
      this._touched = true;
      this.triggerEvent('skip');
      this._doClose('skip');
    },

    _ensurePrivacy(onDone) {
      const done = () => { if (typeof onDone === 'function') onDone(); };
      try {
        if (typeof wx.getPrivacySetting !== 'function') return done();
        wx.getPrivacySetting({
          success: (res) => {
            try {
              if (!res || res.needAuthorization !== true) return done();
              wx.requirePrivacyAuthorize({
                success: () => done(),
                fail: () => {
                  this._privacyDenied = true;
                  if (this.data.shown && !this.data.tip) this.setData({ tip: '同意隐私指引后可直接选微信头像；也可以先写昵称' });
                  done();
                },
              });
            } catch (e) { done(); }
          },
          fail: () => done(),
        });
      } catch (e) { done(); }
    },

    _clearTapTimer() {
      if (this._avatarTapTimer) {
        clearTimeout(this._avatarTapTimer);
        this._avatarTapTimer = 0;
      }
    },

    onAvatar(e) {
      const url = e && e.detail && e.detail.avatarUrl;
      if (!url) {
        this._touched = true;
        this._avatarFails = (this._avatarFails || 0) + 1;
        if (this._privacyDenied) {
          this._ensurePrivacy(() => {
            if (this.data.shown && this._avatarFails >= 2) this.setData({ tip: '头像选不了也没关系，先写昵称就能用' });
          });
        } else if (this._avatarFails >= 2 && this.data.shown) {
          this.setData({ tip: '头像选不了也没关系，先写昵称就能用' });
        }
        return;
      }
      this._avatarGotSinceTap = true;
      this._avatarFails = 0;
      this._touched = true;
      this.setData({ avatarUrl: url, tip: '' });
    },

    onAvatarTap() {
      this._touched = true;
      this._clearTapTimer();
      this._avatarTapTimer = setTimeout(() => {
        this._avatarTapTimer = 0;
        if (this.data.shown && !this.data.avatarUrl && !this._avatarGotSinceTap) {
          this._avatarFails = (this._avatarFails || 0) + 1;
          if (this._avatarFails >= 2) {
            this.setData({ tip: '选不了微信头像也没关系，写昵称或用默认头像都能保存' });
          }
        }
      }, 1600);
    },

    onNick(e) {
      this._touched = true;
      this.setData({ nickName: String((e && e.detail && e.detail.value) || ''), tip: '' });
    },

    onReview(e) {
      const r = e && e.detail;
      if (!r) return;
      if (r.pass) {
        if (!this.data.nickName && r.value) this.setData({ nickName: String(r.value) });
        this.setData({ tip: '' });
      } else {
        this.setData({ tip: '这个昵称没能通过检查，换一个试试' });
      }
    },

    onKeyboard(e) {
      const h = Number(e && e.detail && e.detail.height) || 0;
      try {
        if (h > 0) {
          let q = wx.createSelectorQuery();
          if (q && typeof q.in === 'function') q = q.in(this);
          q.select('.ps-card').boundingClientRect(rc => {
            if (!rc || !this.data.shown) return;
            const winH = Number((wx.getWindowInfo && wx.getWindowInfo().windowHeight) || wx.getSystemInfoSync().windowHeight || 667);
            const bottomGap = winH - rc.bottom;
            if (bottomGap < h) this.setData({ padBottom: h - bottomGap + 24 });
          }).exec();
        } else if (this.data.padBottom) {
          this.setData({ padBottom: 0 });
        }
      } catch (err) {}
    },

    onSave() {
      if (this.data.saving) return;
      this._touched = true;
      const nickName = String(this.data.nickName || '').trim().slice(0, 24);
      if (!nickName) {
        this.setData({ tip: '写个昵称就可以保存（不想填可直接点下方跳过）' });
        return;
      }
      const avatarUrl = this.data.avatarUrl || this.data.defaultAvatar;
      this.setData({ saving: true, tip: '' });
      let res = null;
      try {
        res = gp.saveProfile({ nickName, avatarUrl });
      } catch (e) {
        try { res = { local: gp.saveLocalProfile({ nickName, avatarUrl }) }; } catch (e2) {}
      }
      const local = (res && res.local) || gp.getLocalProfile() || { nickName, avatarUrl };
      this._doClose('save', local);
      try { wx.showToast({ title: '已同步资料', icon: 'success' }); } catch (e) {}
      this.triggerEvent('saved', { profile: local });
      if (res && res.sync) {
        Promise.resolve(res.sync).then(latest => {
          const u = (latest && latest.user) || latest;
          if (u && u.avatarUrl && /^https:\/\//.test(String(u.avatarUrl))) {
            const cur = gp.getLocalProfile() || {};
            if (!/^https:\/\//.test(String(cur.avatarUrl || ''))) {
              gp.saveLocalProfile({ avatarUrl: u.avatarUrl });
            }
          }
        }).catch(() => {});
      }
    },
  },
});
