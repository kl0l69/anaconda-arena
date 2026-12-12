/* ==========================================================
   Anaconda Arena — arena.js
   Rendering layer: scene, arena geometry, characters,
   effects, camera. No game rules live here.
   ========================================================== */
(function () {
  'use strict';
  const T = THREE;

  const HALF = 22;           // arena half extent (playable square is 44 x 44)
  const WALL_H = 3.6;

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

  const PALETTE = [0x2fe08a, 0x45d6ff, 0xffce5c, 0xff6bd6, 0xff8a4c, 0x9d7bff, 0x7ef0c4, 0xff5470];

  const QUALITY = {
    high:   { dpr: 1.8, shadow: 2048, particles: 900, shadows: true,  stars: 600 },
    medium: { dpr: 1.4, shadow: 1024, particles: 500, shadows: true,  stars: 320 },
    low:    { dpr: 1.0, shadow: 512,  particles: 260, shadows: false, stars: 140 }
  };

  let renderer, scene, camera, clock;
  let sunLight, hemi, localLight;
  let particles, shockwaves = [], projMeshes = new Map(), powerMeshes = new Map();
  let playerVisuals = new Map();
  let fenceMat, floorTex, centerRing;
  let qualityName = 'high';
  let shake = 0;
  let camPos = new T.Vector3(0, 8, 26);
  let camLook = new T.Vector3(0, 1.2, 0);
  let attractAngle = 0;
  let attractMode = true;
  let glowTex;

  /* ---------------------------------------------------------- textures */
  function canvasTex(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const tex = new T.CanvasTexture(c);
    tex.encoding = T.sRGBEncoding;
    tex.anisotropy = 4;
    return tex;
  }

  function makeGlowTexture() {
    return canvasTex(128, 128, function (x, s) {
      const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(0, 0, s, s);
    });
  }

  function makeFloorTexture() {
    const tex = canvasTex(1024, 1024, function (x, s) {
      const g = x.createLinearGradient(0, 0, s, s);
      g.addColorStop(0, '#0b1420'); g.addColorStop(0.5, '#080f18'); g.addColorStop(1, '#0a1119');
      x.fillStyle = g; x.fillRect(0, 0, s, s);

      for (let i = 0; i < 12000; i++) {
        const a = Math.random() * 0.28;
        x.fillStyle = 'rgba(' + (30 + Math.random() * 40 | 0) + ',' + (55 + Math.random() * 60 | 0) + ',' + (70 + Math.random() * 70 | 0) + ',' + a + ')';
        const r = Math.random() * 2.4;
        x.fillRect(Math.random() * s, Math.random() * s, r, r);
      }

      x.strokeStyle = 'rgba(69,214,255,0.16)'; x.lineWidth = 2;
      for (let i = 0; i <= 32; i++) {
        const p = i * s / 32;
        x.beginPath(); x.moveTo(p, 0); x.lineTo(p, s); x.stroke();
        x.beginPath(); x.moveTo(0, p); x.lineTo(s, p); x.stroke();
      }
      x.strokeStyle = 'rgba(47,224,138,0.30)'; x.lineWidth = 4;
      for (let i = 0; i <= 8; i++) {
        const p = i * s / 8;
        x.beginPath(); x.moveTo(p, 0); x.lineTo(p, s); x.stroke();
        x.beginPath(); x.moveTo(0, p); x.lineTo(s, p); x.stroke();
      }
      // worn patches
      for (let i = 0; i < 26; i++) {
        const r = 40 + Math.random() * 120;
        const rg = x.createRadialGradient(Math.random() * s, Math.random() * s, 0, 0, 0, r);
        x.globalAlpha = 0.12;
        x.fillStyle = '#1b3a4a';
        x.beginPath(); x.arc(Math.random() * s, Math.random() * s, r, 0, 6.3); x.fill();
        x.globalAlpha = 1;
      }
    });
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.repeat.set(3, 3);
    return tex;
  }

  function makeWallTexture() {
    const tex = canvasTex(512, 512, function (x, s) {
      x.fillStyle = '#0c1520'; x.fillRect(0, 0, s, s);
      for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 4; col++) {
          const w = s / 4, h = s / 8;
          const px = col * w, py = row * h;
          x.fillStyle = (row + col) % 2 ? '#101c29' : '#0d1824';
          x.fillRect(px + 2, py + 2, w - 4, h - 4);
          x.strokeStyle = 'rgba(120,180,220,0.07)'; x.lineWidth = 1;
          x.strokeRect(px + 2.5, py + 2.5, w - 5, h - 5);
        }
      }
      x.fillStyle = 'rgba(47,224,138,0.5)';
      x.fillRect(0, s * 0.46, s, 3);
    });
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    tex.repeat.set(6, 1);
    return tex;
  }

  function makeFenceTexture() {
    const tex = canvasTex(256, 256, function (x, s) {
      x.clearRect(0, 0, s, s);
      const g = x.createLinearGradient(0, 0, 0, s);
      g.addColorStop(0, 'rgba(69,214,255,0.0)');
      g.addColorStop(0.5, 'rgba(69,214,255,0.55)');
      g.addColorStop(1, 'rgba(47,224,138,0.0)');
      x.fillStyle = g;
      for (let i = 0; i < s; i += 16) x.fillRect(i, 0, 2, s);
      x.fillStyle = 'rgba(47,224,138,0.35)';
      x.fillRect(0, s * 0.5 - 1, s, 2);
    });
    tex.wrapS = tex.wrapT = T.RepeatWrapping;
    return tex;
  }

  function makeNameTexture(name) {
    return canvasTex(256, 64, function (x, w, h) {
      x.clearRect(0, 0, w, h);
      x.font = 'bold 30px "Segoe UI", Tahoma, sans-serif';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillStyle = 'rgba(4,9,15,0.55)';
      const tw = Math.min(w - 8, x.measureText(name).width + 26);
      x.beginPath();
      if (x.roundRect) x.roundRect((w - tw) / 2, 10, tw, 44, 12);
      else x.rect((w - tw) / 2, 10, tw, 44);
      x.fill();
      x.fillStyle = '#dff6ff';
      x.fillText(name, w / 2, h / 2 + 1);
    });
  }

  /* ---------------------------------------------------------- world */
  function buildLights() {
    hemi = new T.HemisphereLight(0x9fc4ff, 0x0a1018, 0.9);
    scene.add(hemi);
    const fill = new T.DirectionalLight(0x86b6ff, 0.85);
    fill.position.set(-18, 14, -22);
    scene.add(fill);

    sunLight = new T.DirectionalLight(0xfff0d8, 1.65);
    sunLight.position.set(15, 38, 11);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = QUALITY[qualityName].shadow;
    sunLight.shadow.mapSize.height = QUALITY[qualityName].shadow;
    const sc = sunLight.shadow.camera;
    sc.left = -30; sc.right = 30; sc.top = 30; sc.bottom = -30; sc.near = 1; sc.far = 90;
    sunLight.shadow.bias = -0.0007;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const rim = new T.PointLight(0x2fe08a, 1.6, 46, 2);
    rim.position.set(-16, 7, -14);
    scene.add(rim);
    const rim2 = new T.PointLight(0x45d6ff, 1.4, 46, 2);
    rim2.position.set(16, 7, 14);
    scene.add(rim2);

    localLight = new T.PointLight(0x2fe08a, 0, 8, 2);
    localLight.position.set(0, 2, 0);
    scene.add(localLight);
  }

  function buildSky() {
    const tex = canvasTex(64, 256, function (x, w, h) {
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#060a12');
      g.addColorStop(0.45, '#0a1626');
      g.addColorStop(0.72, '#102437');
      g.addColorStop(1, '#06101a');
      x.fillStyle = g; x.fillRect(0, 0, w, h);
    });
    const sky = new T.Mesh(
      new T.SphereGeometry(150, 32, 20),
      new T.MeshBasicMaterial({ map: tex, side: T.BackSide, depthWrite: false, fog: false })
    );
    scene.add(sky);

    const starCount = QUALITY[qualityName].stars;
    const pos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 110 + Math.random() * 25;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.random() * Math.PI * 0.42 + 0.06;
      pos[i * 3] = Math.cos(th) * Math.cos(ph) * r;
      pos[i * 3 + 1] = Math.sin(ph) * r;
      pos[i * 3 + 2] = Math.sin(th) * Math.cos(ph) * r;
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    const stars = new T.Points(g, new T.PointsMaterial({
      color: 0x9fd8ff, size: 0.9, sizeAttenuation: true, transparent: true, opacity: 0.75, fog: false, depthWrite: false
    }));
    scene.add(stars);
  }

  function buildFloor() {
    floorTex = makeFloorTexture();
    const floor = new T.Mesh(
      new T.PlaneGeometry(HALF * 2, HALF * 2),
      new T.MeshStandardMaterial({
        map: floorTex, roughness: 0.78, metalness: 0.22,
        emissive: 0x0a2230, emissiveIntensity: 0.35,
        emissiveMap: floorTex
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // glowing arena border line
    const border = new T.Mesh(
      new T.RingGeometry(HALF - 0.55, HALF - 0.2, 4, 1),
      new T.MeshBasicMaterial({ color: 0x2fe08a, transparent: true, opacity: 0.55, side: T.DoubleSide })
    );
    border.rotation.x = -Math.PI / 2;
    border.rotation.z = Math.PI / 4;
    border.position.y = 0.02;
    scene.add(border);

    // centre emblem ring on the floor
    centerRing = new T.Mesh(
      new T.RingGeometry(4.2, 4.6, 64),
      new T.MeshBasicMaterial({ color: 0x45d6ff, transparent: true, opacity: 0.35, side: T.DoubleSide })
    );
    centerRing.rotation.x = -Math.PI / 2;
    centerRing.position.y = 0.015;
    scene.add(centerRing);

    const innerRing = new T.Mesh(
      new T.RingGeometry(2.4, 2.55, 48),
      new T.MeshBasicMaterial({ color: 0x2fe08a, transparent: true, opacity: 0.28, side: T.DoubleSide })
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.015;
    scene.add(innerRing);
  }

  function buildWalls() {
    const wallTex = makeWallTexture();
    const wallMat = new T.MeshStandardMaterial({ map: wallTex, roughness: 0.62, metalness: 0.45, color: 0x9fb4c8 });
    const trimMat = new T.MeshStandardMaterial({ color: 0x0d1a24, emissive: 0x1fbf78, emissiveIntensity: 0.55, roughness: 0.4 });

    const sides = [
      { x: 0, z: -HALF - 0.5, w: HALF * 2 + 2, d: 1 },
      { x: 0, z: HALF + 0.5, w: HALF * 2 + 2, d: 1 },
      { x: -HALF - 0.5, z: 0, w: 1, d: HALF * 2 + 2 },
      { x: HALF + 0.5, z: 0, w: 1, d: HALF * 2 + 2 }
    ];
    sides.forEach(function (s) {
      const wall = new T.Mesh(new T.BoxGeometry(s.w, WALL_H, s.d), wallMat);
      wall.position.set(s.x, WALL_H / 2, s.z);
      wall.castShadow = false; wall.receiveShadow = true;
      scene.add(wall);

      const trim = new T.Mesh(new T.BoxGeometry(s.w + 0.04, 0.055, s.d + 0.04), trimMat);
      trim.position.set(s.x, WALL_H - 0.22, s.z);
      scene.add(trim);
    });

    // energy fence just inside the walls
    fenceMat = new T.MeshBasicMaterial({
      map: makeFenceTexture(), transparent: true, opacity: 0.35,
      blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide
    });
    fenceMat.map.repeat.set(10, 1);
    const fences = [
      { x: 0, z: -HALF + 0.02, w: HALF * 2, rotY: 0 },
      { x: 0, z: HALF - 0.02, w: HALF * 2, rotY: 0 },
      { x: -HALF + 0.02, z: 0, w: HALF * 2, rotY: Math.PI / 2 },
      { x: HALF - 0.02, z: 0, w: HALF * 2, rotY: Math.PI / 2 }
    ];
    fences.forEach(function (f) {
      const m = new T.Mesh(new T.PlaneGeometry(f.w, 1.5), fenceMat);
      m.position.set(f.x, 0.85, f.z);
      m.rotation.y = f.rotY;
      scene.add(m);
    });
  }

  function buildCover() {
    const mat = new T.MeshStandardMaterial({ color: 0x1a2734, roughness: 0.5, metalness: 0.7 });
    const edgeMat = new T.LineBasicMaterial({ color: 0x45d6ff, transparent: true, opacity: 0.32 });
    const accentMat = new T.MeshStandardMaterial({ color: 0x0a1a1a, emissive: 0x2fe08a, emissiveIntensity: 0.9, roughness: 0.5 });

    COVER.forEach(function (b) {
      const geo = new T.BoxGeometry(b.w, b.h, b.d);
      const m = new T.Mesh(geo, mat);
      m.position.set(b.x, b.h / 2, b.z);
      m.castShadow = true; m.receiveShadow = true;
      scene.add(m);

      const edges = new T.LineSegments(new T.EdgesGeometry(geo), edgeMat);
      edges.position.copy(m.position);
      scene.add(edges);

      const strip = new T.Mesh(new T.BoxGeometry(b.w * 0.92, 0.05, b.d * 0.92), accentMat);
      strip.position.set(b.x, b.h + 0.02, b.z);
      scene.add(strip);
    });
  }

  function buildParticles() {
    const max = QUALITY[qualityName].particles;
    const geo = new T.BufferGeometry();
    const pos = new Float32Array(max * 3);
    const col = new Float32Array(max * 3);
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('color', new T.BufferAttribute(col, 3));
    const mat = new T.PointsMaterial({
      size: 0.17, vertexColors: true, transparent: true, opacity: 0.95,
      blending: T.AdditiveBlending, depthWrite: false, sizeAttenuation: true
    });
    particles = new T.Points(geo, mat);
    particles.frustumCulled = false;
    scene.add(particles);
    particles.userData = {
      max: max, head: 0,
      life: new Float32Array(max),
      vel: new Float32Array(max * 3),
      base: new Float32Array(max * 3)
    };
  }

  function burst(x, y, z, color, count, speed, spread) {
    const d = particles.userData;
    const c = new T.Color(color);
    const posAttr = particles.geometry.attributes.position;
    const colAttr = particles.geometry.attributes.color;
    for (let i = 0; i < count; i++) {
      const idx = d.head;
      d.head = (d.head + 1) % d.max;
      posAttr.array[idx * 3] = x;
      posAttr.array[idx * 3 + 1] = y;
      posAttr.array[idx * 3 + 2] = z;
      const dirX = (Math.random() - 0.5) * 2, dirY = Math.random(), dirZ = (Math.random() - 0.5) * 2;
      const len = Math.hypot(dirX, dirY, dirZ) || 1;
      const sp = speed * (0.4 + Math.random() * 0.8);
      d.vel[idx * 3] = (dirX / len) * sp;
      d.vel[idx * 3 + 1] = (dirY / len) * sp + 1.2;
      d.vel[idx * 3 + 2] = (dirZ / len) * sp;
      d.life[idx] = 0.45 + Math.random() * 0.5;
      d.base[idx * 3] = c.r; d.base[idx * 3 + 1] = c.g; d.base[idx * 3 + 2] = c.b;
      colAttr.array[idx * 3] = c.r;
      colAttr.array[idx * 3 + 1] = c.g;
      colAttr.array[idx * 3 + 2] = c.b;
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  function updateParticles(dt) {
    const d = particles.userData;
    const pos = particles.geometry.attributes.position.array;
    const col = particles.geometry.attributes.color.array;
    let dirty = false;
    for (let i = 0; i < d.max; i++) {
      if (d.life[i] <= 0) continue;
      d.life[i] -= dt;
      const k = Math.max(0, d.life[i]);
      pos[i * 3] += d.vel[i * 3] * dt;
      pos[i * 3 + 1] += d.vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += d.vel[i * 3 + 2] * dt;
      d.vel[i * 3 + 1] -= 9 * dt;
      d.vel[i * 3] *= (1 - 1.6 * dt);
      d.vel[i * 3 + 2] *= (1 - 1.6 * dt);
      const f = Math.min(1, k * 2);
      col[i * 3] = d.base[i * 3] * f;
      col[i * 3 + 1] = d.base[i * 3 + 1] * f;
      col[i * 3 + 2] = d.base[i * 3 + 2] * f;
      if (d.life[i] <= 0) { pos[i * 3 + 1] = -999; }
      dirty = true;
    }
    if (dirty) {
      particles.geometry.attributes.position.needsUpdate = true;
      particles.geometry.attributes.color.needsUpdate = true;
    }
  }

  function shockwave(x, z, color, size) {
    let slot = shockwaves.find(function (s) { return !s.userData.active; });
    if (!slot) {
      slot = new T.Mesh(
        new T.RingGeometry(0.55, 0.75, 40),
        new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false })
      );
      slot.rotation.x = -Math.PI / 2;
      slot.userData = { active: false, t: 0 };
      scene.add(slot);
      shockwaves.push(slot);
    }
    slot.position.set(x, 0.08, z);
    slot.material.color.setHex(color);
    slot.userData.active = true;
    slot.userData.t = 0;
    slot.userData.size = size || 3;
  }

  function updateShockwaves(dt) {
    shockwaves.forEach(function (s) {
      if (!s.userData.active) return;
      s.userData.t += dt;
      const p = s.userData.t / 0.55;
      if (p >= 1) { s.userData.active = false; s.visible = false; return; }
      s.visible = true;
      const sc = 0.6 + p * s.userData.size;
      s.scale.set(sc, sc, sc);
      s.material.opacity = (1 - p) * 0.85;
    });
  }

  /* ---------------------------------------------------------- players */
  function buildPlayerMesh(color) {
    const g = new T.Group();
    const metal = new T.MeshStandardMaterial({ color: 0x33475c, roughness: 0.36, metalness: 0.85 });
    const dark = new T.MeshStandardMaterial({ color: 0x0b1119, roughness: 0.62, metalness: 0.55 });
    const accent = new T.MeshStandardMaterial({ color: color, emissive: color, emissiveIntensity: 2.6, roughness: 0.32, metalness: 0.2 });

    const torso = new T.Mesh(new T.CapsuleGeometry(0.33, 0.5, 6, 14), metal);
    torso.position.y = 1.02; torso.castShadow = true; g.add(torso);

    const chest = new T.Mesh(new T.BoxGeometry(0.6, 0.36, 0.42), dark);
    chest.position.set(0, 1.24, 0); chest.castShadow = true; g.add(chest);

    const core = new T.Mesh(new T.SphereGeometry(0.085, 12, 10), accent);
    core.position.set(0, 1.24, -0.22); g.add(core);

    const head = new T.Mesh(new T.SphereGeometry(0.21, 16, 12), dark);
    head.position.y = 1.66; head.castShadow = true; g.add(head);

    const visor = new T.Mesh(new T.BoxGeometry(0.29, 0.075, 0.05), accent);
    visor.position.set(0, 1.68, -0.19); g.add(visor);

    const crest = new T.Mesh(new T.BoxGeometry(0.05, 0.16, 0.24), accent);
    crest.position.set(0, 1.83, 0.02); g.add(crest);

    // backpack with a lit spine strip, so the character reads from behind too
    const pack = new T.Mesh(new T.BoxGeometry(0.46, 0.5, 0.22), metal);
    pack.position.set(0, 1.22, 0.26); pack.castShadow = true; g.add(pack);
    const spine = new T.Mesh(new T.BoxGeometry(0.1, 0.44, 0.04), accent);
    spine.position.set(0, 1.22, 0.39); g.add(spine);
    const ventL = new T.Mesh(new T.BoxGeometry(0.12, 0.06, 0.05), accent);
    ventL.position.set(-0.16, 1.0, 0.36); g.add(ventL);
    const ventR = ventL.clone();
    ventR.position.x = 0.16; g.add(ventR);

    // shoulders
    [-1, 1].forEach(function (s) {
      const pad = new T.Mesh(new T.SphereGeometry(0.15, 12, 10), accent);
      pad.position.set(0.34 * s, 1.4, 0);
      pad.scale.set(1, 0.8, 1);
      pad.castShadow = true;
      g.add(pad);
    });

    // arms
    const armL = new T.Mesh(new T.CapsuleGeometry(0.075, 0.42, 4, 8), dark);
    armL.position.set(-0.34, 1.12, -0.02); armL.rotation.x = 0.35; g.add(armL);
    const armR = new T.Mesh(new T.CapsuleGeometry(0.075, 0.42, 4, 8), dark);
    armR.position.set(0.34, 1.12, -0.06); armR.rotation.x = 0.6; g.add(armR);

    // weapon
    const gun = new T.Group();
    const body = new T.Mesh(new T.BoxGeometry(0.13, 0.15, 0.62), dark);
    body.castShadow = true;
    gun.add(body);
    const barrel = new T.Mesh(new T.CylinderGeometry(0.045, 0.045, 0.34, 10), metal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, -0.42);
    gun.add(barrel);
    const tip = new T.Mesh(new T.SphereGeometry(0.055, 10, 8), accent);
    tip.position.set(0, 0.02, -0.6);
    gun.add(tip);
    const muzzle = new T.Sprite(new T.SpriteMaterial({
      map: glowTex, color: color, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false
    }));
    muzzle.scale.set(0.9, 0.9, 0.9);
    muzzle.position.set(0, 0.02, -0.66);
    gun.add(muzzle);
    gun.position.set(0.36, 1.16, -0.18);
    g.add(gun);

    // legs
    [-1, 1].forEach(function (s) {
      const leg = new T.Mesh(new T.CapsuleGeometry(0.1, 0.44, 4, 10), dark);
      leg.position.set(0.15 * s, 0.42, 0);
      leg.castShadow = true;
      leg.userData.baseX = 0.15 * s;
      g.add(leg);
      if (!g.userData.legs) g.userData.legs = [];
      g.userData.legs.push(leg);
    });

    // ground ring
    const ring = new T.Mesh(
      new T.RingGeometry(0.52, 0.66, 28),
      new T.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.42, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    g.add(ring);

    // health bar (billboarded)
    const barBg = new T.Mesh(new T.PlaneGeometry(0.92, 0.1), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }));
    barBg.position.y = 2.06;
    g.add(barBg);
    const barFill = new T.Mesh(new T.PlaneGeometry(0.9, 0.07), new T.MeshBasicMaterial({ color: 0x2fe08a, transparent: true, opacity: 0.95, depthWrite: false }));
    barFill.position.y = 2.06;
    barFill.position.z = 0.001;
    g.add(barFill);

    // name tag
    const tag = new T.Sprite(new T.SpriteMaterial({ map: makeNameTexture(g.userData.name || ''), transparent: true, depthWrite: false }));
    tag.scale.set(1.5, 0.375, 1);
    tag.position.y = 2.34;
    g.add(tag);

    g.userData = g.userData || {};
    g.userData.legs = g.userData.legs || [];
    g.userData.parts = { torso: torso, chest: chest, head: head, gun: gun, muzzle: muzzle, ring: ring, barFill: barFill, barBg: barBg, tag: tag, accent: accent };
    g.userData.bob = Math.random() * 6;
    g.userData.color = color;
    return g;
  }

  function addPlayer(idx, color, name) {
    if (playerVisuals.has(idx)) removePlayer(idx);
    const mesh = buildPlayerMesh(color === undefined ? PALETTE[idx % PALETTE.length] : color);
    const tag = mesh.userData.parts.tag;
    tag.material.map.dispose();
    tag.material.map = makeNameTexture(name || ('P' + idx));
    tag.material.needsUpdate = true;
    scene.add(mesh);
    playerVisuals.set(idx, mesh);
    return mesh;
  }

  function removePlayer(idx) {
    const mesh = playerVisuals.get(idx);
    if (!mesh) return;
    scene.remove(mesh);
    mesh.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
    playerVisuals.delete(idx);
  }

  function clearPlayers() {
    Array.from(playerVisuals.keys()).forEach(removePlayer);
  }

  function updatePlayer(idx, s, dt) {
    const mesh = playerVisuals.get(idx);
    if (!mesh) return;
    const parts = mesh.userData.parts;

    mesh.visible = !!s.alive;
    mesh.position.x += (s.x - mesh.position.x) * Math.min(1, dt * 22);
    mesh.position.z += (s.z - mesh.position.z) * Math.min(1, dt * 22);
    if (Math.abs(mesh.position.x - s.x) > 4 || Math.abs(mesh.position.z - s.z) > 4) {
      mesh.position.x = s.x; mesh.position.z = s.z;
    }

    let d = s.yaw - mesh.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    mesh.rotation.y += d * Math.min(1, dt * 18);

    const speed = Math.hypot(s.vx || 0, s.vz || 0);
    mesh.userData.bob += dt * (5 + speed * 1.6);
    const bob = Math.sin(mesh.userData.bob) * Math.min(0.05, speed * 0.012);
    parts.torso.position.y = 1.02 + bob;
    parts.chest.position.y = 1.24 + bob;
    parts.head.position.y = 1.66 + bob;
    parts.gun.position.y = 1.16 + bob;

    const legs = mesh.userData.legs;
    if (legs && legs.length === 2) {
      const swing = Math.sin(mesh.userData.bob) * Math.min(0.5, speed * 0.09);
      legs[0].rotation.x = swing;
      legs[1].rotation.x = -swing;
    }

    if (parts.gun) parts.gun.rotation.x = -(s.pitch || 0) * 0.5;

    // health bar
    const hp = Math.max(0, Math.min(1, (s.hp || 0) / 100));
    parts.barFill.scale.x = Math.max(0.001, hp);
    parts.barFill.position.x = -(1 - hp) * 0.45;
    parts.barFill.material.color.setHex(hp > 0.55 ? 0x2fe08a : hp > 0.25 ? 0xffce5c : 0xff5470);
    parts.barFill.visible = parts.barBg.visible = !!s.alive && hp < 0.999;

    const camQ = camera.quaternion;
    parts.barFill.quaternion.copy(camQ);
    parts.barBg.quaternion.copy(camQ);

    // shield shimmer
    if (s.shield > 0) {
      parts.ring.material.opacity = 0.42 + Math.sin(performance.now() * 0.008) * 0.2;
      parts.ring.material.color.setHex(0x45d6ff);
    } else {
      parts.ring.material.opacity = 0.6;
      parts.ring.material.color.setHex(mesh.userData.color);
    }

    if (s.muzzle > 0) {
      parts.muzzle.material.opacity = Math.min(1, s.muzzle * 8);
    } else {
      parts.muzzle.material.opacity = 0;
    }

    if (idx === 0 || s.isLocal) {
      localLight.position.set(s.x, 1.6, s.z);
      localLight.color.setHex(mesh.userData.color);
      localLight.intensity = s.alive ? 1.5 : 0;
    }
  }

  /* ---------------------------------------------------------- projectiles */
  function setProjectiles(list) {
    const seen = new Set();
    list.forEach(function (p) {
      seen.add(p.id);
      let mesh = projMeshes.get(p.id);
      if (!mesh) {
        const g = new T.Group();
        const core = new T.Mesh(
          new T.SphereGeometry(0.09, 8, 8),
          new T.MeshBasicMaterial({ color: 0xffffff })
        );
        g.add(core);
        const glow = new T.Sprite(new T.SpriteMaterial({
          map: glowTex, color: 0x45d6ff, transparent: true, opacity: 0.95,
          blending: T.AdditiveBlending, depthWrite: false
        }));
        glow.scale.set(1.5, 1.5, 1.5);
        g.add(glow);
        const trail = new T.Mesh(
          new T.CylinderGeometry(0.035, 0.0, 0.9, 6, 1, true),
          new T.MeshBasicMaterial({ color: 0x8ff6ff, transparent: true, opacity: 0.4, blending: T.AdditiveBlending, depthWrite: false })
        );
        trail.rotation.x = -Math.PI / 2;
        trail.position.z = 0.45;
        g.add(trail);
        scene.add(g);
        mesh = g;
        projMeshes.set(p.id, g);
      }
      mesh.position.set(p.x, p.y, p.z);
      mesh.lookAt(p.x + (p.vx || 0), p.y + (p.vy || 0), p.z + (p.vz || 0));
    });
    projMeshes.forEach(function (mesh, id) {
      if (!seen.has(id)) {
        scene.remove(mesh);
        mesh.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        projMeshes.delete(id);
      }
    });
  }

  /* ---------------------------------------------------------- powerups */
  const POWER_COLORS = { health: 0x2fe08a, shield: 0x45d6ff, damage: 0xff8a4c, speed: 0x9d7bff };
  const powerGeoms = {};

  function setPowerups(list) {
    const seen = new Set();
    list.forEach(function (p) {
      seen.add(p.slot);
      let mesh = powerMeshes.get(p.slot);
      if (!mesh) {
        const g = new T.Group();
        const color = POWER_COLORS[p.type] || 0x2fe08a;
        const geo = powerGeoms[p.type] || (powerGeoms[p.type] = new T.IcosahedronGeometry(0.34, 0));
        const body = new T.Mesh(geo, new T.MeshStandardMaterial({
          color: color, emissive: color, emissiveIntensity: 1.6, roughness: 0.25, metalness: 0.3,
          transparent: true, opacity: 0.95
        }));
        body.castShadow = true;
        g.add(body);
        const glow = new T.Sprite(new T.SpriteMaterial({
          map: glowTex, color: color, transparent: true, opacity: 0.65,
          blending: T.AdditiveBlending, depthWrite: false
        }));
        glow.scale.set(2.4, 2.4, 2.4);
        g.add(glow);
        const base = new T.Mesh(
          new T.RingGeometry(0.7, 0.9, 24),
          new T.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.35, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false })
        );
        base.rotation.x = -Math.PI / 2;
        base.position.y = -1.05;
        g.add(base);
        g.userData = { body: body, glow: glow, base: base };
        scene.add(g);
        mesh = g;
        powerMeshes.set(p.slot, g);
      }
      mesh.visible = !!p.active;
      mesh.position.set(p.x, 1.35, p.z);
      const t = performance.now() * 0.001;
      mesh.rotation.y = t * 1.4 + p.slot;
      mesh.position.y = 1.35 + Math.sin(t * 1.8 + p.slot) * 0.14;
    });
    powerMeshes.forEach(function (mesh, slot) {
      if (!seen.has(slot)) {
        scene.remove(mesh);
        mesh.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        powerMeshes.delete(slot);
      }
    });
  }

  /* ---------------------------------------------------------- camera */
  function updateCamera(dt, target, yaw, pitch, isAttract) {
    if (isAttract) {
      attractAngle += dt * 0.08;
      const r = 30, h = 11;
      camPos.set(Math.sin(attractAngle) * r, h, Math.cos(attractAngle) * r);
      camLook.set(0, 1.6, 0);
      camera.position.copy(camPos);
      camera.lookAt(camLook);
      return;
    }

    const dist = 5.4, height = 2.55;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const desired = new T.Vector3(
      target.x + Math.sin(yaw) * cp * dist,
      height + sp * dist + 0.55,
      target.z + Math.cos(yaw) * cp * dist
    );

    // keep the camera inside the arena and above the cover
    const lim = HALF - 0.8;
    desired.x = Math.max(-lim, Math.min(lim, desired.x));
    desired.z = Math.max(-lim, Math.min(lim, desired.z));
    COVER.forEach(function (b) {
      const inX = Math.abs(desired.x - b.x) < b.w / 2 + 0.5;
      const inZ = Math.abs(desired.z - b.z) < b.d / 2 + 0.5;
      if (inX && inZ && desired.y < b.h + 0.6) desired.y = b.h + 0.6;
    });
    desired.y = Math.max(0.9, desired.y);

    camPos.lerp(desired, Math.min(1, dt * 9));
    camLook.set(target.x, 1.42, target.z);

    const s = shake;
    if (s > 0.001) {
      camPos.x += (Math.random() - 0.5) * s;
      camPos.y += (Math.random() - 0.5) * s;
      camPos.z += (Math.random() - 0.5) * s;
      shake = Math.max(0, s - dt * 2.4);
    }

    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }

  function addShake(v) { shake = Math.min(0.6, shake + v); }

  /* ---------------------------------------------------------- public */
  const Arena = {
    COVER: COVER,
    HALF: HALF,
    PALETTE: PALETTE,
    POWER_COLORS: POWER_COLORS,

    init: function (canvas, quality) {
      qualityName = quality || 'high';
      const q = QUALITY[qualityName];
      renderer = new T.WebGLRenderer({
        canvas: canvas,
        antialias: qualityName !== 'low',
        powerPreference: 'high-performance',
        stencil: false
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.dpr));
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.shadowMap.enabled = q.shadows;
      renderer.shadowMap.type = T.PCFSoftShadowMap;
      renderer.toneMapping = T.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.outputEncoding = T.sRGBEncoding;

      scene = new T.Scene();
      scene.fog = new T.FogExp2(0x050a12, 0.016);

      camera = new T.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.1, 400);
      camera.position.set(0, 11, 30);

      glowTex = makeGlowTexture();
      buildSky();
      buildLights();
      buildFloor();
      buildWalls();
      buildCover();
      buildParticles();

      clock = new T.Clock();
      window.addEventListener('resize', Arena.resize);
      return Arena;
    },

    setQuality: function (name) {
      if (!QUALITY[name] || name === qualityName) return;
      qualityName = name;
      const q = QUALITY[name];
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.dpr));
      renderer.shadowMap.enabled = q.shadows;
      if (sunLight) {
        sunLight.castShadow = q.shadows;
        if (sunLight.shadow.map) {
          sunLight.shadow.map.dispose();
          sunLight.shadow.map = null;
        }
        sunLight.shadow.mapSize.width = q.shadow;
        sunLight.shadow.mapSize.height = q.shadow;
      }
      Arena.resize();
    },

    resize: function () {
      if (!renderer) return;
      const w = window.innerWidth, h = window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    },

    addPlayer: addPlayer,
    removePlayer: removePlayer,
    clearPlayers: clearPlayers,
    updatePlayer: updatePlayer,
    setProjectiles: setProjectiles,
    setPowerups: setPowerups,
    burst: burst,
    shockwave: shockwave,
    addShake: addShake,
    updateCamera: updateCamera,

    tick: function () {
      const dt = Math.min(0.05, clock.getDelta());
      if (particles) updateParticles(dt);
      updateShockwaves(dt);
      if (centerRing) centerRing.rotation.z += dt * 0.12;
      if (fenceMat) fenceMat.map.offset.x -= dt * 0.04;
      return dt;
    },

    render: function () { if (renderer) renderer.render(scene, camera); },

    getCamera: function () { return camera; },
    getRenderer: function () { return renderer; }
  };

  window.Arena = Arena;
})();
