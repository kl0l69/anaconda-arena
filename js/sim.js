/* ==========================================================
   Anaconda Arena — sim.js
   Deterministic game rules. Used by the online host, the
   offline practice mode and the client-side prediction.
   ========================================================== */
(function () {
  'use strict';

  const CFG = {
    half: 22,
    pR: 0.42,
    speed: 6.4,
    dashSpeed: 15.5,
    dashTime: 0.16,
    dashCd: 1.9,
    maxHp: 100,
    maxEn: 100,
    enRegen: 17,
    shotCost: 5,
    shotDmg: 16,
    shotSpeed: 44,
    shotCd: 0.14,
    shotLife: 1.7,
    respawn: 3.2,
    roundTime: 240,
    powerRespawn: 11,
    botRespawn: 3.2
  };

  const COVER = [
    { x: -10, z: -10, w: 4.0, d: 4.0, h: 2.6 },
    { x: 10, z: -10, w: 4.0, d: 4.0, h: 2.6 },
    { x: -10, z: 10, w: 4.0, d: 4.0, h: 2.6 },
    { x: 10, z: 10, w: 4.0, d: 4.0, h: 2.6 },
    { x: 0, z: 0, w: 7.0, d: 7.0, h: 1.0 },
    { x: -17, z: 0, w: 2.4, d: 7.0, h: 3.2 },
    { x: 17, z: 0, w: 2.4, d: 7.0, h: 3.2 },
    { x: 0, z: -17, w: 9.0, d: 2.2, h: 2.9 },
    { x: 0, z: 17, w: 9.0, d: 2.2, h: 2.9 },
    { x: -6.5, z: -5.0, w: 1.7, d: 1.7, h: 1.5 },
    { x: 6.5, z: 5.0, w: 1.7, d: 1.7, h: 1.5 },
    { x: -5.0, z: 6.5, w: 1.7, d: 1.7, h: 1.5 },
    { x: 5.0, z: -6.5, w: 1.7, d: 1.7, h: 1.5 }
  ];

  const SPAWNS = [
    { x: -18, z: -18 }, { x: 18, z: -18 }, { x: -18, z: 18 }, { x: 18, z: 18 },
    { x: -19, z: 0 }, { x: 19, z: 0 }, { x: 0, z: -19 }, { x: 0, z: 19 }
  ];

  const POWER_SPOTS = [
    { x: -12, z: 0 }, { x: 12, z: 0 }, { x: 0, z: -12 }, { x: 0, z: 12 }
  ];

  const POWER_TYPES = ['health', 'shield', 'damage', 'speed'];

  const DIFFICULTY = {
    easy:   { aimError: 0.20, reaction: 0.55, speed: 0.82, dodge: 0.15, range: 20, turn: 3.0 },
    normal: { aimError: 0.09, reaction: 0.28, speed: 0.96, dodge: 0.4,  range: 26, turn: 4.5 },
    hard:   { aimError: 0.035, reaction: 0.13, speed: 1.06, dodge: 0.7, range: 32, turn: 6.5 }
  };

  const clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  const rnd = function (a, b) { return a + Math.random() * (b - a); };

  /* ------------------------------------------------------- collision */
  function resolve(p) {
    const lim = CFG.half - CFG.pR - 0.15;
    p.x = clamp(p.x, -lim, lim);
    p.z = clamp(p.z, -lim, lim);
    for (let i = 0; i < COVER.length; i++) {
      const b = COVER[i];
      const hw = b.w / 2 + CFG.pR, hd = b.d / 2 + CFG.pR;
      const dx = p.x - b.x, dz = p.z - b.z;
      if (Math.abs(dx) < hw && Math.abs(dz) < hd) {
        const ox = hw - Math.abs(dx), oz = hd - Math.abs(dz);
        if (ox < oz) p.x = b.x + (dx >= 0 ? 1 : -1) * hw;
        else p.z = b.z + (dz >= 0 ? 1 : -1) * hd;
      }
    }
  }

  function blocked(x, z) {
    const lim = CFG.half - CFG.pR - 0.15;
    if (Math.abs(x) > lim || Math.abs(z) > lim) return true;
    for (let i = 0; i < COVER.length; i++) {
      const b = COVER[i];
      if (Math.abs(x - b.x) < b.w / 2 + CFG.pR && Math.abs(z - b.z) < b.d / 2 + CFG.pR) return true;
    }
    return false;
  }

  function lineOfSight(x1, z1, x2, z2) {
    const steps = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 0.6);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t;
      for (let j = 0; j < COVER.length; j++) {
        const b = COVER[j];
        if (b.h > 1.3 && Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2) return false;
      }
    }
    return true;
  }

  /* ------------------------------------------------------- players */
  function makePlayer(idx, opts) {
    const sp = SPAWNS[idx % SPAWNS.length];
    return {
      idx: idx,
      name: opts.name || ('P' + idx),
      color: opts.color,
      bot: !!opts.bot,
      difficulty: opts.difficulty || 'normal',
      x: sp.x, z: sp.z, vx: 0, vz: 0,
      yaw: 0, pitch: 0,
      hp: CFG.maxHp, en: CFG.maxEn,
      kills: 0, deaths: 0,
      alive: true, respawnT: 0,
      shield: 0, dmgT: 0, spdT: 0,
      fireCd: 0, dashT: 0, dashCd: 0, dashDirX: 0, dashDirZ: 0,
      muzzle: 0, hurt: 0,
      lastHitBy: -1,
      inp: { mx: 0, mz: 0, yaw: 0, pitch: 0, fire: false, dash: false },
      botState: { target: -1, think: 0, strafe: 1, strafeT: 0, aimYaw: 0, wanderX: 0, wanderZ: 0, reactT: 0, wantPower: -1 }
    };
  }

  function spawnPointFor(state, p) {
    let best = null, bestScore = -1;
    for (let i = 0; i < SPAWNS.length; i++) {
      const s = SPAWNS[i];
      let minDist = 999;
      for (const k in state.players) {
        const o = state.players[k];
        if (o === p || !o.alive) continue;
        minDist = Math.min(minDist, Math.hypot(o.x - s.x, o.z - s.z));
      }
      const score = minDist + Math.random() * 6;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    return best || SPAWNS[0];
  }

  function respawn(state, p) {
    const s = spawnPointFor(state, p);
    p.x = s.x; p.z = s.z; p.vx = 0; p.vz = 0;
    p.hp = CFG.maxHp; p.en = CFG.maxEn;
    p.alive = true; p.shield = 0; p.dmgT = 0; p.spdT = 0;
    p.fireCd = 0; p.dashCd = 0; p.dashT = 0; p.respawnT = 0;
    state.events.push({ t: 'spawn', p: p.idx, x: s.x, z: s.z });
  }

  /* ------------------------------------------------------- movement */
  function stepMove(p, inp, dt) {
    p.dashCd = Math.max(0, p.dashCd - dt);

    if (inp.dash && p.dashCd <= 0 && p.dashT <= 0) {
      let dx = inp.mx, dz = inp.mz;
      const len = Math.hypot(dx, dz);
      if (len < 0.15) { dx = -Math.sin(inp.yaw); dz = -Math.cos(inp.yaw); }
      else { dx /= len; dz /= len; }
      p.dashDirX = dx; p.dashDirZ = dz;
      p.dashT = CFG.dashTime;
      p.dashCd = CFG.dashCd;
    }

    if (p.dashT > 0) {
      p.dashT -= dt;
      p.vx = p.dashDirX * CFG.dashSpeed;
      p.vz = p.dashDirZ * CFG.dashSpeed;
      if (p.dashT <= 0) { p.vx *= 0.45; p.vz *= 0.45; }
    } else {
      const spd = CFG.speed * (p.spdT > 0 ? 1.35 : 1) * (p.bot ? DIFFICULTY[p.difficulty].speed : 1);
      let mx = inp.mx, mz = inp.mz;
      const len = Math.hypot(mx, mz);
      if (len > 1) { mx /= len; mz /= len; }
      const k = Math.min(1, dt * 15);
      p.vx += (mx * spd - p.vx) * k;
      p.vz += (mz * spd - p.vz) * k;
    }

    p.x += p.vx * dt;
    p.z += p.vz * dt;
    resolve(p);
    p.yaw = inp.yaw;
    p.pitch = inp.pitch;
  }

  /* ------------------------------------------------------- combat */
  function fire(state, p) {
    p.fireCd = CFG.shotCd;
    p.en -= CFG.shotCost;
    p.muzzle = 0.09;
    const cp = Math.cos(p.pitch);
    const dirX = -Math.sin(p.yaw) * cp;
    const dirY = -Math.sin(p.pitch);
    const dirZ = -Math.cos(p.yaw) * cp;
    state.projectiles.push({
      id: state.nextProjId++,
      x: p.x + dirX * 0.8,
      y: 1.3 + dirY * 0.6,
      z: p.z + dirZ * 0.8,
      vx: dirX * CFG.shotSpeed,
      vy: dirY * CFG.shotSpeed,
      vz: dirZ * CFG.shotSpeed,
      owner: p.idx,
      life: CFG.shotLife,
      dmg: CFG.shotDmg * (p.dmgT > 0 ? 1.6 : 1)
    });
    state.events.push({ t: 'shot', p: p.idx });
  }

  function damage(state, victim, amount, byIdx) {
    if (!victim.alive) return;
    if (victim.shield > 0) {
      const absorbed = Math.min(victim.shield, amount);
      victim.shield -= absorbed;
      amount -= absorbed;
    }
    victim.hp -= amount;
    victim.hurt = 0.35;
    victim.lastHitBy = byIdx;
    state.events.push({ t: 'hit', p: victim.idx, by: byIdx, d: Math.round(amount) });
    if (victim.hp <= 0) {
      victim.hp = 0;
      victim.alive = false;
      victim.respawnT = CFG.respawn;
      victim.deaths++;
      victim.dashT = 0;
      const killer = state.players[byIdx];
      if (killer && killer !== victim) killer.kills++;
      state.events.push({ t: 'kill', k: byIdx, v: victim.idx });
      state.shock.push({ x: victim.x, z: victim.z, color: victim.color });
      checkRoundEnd(state);
    }
  }

  function checkRoundEnd(state) {
    if (state.round.state !== 'live') return;
    let leader = null;
    for (const k in state.players) {
      const p = state.players[k];
      if (!leader || p.kills > leader.kills) leader = p;
    }
    if (leader && leader.kills >= state.round.target) {
      state.round.state = 'over';
      state.round.winner = leader.idx;
      state.events.push({ t: 'over', winner: leader.idx });
    }
  }

  function pointSegDist(px, pz, x1, z1, x2, z2) {
    const dx = x2 - x1, dz = z2 - z1;
    const l2 = dx * dx + dz * dz;
    let t = l2 > 0 ? ((px - x1) * dx + (pz - z1) * dz) / l2 : 0;
    t = clamp(t, 0, 1);
    const cx = x1 + dx * t, cz = z1 + dz * t;
    return Math.hypot(px - cx, pz - cz);
  }

  function stepProjectiles(state, dt) {
    const keep = [];
    for (let i = 0; i < state.projectiles.length; i++) {
      const pr = state.projectiles[i];
      pr.life -= dt;
      if (pr.life <= 0) { state.events.push({ t: 'impact', x: pr.x, y: pr.y, z: pr.z }); continue; }

      const steps = 2;
      let dead = false;
      for (let s = 0; s < steps && !dead; s++) {
        const px = pr.x, pz = pr.z;
        pr.x += pr.vx * dt / steps;
        pr.y += pr.vy * dt / steps;
        pr.z += pr.vz * dt / steps;

        if (pr.y < 0.06 || pr.y > 4.4 || Math.abs(pr.x) > CFG.half - 0.25 || Math.abs(pr.z) > CFG.half - 0.25) {
          state.events.push({ t: 'impact', x: pr.x, y: Math.max(0.1, pr.y), z: pr.z });
          dead = true; break;
        }
        for (let j = 0; j < COVER.length; j++) {
          const b = COVER[j];
          if (Math.abs(pr.x - b.x) < b.w / 2 && Math.abs(pr.z - b.z) < b.d / 2 && pr.y < b.h) {
            state.events.push({ t: 'impact', x: pr.x, y: pr.y, z: pr.z });
            dead = true; break;
          }
        }
        if (dead) break;

        for (const k in state.players) {
          const pl = state.players[k];
          if (!pl.alive || pl.idx === pr.owner) continue;
          if (pr.y < 0.15 || pr.y > 1.95) continue;
          if (pointSegDist(pl.x, pl.z, px, pz, pr.x, pr.z) < 0.55) {
            damage(state, pl, pr.dmg, pr.owner);
            state.events.push({ t: 'impact', x: pr.x, y: pr.y, z: pr.z });
            dead = true;
            break;
          }
        }
      }
      if (!dead) keep.push(pr);
    }
    state.projectiles = keep;
  }

  /* ------------------------------------------------------- power-ups */
  function stepPowerups(state, dt) {
    for (let i = 0; i < state.powerups.length; i++) {
      const pu = state.powerups[i];
      if (!pu.active) {
        pu.timer -= dt;
        if (pu.timer <= 0) {
          pu.active = true;
          pu.type = POWER_TYPES[Math.floor(Math.random() * POWER_TYPES.length)];
        }
        continue;
      }
      for (const k in state.players) {
        const p = state.players[k];
        if (!p.alive) continue;
        if (Math.hypot(p.x - pu.x, p.z - pu.z) < 1.05) {
          applyPower(p, pu.type);
          pu.active = false;
          pu.timer = CFG.powerRespawn;
          state.events.push({ t: 'pickup', p: p.idx, type: pu.type, x: pu.x, z: pu.z });
          break;
        }
      }
    }
  }

  function applyPower(p, type) {
    if (type === 'health') p.hp = Math.min(CFG.maxHp, p.hp + 45);
    else if (type === 'shield') p.shield = Math.min(100, p.shield + 60);
    else if (type === 'damage') p.dmgT = 9;
    else if (type === 'speed') p.spdT = 9;
  }

  /* ------------------------------------------------------- bots */
  function botThink(state, p, dt) {
    const bs = p.botState;
    const D = DIFFICULTY[p.difficulty];
    bs.think -= dt;
    bs.strafeT -= dt;
    bs.reactT -= dt;

    // choose target: nearest visible, else nearest
    if (bs.think <= 0) {
      bs.think = 0.35;
      let best = null, bestD = 1e9, bestVisible = null, bestVD = 1e9;
      for (const k in state.players) {
        const o = state.players[k];
        if (o === p || !o.alive) continue;
        const d = Math.hypot(o.x - p.x, o.z - p.z);
        if (d < bestD) { bestD = d; best = o; }
        if (d < D.range && lineOfSight(p.x, p.z, o.x, o.z) && d < bestVD) { bestVD = d; bestVisible = o; }
      }
      bs.target = bestVisible ? bestVisible.idx : (best ? best.idx : -1);

      // look for a useful power-up
      bs.wantPower = -1;
      let puD = 16;
      for (let i = 0; i < state.powerups.length; i++) {
        const pu = state.powerups[i];
        if (!pu.active) continue;
        const useful = (pu.type === 'health' && p.hp < 75) || pu.type !== 'health';
        if (!useful) continue;
        const d = Math.hypot(pu.x - p.x, pu.z - p.z);
        if (d < puD) { puD = d; bs.wantPower = i; }
      }

      if (bs.target < 0 || bestD > 26) {
        if (Math.hypot(bs.wanderX - p.x, bs.wanderZ - p.z) < 3) {
          bs.wanderX = rnd(-16, 16); bs.wanderZ = rnd(-16, 16);
        }
      }
    }

    let moveX = 0, moveZ = 0;
    let aimX = p.x - Math.sin(p.yaw), aimZ = p.z - Math.cos(p.yaw);
    let wantFire = false;
    const target = state.players[bs.target];

    if (target && target.alive) {
      const dx = target.x - p.x, dz = target.z - p.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const nx = dx / dist, nz = dz / dist;
      const visible = lineOfSight(p.x, p.z, target.x, target.z);

      if (visible && dist < D.range) {
        // hold a mid distance and strafe
        if (dist > 13) { moveX += nx * 0.9; moveZ += nz * 0.9; }
        else if (dist < 6.5) { moveX -= nx * 0.9; moveZ -= nz * 0.9; }
        if (bs.strafeT <= 0) { bs.strafe = Math.random() < 0.5 ? -1 : 1; bs.strafeT = rnd(0.7, 1.9); }
        moveX += -nz * bs.strafe * 0.75;
        moveZ += nx * bs.strafe * 0.75;

        if (bs.reactT <= 0) {
          wantFire = true;
          bs.reactT = D.reaction * rnd(0.7, 1.3);
        }
        // aim with error, converging as it keeps the target
        const err = D.aimError * (1 + dist / 40);
        const wantYaw = Math.atan2(-dx, -dz) + rnd(-err, err);
        const wantPitch = -Math.atan2(1.15 - 1.3, dist) + rnd(-err * 0.5, err * 0.5);
        let dy = wantYaw - p.yaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        p.inp.yaw = p.yaw + clamp(dy, -D.turn * dt, D.turn * dt);
        p.inp.pitch = p.pitch + (wantPitch - p.pitch) * Math.min(1, dt * 6);
        aimX = target.x; aimZ = target.z;
      } else {
        // move toward the target to regain sight, using the open side
        moveX += nx; moveZ += nz;
        const wantYaw = Math.atan2(-dx, -dz);
        let dy = wantYaw - p.yaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        p.inp.yaw = p.yaw + clamp(dy, -D.turn * dt, D.turn * dt);
      }

      // dodge incoming fire
      for (let i = 0; i < state.projectiles.length; i++) {
        const pr = state.projectiles[i];
        if (pr.owner === p.idx) continue;
        const d = Math.hypot(pr.x - p.x, pr.z - p.z);
        if (d < 7 && Math.random() < D.dodge * dt * 6) {
          p.inp.dash = true;
          const side = Math.random() < 0.5 ? -1 : 1;
          moveX = -nz * side * 1.2;
          moveZ = nx * side * 1.2;
        }
      }
    } else {
      // no target: go for a power-up or wander
      if (bs.wantPower >= 0 && state.powerups[bs.wantPower] && state.powerups[bs.wantPower].active) {
        const pu = state.powerups[bs.wantPower];
        moveX = pu.x - p.x; moveZ = pu.z - p.z;
      } else {
        moveX = bs.wanderX - p.x; moveZ = bs.wanderZ - p.z;
      }
      const len = Math.hypot(moveX, moveZ) || 1;
      const wantYaw = Math.atan2(-moveX / len, -moveZ / len);
      let dy = wantYaw - p.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      p.inp.yaw = p.yaw + clamp(dy, -D.turn * dt, D.turn * dt);
      p.inp.pitch = p.pitch * (1 - Math.min(1, dt * 4));
    }

    // avoid walking into cover: try a rotated direction
    const len = Math.hypot(moveX, moveZ);
    if (len > 0.001) {
      moveX /= len; moveZ /= len;
      if (blocked(p.x + moveX * 1.2, p.z + moveZ * 1.2)) {
        const angles = [0.7, -0.7, 1.4, -1.4, 2.2, -2.2];
        let found = false;
        for (let i = 0; i < angles.length; i++) {
          const c = Math.cos(angles[i]), s = Math.sin(angles[i]);
          const rx = moveX * c - moveZ * s, rz = moveX * s + moveZ * c;
          if (!blocked(p.x + rx * 1.2, p.z + rz * 1.2)) { moveX = rx; moveZ = rz; found = true; break; }
        }
        if (!found) { moveX = 0; moveZ = 0; }
      }
    }

    p.inp.mx = moveX;
    p.inp.mz = moveZ;
    p.inp.fire = wantFire;
    if (!p.inp.dash) p.inp.dash = false;
  }

  /* ------------------------------------------------------- public */
  const Sim = {
    CFG: CFG,
    COVER: COVER,
    SPAWNS: SPAWNS,
    POWER_SPOTS: POWER_SPOTS,
    DIFFICULTY: DIFFICULTY,

    create: function (opts) {
      const state = {
        players: {},
        projectiles: [],
        powerups: [],
        events: [],
        shock: [],
        nextProjId: 1,
        time: 0,
        round: { state: 'lobby', left: CFG.roundTime, target: (opts && opts.target) || 10, winner: -1 }
      };
      for (let i = 0; i < POWER_SPOTS.length; i++) {
        state.powerups.push({
          slot: i, x: POWER_SPOTS[i].x, z: POWER_SPOTS[i].z,
          type: POWER_TYPES[i % POWER_TYPES.length], active: true, timer: 0
        });
      }
      return state;
    },

    addPlayer: function (state, opts) {
      const idx = opts.idx;
      state.players[idx] = makePlayer(idx, opts);
      return state.players[idx];
    },

    removePlayer: function (state, idx) { delete state.players[idx]; },

    setInput: function (state, idx, inp) {
      const p = state.players[idx];
      if (!p) return;
      p.inp.mx = inp.mx || 0;
      p.inp.mz = inp.mz || 0;
      p.inp.yaw = inp.yaw || 0;
      p.inp.pitch = inp.pitch || 0;
      p.inp.fire = !!inp.fire;
      p.inp.dash = !!inp.dash;
    },

    start: function (state) {
      state.round.state = 'live';
      state.round.left = CFG.roundTime;
      for (const k in state.players) {
        const p = state.players[k];
        p.kills = 0; p.deaths = 0; p.alive = true; p.hp = CFG.maxHp; p.en = CFG.maxEn;
        p.shield = 0; p.dmgT = 0; p.spdT = 0;
        const s = SPAWNS[p.idx % SPAWNS.length];
        p.x = s.x; p.z = s.z; p.vx = 0; p.vz = 0;
      }
      state.projectiles = [];
      state.events.push({ t: 'start' });
    },

    stepMove: stepMove,

    step: function (state, dt) {
      state.time += dt;
      if (state.round.state === 'live') {
        state.round.left -= dt;
        if (state.round.left <= 0) {
          state.round.left = 0;
          let leader = null;
          for (const k in state.players) {
            const p = state.players[k];
            if (!leader || p.kills > leader.kills) leader = p;
          }
          state.round.state = 'over';
          state.round.winner = leader ? leader.idx : -1;
          state.events.push({ t: 'over', winner: state.round.winner });
        }
      }

      for (const k in state.players) {
        const p = state.players[k];
        if (!p.alive) {
          p.respawnT -= dt;
          if (p.respawnT <= 0 && state.round.state === 'live') respawn(state, p);
          continue;
        }
        if (p.bot && state.round.state === 'live') botThink(state, p, dt);
        else if (p.bot) { p.inp.mx = 0; p.inp.mz = 0; p.inp.fire = false; }

        stepMove(p, p.inp, dt);

        p.fireCd -= dt;
        p.en = Math.min(CFG.maxEn, p.en + CFG.enRegen * dt);
        p.dmgT = Math.max(0, p.dmgT - dt);
        p.spdT = Math.max(0, p.spdT - dt);
        p.muzzle = Math.max(0, p.muzzle - dt);
        p.hurt = Math.max(0, p.hurt - dt);

        if (state.round.state === 'live' && p.inp.fire && p.fireCd <= 0 && p.en >= CFG.shotCost) fire(state, p);
      }

      stepProjectiles(state, dt);
      stepPowerups(state, dt);
    },

    snapshot: function (state) {
      const pl = [];
      for (const k in state.players) {
        const p = state.players[k];
        pl.push([
          p.idx,
          +p.x.toFixed(2), +p.z.toFixed(2), +p.yaw.toFixed(2), +p.pitch.toFixed(2),
          Math.round(p.hp), Math.round(p.en),
          p.kills, p.deaths, p.alive ? 1 : 0,
          Math.round(p.shield), p.dmgT > 0 ? 1 : 0, p.spdT > 0 ? 1 : 0,
          +p.vx.toFixed(1), +p.vz.toFixed(1), p.muzzle > 0 ? 1 : 0
        ]);
      }
      const pr = state.projectiles.map(function (x) {
        return [x.id, +x.x.toFixed(2), +x.y.toFixed(2), +x.z.toFixed(2), +x.vx.toFixed(1), +x.vy.toFixed(1), +x.vz.toFixed(1)];
      });
      const pu = state.powerups.map(function (x) {
        return [x.slot, x.type, x.active ? 1 : 0, x.x, x.z];
      });
      return {
        pl: pl, pr: pr, pu: pu,
        rt: +state.round.left.toFixed(1),
        rs: state.round.state,
        kt: state.round.target,
        wn: state.round.winner
      };
    }
  };

  window.Sim = Sim;
})();
