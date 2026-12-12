/* ==========================================================
   Anaconda Arena — game2.js
   Match orchestration: online host, online client, offline
   practice, main loop, screen wiring, PWA registration.
   ========================================================== */
(function () {
  'use strict';
  const A = window.App;
  const $ = function (id) { return document.getElementById(id); };
  const FIXED = 1 / 60;

  A.isTouch = matchMedia('(hover: none)').matches || 'ontouchstart' in window;
  A.isMobile = /Android|iPhone|iPad|iPod|Mobile|Silk/i.test(navigator.userAgent);

  let mode = 'menu';            // menu | host | client | practice
  let localIdx = 0;
  let myName = '';
  let targetKills = 10;
  let roundEnded = false;
  let lastSnapshot = null;
  let snapAge = 0;
  let pred = null;
  let host = null, client = null, practice = null;
  let acc = 0, snapAcc = 0, inputAcc = 0;
  let visuals = new Set();
  let scoreboardShown = false;
  let lastHudHp = 100;
  const PARAMS = new URLSearchParams(location.search);
  const NO_RENDER = PARAMS.has('norender');

  /* ------------------------------------------------------- helpers */
  function code4() { return Net.makeCode(4); }

  function currentRows() {
    const rows = [];
    if (mode === 'host' || mode === 'practice') {
      const st = host ? host.state : practice.state;
      for (const k in st.players) {
        const p = st.players[k];
        rows.push({ idx: p.idx, name: p.name, kills: p.kills, deaths: p.deaths, alive: p.alive });
      }
    } else if (lastSnapshot) {
      lastSnapshot.pl.forEach(function (r) {
        rows.push({ idx: r[0], name: A.names[r[0]] || ('P' + r[0]), kills: r[7], deaths: r[8], alive: !!r[9] });
      });
    }
    return rows;
  }

  function lobbyRows() {
    const rows = [];
    if (mode === 'host') {
      const st = host.state;
      for (const k in st.players) {
        const p = st.players[k];
        rows.push({ idx: p.idx, name: p.name, host: p.idx === 0 });
      }
    } else if (mode === 'client' && A.names) {
      for (const k in A.names) rows.push({ idx: +k, name: A.names[k], host: +k === 0 });
    }
    return rows;
  }

  function refreshLobby() {
    A.ui.lobby(lobbyRows(), localIdx);
  }

  /* ------------------------------------------------------- events */
  function handleEvent(e) {
    if (e.t === 'shot') {
      const p = playerPos(e.p);
      if (p) {
        Arena.burst(p.x - Math.sin(p.yaw) * 0.9, 1.3, p.z - Math.cos(p.yaw) * 0.9, 0xbdf7ff, 12, 7, 1);
        if (nearLocal(p)) A.audio.shot();
      }
    } else if (e.t === 'impact') {
      Arena.burst(e.x, e.y, e.z, 0x9ff2ff, 16, 8, 1);
    } else if (e.t === 'hit') {
      const vp = playerPos(e.p);
      if (vp) Arena.burst(vp.x, 1.25, vp.z, 0xff9a6a, 14, 6, 1);
      if (e.p === localIdx) { A.hud.damage(); A.audio.hurt(); Arena.addShake(0.12); }
      if (e.by === localIdx) { A.hud.hitmarker(); A.audio.hit(); }
    } else if (e.t === 'kill') {
      const kn = A.names[e.k] || '—', vn = A.names[e.v] || '—';
      A.hud.feed(kn, vn, 'bolt');
      const p = playerPos(e.v);
      if (p) {
        Arena.burst(p.x, 1.2, p.z, p.color || 0xff5470, 90, 10, 2);
        Arena.shockwave(p.x, p.z, 0xff5470, 4);
        Arena.addShake(0.2);
      }
      if (e.v === localIdx || e.k === localIdx) A.audio.death();
    } else if (e.t === 'pickup') {
      Arena.burst(e.x, 1.2, e.z, 0x2fe08a, 20, 5, 1);
      Arena.shockwave(e.x, e.z, 0x2fe08a, 2.4);
      if (e.p === localIdx) A.audio.pickup();
    } else if (e.t === 'spawn') {
      Arena.shockwave(e.x, e.z, 0x45d6ff, 2.6);
    } else if (e.t === 'over') {
      finishRound(e.winner);
    }
  }

  function playerPos(idx) {
    if (mode === 'host' || mode === 'practice') {
      const st = host ? host.state : practice.state;
      return st.players[idx] || null;
    }
    if (lastSnapshot) {
      for (let i = 0; i < lastSnapshot.pl.length; i++) {
        const r = lastSnapshot.pl[i];
        if (r[0] === idx) return { x: r[1], z: r[2], yaw: r[3], color: Arena.PALETTE[idx % Arena.PALETTE.length] };
      }
    }
    return null;
  }

  function nearLocal(p) {
    const me = playerPos(localIdx);
    if (!me) return false;
    return Math.hypot(me.x - p.x, me.z - p.z) < 26;
  }

  function drainEvents(st) {
    while (st.events.length) {
      const e = st.events.shift();
      handleEvent(e);
      if (host) host.net.broadcast({ t: 'ev', e: e });
    }
    while (st.shock.length) {
      const s = st.shock.shift();
      Arena.shockwave(s.x, s.z, s.color, 3.2);
    }
  }

  /* ------------------------------------------------------- host */
  function startHost(code, name) {
    mode = 'host';
    localIdx = 0;
    roundEnded = false;
    lastSnapshot = null;
    A.names = {};
    A.names[0] = name;
    const st = Sim.create({ target: targetKills });
    Sim.addPlayer(st, { idx: 0, name: name, color: Arena.PALETTE[0] });
    host = { code: code, state: st, nextIdx: 1, conns: {}, acc: 0, snapAcc: 0, net: null };

    host.net = Net.host(code, {
      open: function () {
        A.ui.status('roomStatus', 'الغرفة جاهزة على رمز ' + code, 'ok');
      },
      conn: function () {},
      data: function (conn, msg) { onHostData(conn, msg); },
      close: function (conn) {
        const rec = host.conns[conn.peer];
        if (!rec) return;
        delete host.conns[conn.peer];
        Sim.removePlayer(host.state, rec.idx);
        delete A.names[rec.idx];
        host.net.broadcast({ t: 'lobby', players: lobbyRows(), names: A.names });
        refreshLobby();
      },
      error: function (err) {
        if (err && err.type === 'unavailable-id') {
          A.ui.status('roomStatus', 'الرمز مستخدم، جارٍ إنشاء غرفة أخرى…', 'error');
          host.net.destroy();
          startHost(code4(), name);
        } else {
          A.ui.status('roomStatus', 'تعذر الاتصال بخادم الغرف. تحقق من الشبكة.', 'error');
        }
      }
    });
  }

  function onHostData(conn, msg) {
    if (!msg || !msg.t) return;
    if (msg.t === 'join') {
      if (host.state.round.state === 'live') {
        host.net.send(conn, { t: 'error', m: 'المباراة بدأت بالفعل' });
        return;
      }
      const idx = host.nextIdx++;
      const name = String(msg.name || ('لاعب' + idx)).slice(0, 14);
      A.names[idx] = name;
      Sim.addPlayer(host.state, { idx: idx, name: name, color: Arena.PALETTE[idx % Arena.PALETTE.length] });
      host.conns[conn.peer] = { idx: idx };
      host.net.send(conn, {
        t: 'welcome', idx: idx, code: host.code, target: targetKills, names: A.names
      });
      host.net.broadcast({ t: 'lobby', players: lobbyRows(), names: A.names });
      refreshLobby();
      A.audio.ui();
    } else if (msg.t === 'in') {
      const rec = host.conns[conn.peer];
      if (!rec) return;
      Sim.setInput(host.state, rec.idx, msg.i || {});
    } else if (msg.t === 'rematch') {
      if (host.state.round.state === 'over') beginRound();
    }
  }

  function beginRound() {
    const st = host ? host.state : practice.state;
    Sim.start(st);
    roundEnded = false;
    lastSnapshot = null;
    A.hud.reset();
    A.ui.show('play');
    A.input.enabled = true;
    A.input.reset();
    if (host) host.net.broadcast({ t: 'start', target: st.round.target, names: A.names });
  }

  /* ------------------------------------------------------- client */
  function startClient(code, name) {
    mode = 'client';
    roundEnded = false;
    lastSnapshot = null;
    pred = null;
    A.names = {};
    A.ui.roomCode(code);
    A.ui.status('roomStatus', 'جارٍ الاتصال بالغرفة…');

    client = {
      code: code,
      ready: false,
      started: false,
      net: Net.join(code, {
        open: function () {
          client.net.send({ t: 'join', name: name });
          A.ui.status('roomStatus', 'تم الاتصال، في انتظار المضيف…', 'ok');
        },
        data: function (msg) { onClientData(msg); },
        close: function () {
          if (mode !== 'client') return;
          A.ui.show('room');
          A.ui.status('roomStatus', 'انقطع الاتصال بالمضيف. أعد المحاولة أو اطلب رمزاً جديداً.', 'error');
          A.input.enabled = false;
        },
        error: function (err) {
          const m = err && err.type === 'peer-unavailable'
            ? 'لا توجد غرفة بهذا الرمز. تأكد من الرمز ومن اتصال المضيف.'
            : 'تعذر الاتصال. تحقق من الإنترنت أو جرّب وضع التدريب.';
          A.ui.status('roomStatus', m, 'error');
          A.ui.status('menuStatus', m, 'error');
          mode = 'menu';
          A.ui.show('menu');
        }
      })
    };
  }

  function onClientData(msg) {
    if (!msg || !msg.t) return;
    if (msg.t === 'welcome') {
      localIdx = msg.idx;
      A.names = msg.names || {};
      targetKills = msg.target || 10;
      client.ready = true;
      A.ui.roomCode(msg.code);
      refreshLobby();
      A.ui.status('roomStatus', 'أنت في الغرفة، بانتظار بدء المضيف.', 'ok');
      pred = { x: 0, z: 0, vx: 0, vz: 0, yaw: 0, pitch: 0, dashT: 0, dashCd: 0, spdT: 0, bot: false, difficulty: 'normal' };
    } else if (msg.t === 'lobby') {
      A.names = msg.names || A.names;
      refreshLobby();
    } else if (msg.t === 'start') {
      client.started = true;
      roundEnded = false;
      A.hud.reset();
      A.ui.show('play');
      A.input.enabled = true;
      A.input.reset();
    } else if (msg.t === 'state') {
      applySnapshot(msg);
    } else if (msg.t === 'ev') {
      handleEvent(msg.e);
    } else if (msg.t === 'error') {
      A.ui.status('roomStatus', msg.m || 'خطأ من المضيف', 'error');
    }
  }

  function applySnapshot(snap) {
    lastSnapshot = snap;
    snapAge = 0;
    const seen = new Set();
    snap.pl.forEach(function (r) {
      seen.add(r[0]);
      if (!visuals.has(r[0])) {
        Arena.addPlayer(r[0], Arena.PALETTE[r[0] % Arena.PALETTE.length], A.names[r[0]] || ('P' + r[0]));
        visuals.add(r[0]);
      }
    });
    visuals.forEach(function (idx) {
      if (!seen.has(idx)) { Arena.removePlayer(idx); visuals.delete(idx); }
    });
    if (snap.rs === 'over' && !roundEnded) finishRound(snap.wn);
  }

  /* ------------------------------------------------------- practice */
  function startPractice(difficulty) {
    mode = 'practice';
    localIdx = 0;
    roundEnded = false;
    lastSnapshot = null;
    const st = Sim.create({ target: targetKills });
    Sim.addPlayer(st, { idx: 0, name: myName, color: Arena.PALETTE[0] });
    A.names = {};
    A.names[0] = myName;
    const botNames = ['ARES-01', 'KRAIT', 'VIPER'];
    const count = difficulty === 'easy' ? 2 : 3;
    for (let i = 0; i < count; i++) {
      Sim.addPlayer(st, {
        idx: i + 1, name: botNames[i], color: Arena.PALETTE[(i + 1) % Arena.PALETTE.length],
        bot: true, difficulty: difficulty
      });
      A.names[i + 1] = botNames[i];
    }
    practice = { state: st };
    Sim.start(st);
    A.ui.show('play');
    A.input.enabled = true;
    A.input.reset();
    A.audio.resume();
  }

  /* ------------------------------------------------------- round end */
  function finishRound(winnerIdx) {
    if (roundEnded) return;
    roundEnded = true;
    A.input.enabled = false;
    if (document.pointerLockElement) document.exitPointerLock();

    const rows = currentRows().sort(function (a, b) { return b.kills - a.kills; });
    const me = rows.filter(function (r) { return r.idx === localIdx; })[0] || { kills: 0, deaths: 0 };
    const won = winnerIdx === localIdx;
    const storeMode = mode === 'practice' ? 'practice' : 'online';
    A.store.recordMatch(storeMode, me.kills, me.deaths, won);
    A.ui.stats();

    $('overTitle').textContent = won ? 'فوز' : (winnerIdx >= 0 ? 'انتهت المباراة' : 'انتهى الوقت');
    $('overSub').textContent = (A.names[winnerIdx] || 'لا أحد') + ' في المقدمة بـ ' + (rows[0] ? rows[0].kills : 0) + ' قتلة';

    let html = '';
    rows.forEach(function (r, i) {
      html += '<tr class="' + (r.idx === winnerIdx ? 'win' : '') + '"><td>' + (i + 1) + '</td><td>' +
        A.escapeHtml(r.name) + (r.idx === localIdx ? ' (أنت)' : '') + '</td><td>' + r.kills + '</td><td>' + r.deaths + '</td></tr>';
    });
    $('overBody').innerHTML = html;

    $('btnRematch').classList.toggle('hidden', mode === 'client');
    if (won) A.audio.win(); else A.audio.lose();
    setTimeout(function () { A.ui.show('over'); }, 700);
  }

  /* ------------------------------------------------------- leave */
  function leaveMatch(toMenu) {
    if (host) { host.net.destroy(); host = null; }
    if (client) { client.net.destroy(); client = null; }
    practice = null;
    mode = 'menu';
    A.input.enabled = false;
    A.input.reset();
    Arena.clearPlayers();
    visuals.clear();
    lastSnapshot = null;
    pred = null;
    A.hud.reset();
    if (document.pointerLockElement) document.exitPointerLock();
    if (toMenu !== false) A.ui.show('menu');
  }
  A.leaveMatch = leaveMatch;

  /* ------------------------------------------------------- loop */
  function stepMatch(dt) {
    const st = host ? host.state : practice.state;
    if (st.round.state === 'lobby') return;
    const inp = A.input.read();
    Sim.setInput(st, localIdx, inp);

    acc += dt;
    let guard = 0;
    while (acc >= FIXED && guard < 6) {
      Sim.step(st, FIXED);
      acc -= FIXED;
      guard++;
    }
    if (acc > 0.5) acc = 0;
    drainEvents(st);

    if (host) {
      snapAcc += dt;
      if (snapAcc >= 0.05) {
        snapAcc = 0;
        host.net.broadcast(Object.assign({ t: 'state' }, Sim.snapshot(st)));
      }
    }
    if (st.round.state === 'over' && !roundEnded) finishRound(st.round.winner);
  }

  function stepClient(dt) {
    if (!client || !client.ready) return;
    const inp = A.input.read();
    inputAcc += dt;
    if (inputAcc >= 0.033) {
      inputAcc = 0;
      client.net.send({ t: 'in', i: { mx: +inp.mx.toFixed(2), mz: +inp.mz.toFixed(2), yaw: +inp.yaw.toFixed(3), pitch: +inp.pitch.toFixed(3), fire: inp.fire, dash: inp.dash } });
    }
    if (pred && lastSnapshot && client.started) {
      Sim.stepMove(pred, inp, dt);
      const me = lastSnapshot.pl.filter(function (r) { return r[0] === localIdx; })[0];
      if (me) {
        const dx = me[1] - pred.x, dz = me[2] - pred.z;
        const d = Math.hypot(dx, dz);
        if (d > 1.8) { pred.x = me[1]; pred.z = me[2]; pred.vx = 0; pred.vz = 0; }
        else { pred.x += dx * Math.min(1, dt * 5); pred.z += dz * Math.min(1, dt * 5); }
      }
    }
    snapAge += dt;
  }

  function syncVisuals(dt) {
    if (mode === 'host' || mode === 'practice') {
      const st = host ? host.state : practice.state;
      const seen = new Set();
      for (const k in st.players) {
        const p = st.players[k];
        seen.add(p.idx);
        if (!visuals.has(p.idx)) {
          Arena.addPlayer(p.idx, p.color, p.name);
          visuals.add(p.idx);
        }
        Arena.updatePlayer(p.idx, {
          x: p.x, z: p.z, yaw: p.yaw, pitch: p.pitch, hp: p.hp, alive: p.alive,
          shield: p.shield, vx: p.vx, vz: p.vz, muzzle: p.muzzle, isLocal: p.idx === localIdx
        }, dt);
      }
      visuals.forEach(function (idx) {
        if (!seen.has(idx)) { Arena.removePlayer(idx); visuals.delete(idx); }
      });
      Arena.setProjectiles(st.projectiles);
      Arena.setPowerups(st.powerups);
    } else if (mode === 'client' && lastSnapshot) {
      const extra = Math.min(0.12, snapAge);
      lastSnapshot.pl.forEach(function (r) {
        const isMe = r[0] === localIdx;
        Arena.updatePlayer(r[0], {
          x: isMe && pred ? pred.x : r[1],
          z: isMe && pred ? pred.z : r[2],
          yaw: r[3], pitch: r[4], hp: r[5], alive: !!r[9],
          shield: r[10], vx: r[13], vz: r[14], muzzle: r[15], isLocal: isMe
        }, dt);
      });
      Arena.setProjectiles(lastSnapshot.pr.map(function (p) {
        return { id: p[0], x: p[1] + p[4] * extra, y: p[2] + p[5] * extra, z: p[3] + p[6] * extra, vx: p[4], vy: p[5], vz: p[6] };
      }));
      Arena.setPowerups(lastSnapshot.pu.map(function (p) {
        return { slot: p[0], type: p[1], active: !!p[2], x: p[3], z: p[4] };
      }));
    }
  }

  function renderHud() {
    let me = null;
    if (mode === 'host' || mode === 'practice') {
      const st = host ? host.state : practice.state;
      me = st.players[localIdx];
      if (me) {
        A.hud.vitals(me.hp, me.en, me.dashCd, Sim.CFG.dashCd);
        A.hud.timer(st.round.left, st.round.target);
        A.hud.players(currentRows(), localIdx);
        if (scoreboardShown) A.hud.scoreboard(currentRows(), localIdx, true);
        if (me.hp < lastHudHp - 6) A.hud.damage();
        lastHudHp = me.hp;
      }
    } else if (mode === 'client' && lastSnapshot) {
      const row = lastSnapshot.pl.filter(function (r) { return r[0] === localIdx; })[0];
      if (row) {
        A.hud.vitals(row[5], row[6], pred ? pred.dashCd : 0, Sim.CFG.dashCd);
        if (row[5] < lastHudHp - 6) A.hud.damage();
        lastHudHp = row[5];
      }
      A.hud.timer(lastSnapshot.rt, lastSnapshot.kt);
      A.hud.players(currentRows(), localIdx);
      if (scoreboardShown) A.hud.scoreboard(currentRows(), localIdx, true);
    }
  }

  let camTarget = { x: 0, z: 0 };

  let fpsCounter = 0, fpsTimer = 0, fpsValue = 0;

  function frame() {
    const dt = Arena.tick();
    fpsCounter++; fpsTimer += dt;
    if (fpsTimer >= 1) { fpsValue = Math.round(fpsCounter / fpsTimer); fpsCounter = 0; fpsTimer = 0; }

    if (mode === 'host' || mode === 'practice') {
      stepMatch(dt);
      const st = host ? host.state : practice.state;
      const me = st.players[localIdx];
      if (me) camTarget = { x: me.x, z: me.z };
      syncVisuals(dt);
      renderHud();
    } else if (mode === 'client') {
      stepClient(dt);
      if (pred) camTarget = { x: pred.x, z: pred.z };
      syncVisuals(dt);
      renderHud();
    } else {
      camTarget = { x: 0, z: 0 };
      attractIdle(dt);
    }

    Arena.updateCamera(dt, camTarget, A.input.yaw, A.input.pitch, mode === 'menu');
    if (!NO_RENDER) Arena.render();
    requestAnimationFrame(frame);
  }

  let attractPlayers = false;
  function attractIdle(dt) {
    if (!attractPlayers) {
      attractPlayers = true;
      const poses = [
        { idx: 900, name: 'ARES-01', color: Arena.PALETTE[0], x: -4, z: 6, yaw: 0.6 },
        { idx: 901, name: 'KRAIT', color: Arena.PALETTE[1], x: 5, z: 4, yaw: -1.2 },
        { idx: 902, name: 'VIPER', color: Arena.PALETTE[2], x: 1, z: -6, yaw: 2.4 }
      ];
      poses.forEach(function (p) {
        Arena.addPlayer(p.idx, p.color, p.name);
        p.baseYaw = p.yaw;
        p.mesh = p;
      });
      attractPlayers = poses;
    }
    if (Array.isArray(attractPlayers)) {
      attractPlayers.forEach(function (p, i) {
        Arena.updatePlayer(p.idx, {
          x: p.x, z: p.z, yaw: p.baseYaw + Math.sin(performance.now() * 0.0004 + i) * 0.35,
          pitch: 0, hp: 100, alive: true, shield: 0, vx: 0, vz: 0, muzzle: 0, isLocal: false
        }, dt);
      });
      Arena.setProjectiles([]);
      Arena.setPowerups(Sim.POWER_SPOTS.map(function (s, i) {
        return { slot: i, x: s.x, z: s.z, type: ['health', 'shield', 'damage', 'speed'][i % 4], active: true };
      }));
    }
  }

  function clearAttract() {
    if (Array.isArray(attractPlayers)) {
      attractPlayers.forEach(function (p) { Arena.removePlayer(p.idx); });
    }
    attractPlayers = false;
    visuals.clear();
  }

  /* ------------------------------------------------------- wiring */
  function boot() {
    const settings = A.store.get('settings');
    let quality = settings.quality;
    if (quality === 'auto') quality = A.isMobile || A.isTouch ? 'medium' : 'high';
    const qOverride = new URLSearchParams(location.search).get('q');
    if (qOverride && ['high', 'medium', 'low'].indexOf(qOverride) >= 0) quality = qOverride;
    Arena.init($('scene'), quality);
    A.input.init($('scene'));
    A.hud.init();
    A.ui.stats();

    myName = A.store.get('name') || '';
    if (myName) $('nameInput').value = myName;
    if (A.isTouch) document.body.classList.add('touch');

    // restore settings widgets
    const sndBtn = $('btnSound');
    if (sndBtn) {
      const paint = function () {
        const on = A.store.get('settings.sfx');
        A.audio.enabled = on;
        sndBtn.textContent = on ? 'الصوت: مفعّل' : 'الصوت: مكتوم';
        sndBtn.classList.toggle('active', on);
      };
      paint();
      sndBtn.addEventListener('click', function () {
        A.store.set('settings.sfx', !A.store.get('settings.sfx'));
        paint(); A.audio.resume(); A.audio.ui();
      });
    }
    const qualSel = $('qualitySel');
    if (qualSel) {
      qualSel.value = settings.quality;
      qualSel.addEventListener('change', function () {
        A.store.set('settings.quality', qualSel.value);
        let q = qualSel.value;
        if (q === 'auto') q = A.isMobile || A.isTouch ? 'medium' : 'high';
        Arena.setQuality(q);
      });
    }
    const sens = $('sensRange');
    if (sens) {
      sens.value = settings.sensitivity;
      sens.addEventListener('input', function () { A.store.set('settings.sensitivity', parseFloat(sens.value)); });
    }
    const diffSel = $('diffSel');
    if (diffSel) {
      diffSel.value = settings.difficulty;
      diffSel.addEventListener('change', function () {
        A.store.set('settings.difficulty', diffSel.value);
        refreshDiffChips();
      });
    }

    // name persistence
    const nameInput = $('nameInput');
    nameInput.addEventListener('change', function () {
      myName = nameInput.value.trim().slice(0, 14);
      A.store.set('name', myName);
    });

    // target chips
    document.querySelectorAll('#targetChips .chip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('#targetChips .chip').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        targetKills = parseInt(btn.dataset.target, 10) || 10;
        A.audio.ui();
      });
    });

    $('btnCreate').addEventListener('click', function () {
      myName = (nameInput.value.trim() || 'لاعب').slice(0, 14);
      A.store.set('name', myName);
      A.audio.resume(); A.audio.ui();
      clearAttract();
      const code = code4();
      A.store.set('lastCode', code);
      A.ui.show('room');
      A.ui.roomCode(code);
      $('btnStart').classList.remove('hidden');
      $('roomStatus').textContent = '';
      startHost(code, myName);
      refreshLobby();
    });

    $('btnJoin').addEventListener('click', function () {
      const code = ($('codeInput').value || '').trim().toUpperCase();
      if (code.length < 4) { A.ui.status('menuStatus', 'اكتب رمز الغرفة المكوّن من أربعة أحرف.', 'error'); return; }
      myName = (nameInput.value.trim() || 'لاعب').slice(0, 14);
      A.store.set('name', myName);
      A.audio.resume(); A.audio.ui();
      clearAttract();
      A.ui.show('room');
      A.ui.roomCode(code);
      $('btnStart').classList.add('hidden');
      startClient(code, myName);
      refreshLobby();
    });

    $('btnPractice').addEventListener('click', function () {
      myName = (nameInput.value.trim() || 'لاعب').slice(0, 14);
      A.store.set('name', myName);
      A.audio.resume(); A.audio.ui();
      clearAttract();
      startPractice(A.store.get('settings.difficulty') || 'normal');
    });

    $('btnStart').addEventListener('click', function () {
      if (mode !== 'host') return;
      if (Object.keys(host.state.players).length < 2) {
        A.ui.status('roomStatus', 'تحتاج لاعباً آخر على الأقل. شارك الرمز ' + host.code, 'error');
        return;
      }
      A.audio.ui();
      beginRound();
    });

    $('btnCopy').addEventListener('click', function () {
      const url = location.origin + location.pathname + '?room=' + (mode === 'client' ? client.code : host ? host.code : '');
      const done = function () { A.ui.status('roomStatus', 'تم نسخ رابط الدعوة.', 'ok'); };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, function () { A.ui.status('roomStatus', url); });
      else A.ui.status('roomStatus', url);
    });

    $('btnLeave').addEventListener('click', function () { leaveMatch(true); A.audio.ui(); });
    $('btnResume').addEventListener('click', function () { A.ui.show('play'); A.input.enabled = true; });
    $('btnQuit').addEventListener('click', function () { leaveMatch(true); });
    $('btnBackMenu').addEventListener('click', function () { leaveMatch(true); });
    $('btnRematch').addEventListener('click', function () {
      if (mode === 'host' || mode === 'practice') beginRound();
      else if (mode === 'client') { client.net.send({ t: 'rematch' }); }
    });

    A.input.onPause = function () {
      if (A.ui.screen === 'play') { A.ui.show('pause'); A.input.enabled = false; }
      else if (A.ui.screen === 'pause') { A.ui.show('play'); A.input.enabled = true; }
    };
    A.input.onScoreboard = function (show) {
      scoreboardShown = show;
      A.hud.scoreboard(currentRows(), localIdx, show);
    };

    // deep link ?room=CODE
    const params = new URLSearchParams(location.search);
    const room = (params.get('room') || '').toUpperCase();
    if (room) {
      $('codeInput').value = room;
      A.ui.status('menuStatus', 'تمت قراءة رمز الغرفة من الرابط. اضغط «انضمام».');
    }

    A.ui.show('menu');
    requestAnimationFrame(frame);

    // hide loader
    setTimeout(function () {
      const l = $('loader');
      if (l) { l.classList.add('done'); setTimeout(function () { l.remove(); }, 500); }
    }, 350);

    // PWA
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
    window.addEventListener('online', function () { A.ui.status('menuStatus', 'عاد الاتصال بالإنترنت.', 'ok'); });
    window.addEventListener('offline', function () {
      A.ui.status('menuStatus', 'لا يوجد إنترنت الآن. وضع التدريب يعمل بدون شبكة.', 'error');
    });
  }

  /* ------------------------------------------------------- debug hooks
     Small read-only helpers used by the automated tests in tools/. */
  A.debug = function () {
    const round = (mode === 'host' || mode === 'practice')
      ? (host ? host.state.round : practice.state.round)
      : (lastSnapshot ? { state: lastSnapshot.rs, left: lastSnapshot.rt, target: lastSnapshot.kt, winner: lastSnapshot.wn } : null);
    return {
      mode: mode, localIdx: localIdx, screen: A.ui.screen,
      names: A.names, rows: currentRows(), round: round,
      pred: pred ? { x: +pred.x.toFixed(2), z: +pred.z.toFixed(2) } : null,
      fps: fpsValue
    };
  };

  A.debugPlayers = function () {
    if (mode === 'host' || mode === 'practice') {
      const st = host ? host.state : practice.state;
      return Object.keys(st.players).map(function (k) {
        const p = st.players[k];
        return { idx: p.idx, name: p.name, x: +p.x.toFixed(2), z: +p.z.toFixed(2), hp: Math.round(p.hp), kills: p.kills, deaths: p.deaths, alive: p.alive };
      });
    }
    if (lastSnapshot) {
      return lastSnapshot.pl.map(function (r) {
        return { idx: r[0], x: r[1], z: r[2], hp: r[5], kills: r[7], deaths: r[8], alive: !!r[9] };
      });
    }
    return [];
  };

  function refreshDiffChips() {
    const d = A.store.get('settings.difficulty');
    document.querySelectorAll('#diffChips .chip').forEach(function (b) {
      b.classList.toggle('active', b.dataset.diff === d);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    boot();
    document.querySelectorAll('#diffChips .chip').forEach(function (b) {
      b.addEventListener('click', function () {
        A.store.set('settings.difficulty', b.dataset.diff);
        refreshDiffChips();
        A.audio.resume(); A.audio.ui();
      });
    });
    refreshDiffChips();
  });
})();
