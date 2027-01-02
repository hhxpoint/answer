Component({
  properties: {
    title: { type: String, value: '原声能量波形' },
    envelope: { type: Array, value: [] },
    tone: { type: String, value: 'orig' },
    size: { type: String, value: 'md' },
    durationText: { type: String, value: '' },
    timeText: { type: String, value: '0.0s' },
    recTimeText: { type: String, value: '00:00' },
    progress: { type: Number, value: 0 },
    active: { type: Boolean, value: false },
    dimmed: { type: Boolean, value: false },
    recording: { type: Boolean, value: false }
  },

  data: {
    bars: [],
    statusText: '点波形播放'
  },

  lifetimes: {
    attached: function () {
      this._phase = 0;
      this._recBuf = [];
      this._recWall = 0;
      this._timer = null;
      this._render();
      this._syncTimer();
    },
    detached: function () {
      this._stopTimer();
    }
  },

  observers: {
    'envelope, progress, active, recording, tone': function () {
      if (!this._initedOnce) this._initedOnce = true;
      this._render();
    },
    'active, recording': function () {
      this._syncTimer();
    }
  },

  methods: {
    _stopTimer: function () {
      if (this._timer) {
        clearInterval(this._timer);
        this._timer = null;
      }
    },

    _syncTimer: function () {
      var that = this;
      if (!this._timer) {
        this._timer = setInterval(function () {
          if (that.data.active || that.data.recording) {
            that._phase += 0.42;
            if (that.data.recording) that._pushRecSample();
          } else {
            that._phase += 0.14;
          }
          that._render();
        }, 110);
      }
    },

    _pushRecSample: function () {
      if (!this._recBuf.length) {
        for (var k = 0; k < 48; k++) this._recBuf.push(8 + (k % 5));
      }
      if (!this._recWall) this._recWall = Date.now();
      var t = (Date.now() - this._recWall) / 1000;
      var syll = Math.pow(Math.abs(Math.sin(t * 4.3)), 1.35) * (0.66 + 0.34 * Math.sin(t * 2.1 + 0.8));
      var micro = 0.8 + 0.2 * Math.sin(t * 29.7) * Math.cos(t * 17.1);
      var v = 8 + 86 * syll * micro;
      if (v > 98) v = 98;
      this._recBuf.shift();
      this._recBuf.push(Math.round(v * 10) / 10);
    },

    _render: function () {
      if (!this._recBuf) this._recBuf = [];
      if (this._phase == null) this._phase = 0;
      var d = this.data;
      var bars = [];
      var statusText = '';
      var i;

      if (d.recording) {
        if (!this._recBuf.length) {
          for (var r = 0; r < 48; r++) this._recBuf.push(10);
        }
        for (i = 0; i < this._recBuf.length; i++) {
          bars.push({ h: this._recBuf[i], cls: 'wb-rec', delay: '0' });
        }
        statusText = 'REC 采录中 ' + (d.recTimeText || d.timeText || '00:00');
      } else {
        var env = d.envelope || [];
        var n = env.length || 48;
        var p = Math.max(0, Math.min(100, Number(d.progress) || 0)) / 100;
        for (i = 0; i < n; i++) {
          var base = Number(env[i]) || 6;
          if (base < 6) base = 6;
          if (base > 100) base = 100;
          var pos = n > 1 ? i / (n - 1) : 0;
          var delay = '0';
          var cls = 'wb-idle';
          var h;

          if (d.active) {
            var diff = pos - p;
            if (Math.abs(diff) < 0.2) {
              var bell = Math.exp(-(diff * diff) / (2 * 0.06 * 0.06));
              var wave = 0.62 + 0.38 * Math.sin(this._phase * 1.7 - pos * 30);
              h = Math.min(100, base * (1 + 0.5 * bell * wave) + 8 * bell);
            } else {
              h = base * (0.88 + 0.12 * Math.sin(this._phase * 0.7 - pos * 16));
            }
            h = Math.round(h);
            if (diff <= 0.018 && diff >= -0.085) cls = 'wb-hot';
            else if (pos <= p) cls = 'wb-played';
            else cls = 'wb-rest';
          } else {
            var travel = 0.5 + 0.5 * Math.sin(this._phase - pos * 8.5);
            var swell = 0.75 + 0.25 * Math.sin(this._phase * 0.55 + pos * 19);
            h = Math.max(5, Math.min(100, Math.round(base * (0.62 + 0.44 * travel * swell))));
            if (p > 0.004 && pos <= p) cls = 'wb-played';
          }

          bars.push({ h: h, cls: cls, delay: delay });
        }

        if (d.active) statusText = '播放中 ' + (d.timeText || '0.0s');
        else if (p > 0.004) statusText = '已暂停 ' + Math.round(p * 100) + '%';
        else statusText = '点波形播放';
      }

      var sig = statusText + '|' + bars.map(function (b) { return b.h + b.cls; }).join(',');
      if (sig === this._lastSig) return;
      this._lastSig = sig;
      this.setData({ bars: bars, statusText: statusText });
    },

    onStageTap: function (e) {
      if (this.data.recording) return;
      var that = this;
      this.createSelectorQuery().select('.wave-canvas').boundingClientRect(function (rect) {
        if (!rect || !rect.width) return;
        var cx = NaN;
        if (e.detail && typeof e.detail.x === 'number') cx = e.detail.x;
        else if (e.changedTouches && e.changedTouches[0] && typeof e.changedTouches[0].x === 'number') cx = e.changedTouches[0].x;
        if (isNaN(cx)) cx = rect.left + rect.width * 0.5;
        var ratio = Math.min(1, Math.max(0, (cx - rect.left) / rect.width));
        that.triggerEvent('seek', { ratio: ratio, tone: that.data.tone });
      }).exec();
    }
  }
});
