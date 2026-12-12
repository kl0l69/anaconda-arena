/* ==========================================================
   Anaconda Arena — game.js
   Storage, audio, input, interface, HUD.
   ========================================================== */
(function () {
  'use strict';
  const A = window.App = window.App || {};

  /* ------------------------------------------------------- storage */
  const STORE_KEY = 'anaconda-arena.v1';
  const DEFAULTS = {
    name: '',
    lastCode: '',
    settings: { sensitivity: 1, quality: 'auto', sfx: true, difficulty: 'normal' },
    stats: {
      online: { kills: 0, deaths: 0, wins: 0, matches: 0 },
      practice: { kills: 0, deaths: 0, wins: 0, matches: 0 }
    }
  };

  function deepMerge(base, extra) {
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    for (const k in extra) {
      if (extra[k] && typeof extra[k] === 'object' && !Array.isArray(extra[k]) && base[k] && typeof base[k] === 'object') {
        out[k] = deepMerge(base[k], extra[k]);
      } else if (extra[k] !== undefined) {
        out[k] = extra[k];
      }
    }
    return out;
  }

  A.store = {
    data: deepMerge(DEFAULTS, {}),
    load: function () {
      try {
        const raw = localStorage.getItem(STORE_KEY);
        if (raw) this.data = deepMerge(DEFAULTS, JSON.parse(raw));
      } catch (e) { this.data = deepMerge(DEFAULTS, {}); }
      return this.data;
    },
    save: function () {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(this.data)); } catch (e) {}
    },
    set: function (path, value) {
      const parts = path.split('.');
      let o = this.data;
      for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]] = o[parts[i]] || {};
      o[parts[parts.length - 1]] = value;
      this.save();
    },
    get: function (path) {
      const parts = path.split('.');
      let o = this.data;
      for (let i = 0; i < parts.length; i++) { if (o == null) return undefined; o = o[parts[i]]; }
      return o;
    },
    recordMatch: function (mode, kills, deaths, won) {
      const s = this.data.stats[mode] || (this.data.stats[mode] = { kills: 0, deaths: 0, wins: 0, matches: 0 });
      s.kills += kills; s.deaths += deaths; s.matches += 1; if (won) s.wins += 1;
      this.save();
    }
  };
  A.store.load();

  /* ------------------------------------------------------- audio */
  A.audio = {
    ctx: null,
    master: null,
    enabled: true,
    init: function () {
      if (this.ctx) return;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.32;
      this.master.connect(this.ctx.destination);
    },
    resume: function () {
      this.init();
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    tone: function (freq, dur, type, gain, slideTo) {
      if (!this.enabled) return;
      this.init();
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain || 0.3, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.02);
    },
    noise: function (dur, gain, filterFreq) {
      if (!this.enabled) return;
      this.init();
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const len = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filterFreq || 1400;
      const g = this.ctx.createGain();
      g.gain.value = gain || 0.3;
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t);
    },
    shot: function () { this.tone(680, 0.09, 'square', 0.12, 220); this.noise(0.07, 0.14, 2600); },
    hit: function () { this.tone(1200, 0.06, 'triangle', 0.16, 900); },
    hurt: function () { this.tone(160, 0.16, 'sawtooth', 0.2, 70); },
    death: function () { this.tone(240, 0.42, 'sawtooth', 0.22, 60); this.noise(0.4, 0.24, 900); },
    pickup: function () { this.tone(520, 0.1, 'sine', 0.18, 880); setTimeout(() => this.tone(880, 0.12, 'sine', 0.14, 1180), 70); },
    dash: function () { this.noise(0.16, 0.16, 3200); },
    ui: function () { this.tone(440, 0.05, 'sine', 0.1, 620); },
    win: function () { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.22, 'triangle', 0.18), i * 110)); },
    lose: function () { [392, 330, 262].forEach((f, i) => setTimeout(() => this.tone(f, 0.3, 'sine', 0.16), i * 140)); }
  };

  /* ------------------------------------------------------- input */
  const keys = Object.create(null);
  const input = {
    yaw: 0,
    pitch: 0,
    fire: false,
    dash: false,
    stick: { x: 0, y: 0 },
    look: { active: false, id: -1, x: 0, y: 0 },
    pointerLocked: false,
    enabled: false,
    onPause: null,
    onScoreboard: null,

    init: function (canvas) {
      const self = this;
      const sens = function () { return A.store.get('settings.sensitivity') || 1; };

      window.addEventListener('keydown', function (e) {
        keys[e.code] = true;
        if (e.code === 'Tab') { e.preventDefault(); self.onScoreboard && self.onScoreboard(true); }
        if (e.code === 'Escape' && self.enabled) { self.onPause && self.onPause(); }
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) >= 0 && self.enabled) e.preventDefault();
      });
      window.addEventListener('keyup', function (e) {
        keys[e.code] = false;
        if (e.code === 'Tab') { e.preventDefault(); self.onScoreboard && self.onScoreboard(false); }
      });

      canvas.addEventListener('mousedown', function (e) {
        if (!self.enabled) return;
        if (e.button === 0) self.fire = true;
        if (!self.pointerLocked && canvas.requestPointerLock) canvas.requestPointerLock();
      });
      window.addEventListener('mouseup', function (e) { if (e.button === 0) self.fire = false; });
      document.addEventListener('pointerlockchange', function () {
        self.pointerLocked = document.pointerLockElement === canvas;
      });
      window.addEventListener('mousemove', function (e) {
        if (!self.pointerLocked || !self.enabled) return;
        const s = sens();
        self.yaw -= (e.movementX || 0) * 0.0024 * s;
        self.pitch = Math.max(-0.5, Math.min(0.9, self.pitch + (e.movementY || 0) * 0.0018 * s));
      });
      window.addEventListener('contextmenu', function (e) { if (self.enabled) e.preventDefault(); });

      /* ---- touch ---- */
      const stick = document.getElementById('stick');
      const knob = document.getElementById('stickKnob');
      const fireBtn = document.getElementById('btnFire');
      const dashBtn = document.getElementById('btnDash');

      function stickMove(t) {
        const r = stick.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        let dx = (t.clientX - cx) / (r.width / 2);
        let dy = (t.clientY - cy) / (r.height / 2);
        const len = Math.hypot(dx, dy);
        if (len > 1) { dx /= len; dy /= len; }
        self.stick.x = dx; self.stick.y = dy;
        knob.style.transform = 'translate(' + (dx * r.width * 0.3) + 'px,' + (dy * r.height * 0.3) + 'px)';
      }
      if (stick) {
        stick.addEventListener('pointerdown', function (e) {
          e.preventDefault(); stick.setPointerCapture(e.pointerId); stickMove(e);
        });
        stick.addEventListener('pointermove', function (e) {
          if (e.buttons === 0 && e.pressure === 0) return;
          stickMove(e);
        });
        const reset = function () {
          self.stick.x = 0; self.stick.y = 0;
          knob.style.transform = 'translate(0,0)';
        };
        stick.addEventListener('pointerup', reset);
        stick.addEventListener('pointercancel', reset);
        stick.addEventListener('pointerleave', function (e) { if (e.buttons === 0) reset(); });
      }
      if (fireBtn) {
        fireBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); self.fire = true; });
        fireBtn.addEventListener('pointerup', function () { self.fire = false; });
        fireBtn.addEventListener('pointercancel', function () { self.fire = false; });
        fireBtn.addEventListener('pointerleave', function () { self.fire = false; });
      }
      if (dashBtn) {
        dashBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); self.dash = true; });
      }

      canvas.addEventListener('pointerdown', function (e) {
        if (!self.enabled || e.pointerType === 'mouse') return;
        if (e.clientX < window.innerWidth * 0.34) return;
        self.look.active = true; self.look.id = e.pointerId;
        self.look.x = e.clientX; self.look.y = e.clientY;
      });
      canvas.addEventListener('pointermove', function (e) {
        if (!self.look.active || e.pointerId !== self.look.id) return;
        const s = sens();
        self.yaw -= (e.clientX - self.look.x) * 0.0055 * s;
        self.pitch = Math.max(-0.5, Math.min(0.9, self.pitch + (e.clientY - self.look.y) * 0.004 * s));
        self.look.x = e.clientX; self.look.y = e.clientY;
      });
      const endLook = function (e) {
        if (e.pointerId === self.look.id) { self.look.active = false; self.look.id = -1; }
      };
      canvas.addEventListener('pointerup', endLook);
      canvas.addEventListener('pointercancel', endLook);
    },

    reset: function () {
      this.yaw = 0; this.pitch = 0; this.fire = false; this.dash = false;
      this.stick.x = 0; this.stick.y = 0;
      for (const k in keys) keys[k] = false;
      const knob = document.getElementById('stickKnob');
      if (knob) knob.style.transform = 'translate(0,0)';
    },

    /* returns a normalised world-space movement + aim */
    read: function () {
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      let mx = 0, mz = 0;
      if (keys.KeyW || keys.ArrowUp) { mx += fx; mz += fz; }
      if (keys.KeyS || keys.ArrowDown) { mx -= fx; mz -= fz; }
      if (keys.KeyD || keys.ArrowRight) { mx += rx; mz += rz; }
      if (keys.KeyA || keys.ArrowLeft) { mx -= rx; mz -= rz; }
      if (Math.abs(this.stick.x) > 0.08 || Math.abs(this.stick.y) > 0.08) {
        mx += fx * (-this.stick.y) + rx * this.stick.x;
        mz += fz * (-this.stick.y) + rz * this.stick.x;
      }
      const len = Math.hypot(mx, mz);
      if (len > 1) { mx /= len; mz /= len; }
      const dashNow = this.dash || !!keys.Space || !!keys.ShiftLeft;
      this.dash = false;
      return { mx: mx, mz: mz, yaw: this.yaw, pitch: this.pitch, fire: this.fire, dash: dashNow };
    }
  };
  A.input = input;

  /* ------------------------------------------------------- interface */
  const $ = function (id) { return document.getElementById(id); };

  A.ui = {
    screen: 'menu',
    show: function (name) {
      ['menu', 'room', 'pause', 'over'].forEach(function (s) {
        const el = $(s);
        if (el) el.classList.toggle('hidden', s !== name);
      });
      this.screen = name;
      const playing = name === 'play' || name === 'pause';
      $('hud').classList.toggle('hidden', !playing);
      $('touch').classList.toggle('hidden', !(playing && A.isTouch));
      if (name !== 'pause' && document.pointerLockElement) document.exitPointerLock();
    },
    status: function (id, text, kind) {
      const el = $(id);
      if (!el) return;
      el.textContent = text || '';
      el.className = 'status' + (kind ? ' ' + kind : '');
    },
    roomCode: function (code) {
      $('roomCode').textContent = code;
      $('hudCode').textContent = code;
    },
    lobby: function (players, myIdx) {
      const list = $('lobbyList');
      list.innerHTML = '';
      players.forEach(function (p) {
        const li = document.createElement('li');
        if (p.host) li.className = 'host';
        li.innerHTML = '<span class="pip"></span><span class="name"></span>' +
          (p.idx === myIdx ? '<span class="you">أنت</span>' : '');
        li.querySelector('.name').textContent = p.name;
        list.appendChild(li);
      });
    },
    stats: function () {
      const el = $('stats');
      if (!el) return;
      const s = A.store.get('stats');
      const on = s.online, pr = s.practice;
      el.innerHTML =
        '<div><b>' + (on.kills + pr.kills) + '</b><span>قتلات</span></div>' +
        '<div><b>' + (on.wins + pr.wins) + '</b><span>انتصارات</span></div>' +
        '<div><b>' + (on.matches + pr.matches) + '</b><span>مباريات</span></div>' +
        '<div><b>' + on.wins + '/' + pr.wins + '</b><span>أونلاين/تدريب</span></div>';
    }
  };

  /* ------------------------------------------------------- HUD */
  const hudEls = {};
  A.hud = {
    init: function () {
      ['hudTime', 'hudTarget', 'hudPlayers', 'hpFill', 'hpText', 'enFill', 'enText',
        'dashFill', 'killfeed', 'hitmarker', 'scoreboard', 'sbBody', 'dmgFlash'].forEach(function (id) {
        hudEls[id] = $(id);
      });
    },
    reset: function () {
      hudEls.killfeed.innerHTML = '';
      hudEls.dmgFlash.style.opacity = 0;
    },
    vitals: function (hp, en, dashCd, dashMax) {
      const h = Math.max(0, Math.min(100, hp));
      hudEls.hpFill.style.width = h + '%';
      hudEls.hpFill.className = 'hp' + (h < 35 ? ' low' : '');
      hudEls.hpText.textContent = Math.round(h);
      hudEls.enFill.style.width = Math.max(0, Math.min(100, en)) + '%';
      hudEls.enText.textContent = Math.round(en);
      const ready = 1 - Math.min(1, dashCd / dashMax);
      hudEls.dashFill.style.background =
        'conic-gradient(' + (ready >= 1 ? '#2fe08a' : '#45d6ff') + ' ' + (ready * 360) + 'deg, rgba(255,255,255,0.06) 0deg)';
    },
    timer: function (seconds, target) {
      const s = Math.max(0, Math.ceil(seconds));
      hudEls.hudTime.textContent = Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2);
      if (target) hudEls.hudTarget.textContent = 'الهدف ' + target;
    },
    players: function (rows, myIdx) {
      let html = '';
      rows.slice(0, 6).forEach(function (r) {
        html += '<div class="' + (r.idx === myIdx ? 'me' : '') + '"><span>' + escapeHtml(r.name) + '</span><b>' + r.kills + '</b></div>';
      });
      hudEls.hudPlayers.innerHTML = html;
    },
    feed: function (killer, victim, weapon) {
      const d = document.createElement('div');
      d.innerHTML = '<span class="k"></span><span class="w">⟶ ' + (weapon || 'bolt') + ' ⟶</span><span class="v"></span>';
      d.querySelector('.k').textContent = killer;
      d.querySelector('.v').textContent = victim;
      hudEls.killfeed.appendChild(d);
      while (hudEls.killfeed.children.length > 5) hudEls.killfeed.removeChild(hudEls.killfeed.firstChild);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 5200);
    },
    hitmarker: function () {
      hudEls.hitmarker.classList.add('on');
      setTimeout(function () { hudEls.hitmarker.classList.remove('on'); }, 110);
    },
    damage: function () {
      hudEls.dmgFlash.style.opacity = 0.9;
      setTimeout(function () { hudEls.dmgFlash.style.opacity = 0; }, 160);
    },
    scoreboard: function (rows, myIdx, show) {
      if (!show) { hudEls.scoreboard.classList.add('hidden'); return; }
      let html = '';
      rows.slice().sort(function (a, b) { return b.kills - a.kills; }).forEach(function (r) {
        html += '<tr><td>' + escapeHtml(r.name) + (r.idx === myIdx ? ' (أنت)' : '') + '</td><td>' + r.kills + '</td><td>' + r.deaths + '</td></tr>';
      });
      hudEls.sbBody.innerHTML = html;
      hudEls.scoreboard.classList.remove('hidden');
    }
  };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  A.escapeHtml = escapeHtml;
})();
