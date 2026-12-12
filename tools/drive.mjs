/* Automated end-to-end driver for Anaconda Arena.

   Runs two independent headless Chrome instances (one player each) so both
   game loops stay in the foreground, drives real keyboard/mouse input over
   CDP, and writes screenshots to /downloads/shots.

   Usage: node tools/drive.mjs [practice|match|all]
*/
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd());
const SHOTS = '/downloads/shots';
const PORT = 8123;
fs.mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { res, rej, timer } = this.pending.get(m.id);
        this.pending.delete(m.id);
        clearTimeout(timer);
        if (m.error) rej(new Error(JSON.stringify(m.error)));
        else res(m.result);
      } else if (m.method) {
        this.listeners.forEach((l) => l(m));
      }
    };
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws error')); });
    return new CDP(ws);
  }
  send(method, params = {}, sessionId, timeout = 20000) {
    const id = ++this.id;
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    this.ws.send(JSON.stringify(msg));
    return new Promise((res, rej) => {
      const timer = setTimeout(() => { this.pending.delete(id); rej(new Error('cdp timeout: ' + method)); }, timeout);
      this.pending.set(id, { res, rej, timer });
    });
  }
}

class Player {
  constructor(cdp, sessionId, label) {
    this.cdp = cdp;
    this.sessionId = sessionId;
    this.label = label;
    this.errors = [];
    this.logs = [];
  }
  async init() {
    await this.cdp.send('Page.enable', {}, this.sessionId);
    await this.cdp.send('Runtime.enable', {}, this.sessionId);
    await this.cdp.send('Log.enable', {}, this.sessionId);
    this.cdp.listeners.push((m) => {
      if (m.sessionId !== this.sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params.exceptionDetails;
        this.errors.push((d.exception && (d.exception.description || d.exception.value)) || d.text);
      } else if (m.method === 'Runtime.consoleAPICalled') {
        const text = (m.params.args || []).map((a) => (a.value !== undefined ? a.value : a.description)).join(' ');
        this.logs.push(m.params.type + ': ' + text);
        if (m.params.type === 'error') this.errors.push(text);
      } else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
        this.errors.push(m.params.entry.text + ' ' + (m.params.entry.url || ''));
      }
    });
  }
  async goto(url) {
    await this.cdp.send('Page.navigate', { url }, this.sessionId);
    for (let i = 0; i < 80; i++) {
      try { if (await this.eval('return document.readyState') === 'complete') break; } catch (e) {}
      await sleep(200);
    }
    await sleep(600);
  }
  async eval(expr) {
    const r = await this.cdp.send('Runtime.evaluate', {
      expression: `(async () => { ${expr} })()`,
      awaitPromise: true, returnByValue: true
    }, this.sessionId, 25000);
    if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
    return r.result.value;
  }
  async waitFor(expr, timeout = 15000, label = '') {
    const t0 = Date.now();
    let lastErr = null;
    while (Date.now() - t0 < timeout) {
      try { if (await this.eval(`return !!(${expr});`)) return true; } catch (e) { lastErr = e; }
      await sleep(200);
    }
    throw new Error('timeout waiting for ' + (label || expr) + (lastErr ? ' / ' + lastErr.message : ''));
  }
  async key(code, key, type) {
    await this.cdp.send('Input.dispatchKeyEvent', {
      type, code, key,
      windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0),
      nativeVirtualKeyCode: key.toUpperCase().charCodeAt(0)
    }, this.sessionId);
  }
  async mouse(type, x = 640, y = 400) {
    await this.cdp.send('Input.dispatchMouseEvent', {
      type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1
    }, this.sessionId);
  }
  async shot(file) {
    await this.cdp.send('Page.bringToFront', {}, this.sessionId).catch(() => {});
    const r = await this.cdp.send('Page.captureScreenshot', { format: 'png' }, this.sessionId, 60000);
    const p = path.join(SHOTS, file);
    fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
    return p;
  }
}

function launchChrome(port, dir) {
  const proc = spawn('google-chrome', [
    '--headless=new', '--no-sandbox', '--disable-dev-shm-usage',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${dir}`,
    '--window-size=' + (process.env.WIN || '960,600'),
    '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--mute-audio',
    'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  proc.errText = '';
  proc.stderr.on('data', (d) => { proc.errText += d.toString(); });
  return proc;
}

async function walkTo(page, x, z, maxMs = 14000) {
  const t0 = Date.now();
  await page.key('KeyW', 'w', 'keyDown');
  let last = null;
  while (Date.now() - t0 < maxMs) {
    last = await page.eval(`
      const d = App.debug(); const ps = App.debugPlayers();
      const me = ps.find(p => p.idx === d.localIdx);
      if (!me) return null;
      const dx = ${x} - me.x, dz = ${z} - me.z;
      App.input.yaw = Math.atan2(-dx, -dz);
      return { x: me.x, z: me.z, dist: Math.hypot(dx, dz) };`);
    if (!last || last.dist < 1.8) break;
    await sleep(90);
  }
  await page.key('KeyW', 'w', 'keyUp');
  return last;
}

async function openPage(port, label) {
  let version = null;
  for (let i = 0; i < 80; i++) {
    try {
      version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      break;
    } catch (e) { await sleep(300); }
  }
  if (!version) throw new Error('chrome did not start on ' + port);
  const cdp = await CDP.connect(version.webSocketDebuggerUrl);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const p = new Player(cdp, sessionId, label);
  await p.init();
  return p;
}

async function main() {
  const scenario = process.argv[2] || 'all';
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  const chromeA = launchChrome(9333, '/tmp/chrome-arena-a');
  const chromeB = scenario === 'practice' ? null : launchChrome(9334, '/tmp/chrome-arena-b');

  const out = { scenario, steps: [], errors: [] };
  const log = (step, data) => { out.steps.push(Object.assign({ step }, data)); console.log('•', step, JSON.stringify(data)); };
  const TARGET = process.env.TARGET_URL || `http://127.0.0.1:${PORT}/index.html`;
  const Q = process.env.Q || 'low';
  const PREFIX = process.env.PREFIX || '';
  const base = `${TARGET}?q=${Q}`;
  const baseFast = `http://127.0.0.1:${PORT}/index.html?q=low&norender=1`;

  try {
    if (scenario === 'practice' || scenario === 'all') {
      const A = await openPage(9333, 'practice');
      await A.goto(base);
      await A.waitFor('window.App && window.App.debug', 25000, 'app boot');
      log('boot', await A.eval(`return { three: !!window.THREE, sim: !!window.Sim, mode: App.debug().mode };`));
      await A.eval(`document.getElementById('nameInput').value='Tester'; App.store.set('name','Tester'); return 1;`);
      await A.eval(`document.getElementById('btnPractice').click(); return 1;`);
      await A.waitFor(`App.debug().mode==='practice' && App.debug().screen==='play'`, 10000, 'practice start');
      await sleep(2200);
      log('practice:players', await A.eval('return App.debugPlayers();'));
      await A.shot(PREFIX + 'practice-01-start.png');
      await A.mouse('mouseMoved');
      await A.mouse('mousePressed');
      await sleep(800);
      await A.mouse('mouseReleased');
      await sleep(300);
      await A.shot(PREFIX + 'practice-02-fire.png');
      log('practice:hud', await A.eval(`return { hp: document.getElementById('hpText').textContent, en: document.getElementById('enText').textContent };`));
      out.errors.push(...A.errors.map((e) => 'practice: ' + e));
    }

    if (scenario === 'match' || scenario === 'all') {
      const A = await openPage(9333, 'host');
      const B = await openPage(9334, 'client');
      await A.goto(baseFast);
      await B.goto(baseFast);
      await A.waitFor('window.App && window.App.debug', 25000, 'host boot');
      await B.waitFor('window.App && window.App.debug', 25000, 'client boot');

      await A.eval(`document.querySelector('#targetChips .chip[data-target="5"]').click(); document.getElementById('nameInput').value='Mohammed'; App.store.set('name','Mohammed'); return 1;`);
      await A.eval(`document.getElementById('btnCreate').click(); return 1;`);
      await A.waitFor(`App.debug().mode==='host'`, 12000, 'host create');
      const code = await A.eval(`return document.getElementById('roomCode').textContent.trim();`);
      log('match:room', { code });
      
      await B.eval(`document.getElementById('nameInput').value='Friend'; App.store.set('name','Friend'); return 1;`);
      await B.eval(`document.getElementById('codeInput').value='${code}'; return 1;`);
      await B.eval(`document.getElementById('btnJoin').click(); return 1;`);
      await A.waitFor(`App.debug().rows.length===2`, 40000, 'two players in lobby');
      log('match:lobby', { host: await A.eval('return App.debug().rows;'), client: await B.eval('return App.debug().rows;') });
      
      await A.eval(`document.getElementById('btnStart').click(); return 1;`);
      await A.waitFor(`App.debug().screen==='play'`, 10000, 'host playing');
      await B.waitFor(`App.debug().screen==='play'`, 10000, 'client playing');
      await sleep(1200);
      log('match:started', { host: await A.eval('return App.debug().rows;'), client: await B.eval('return App.debug().rows;') });
      await sleep(1500);
      log('match:fps', { host: await A.eval('return App.debug().fps || 0;'), client: await B.eval('return App.debug().fps || 0;') });

      const before = await A.eval('return App.debugPlayers();');
      await B.key('KeyW', 'w', 'keyDown');
      await sleep(1200);
      await B.key('KeyW', 'w', 'keyUp');
      await sleep(700);
      const after = await A.eval('return App.debugPlayers();');
      const moved = {};
      before.forEach((p) => {
        const q = after.find((x) => x.idx === p.idx);
        moved[p.idx] = q ? +Math.hypot(q.x - p.x, q.z - p.z).toFixed(2) : null;
      });
      log('match:movement-sync', { moved });
      out.movement = moved;
      
      // both players walk into the open middle lane so the duel is a real fight
      await walkTo(B, 13, 0);
      await walkTo(A, -13, 0);
      log('match:positions', { host: await A.eval('return App.debugPlayers();') });

      const t0 = Date.now();
      let roundOver = false;
      let lastKills = -1;
      while (Date.now() - t0 < 230000) {
        const st = await A.eval(`
          const d = App.debug(); const ps = App.debugPlayers();
          const me = ps.find(p => p.idx === d.localIdx); const other = ps.find(p => p.idx !== d.localIdx);
          if (me && other) { const dx = other.x - me.x, dz = other.z - me.z; App.input.yaw = Math.atan2(-dx, -dz); App.input.pitch = 0; }
          return { round: d.round, ps: ps };`);
        if (st.round && st.round.state === 'over') {
          roundOver = true;
          log('match:round-over', { seconds: +((Date.now() - t0) / 1000).toFixed(1), round: st.round, ps: st.ps });
          break;
        }
        const k = st.ps.find((p) => p.idx === 0).kills;
        if (k !== lastKills) { lastKills = k; log('match:score', { hostKills: k }); }
        await A.mouse('mousePressed');
        await B.eval(`
          const d = App.debug(); const ps = App.debugPlayers();
          const me = ps.find(p => p.idx === d.localIdx); const other = ps.find(p => p.idx !== d.localIdx);
          if (me && other) { App.input.yaw = Math.atan2(-(other.x - me.x), -(other.z - me.z)); App.input.pitch = 0; }
          return 1;`);
        await B.mouse('mousePressed');
        await sleep(150);
      }
      await A.mouse('mouseReleased');
      await B.mouse('mouseReleased');
      out.roundOver = roundOver;
      await sleep(1800);
      await A.shot('match-04-result-host.png');
      await B.shot('match-05-result-client.png');
      log('match:final', { host: await A.eval('return App.debug();'), client: await B.eval('return App.debug();') });
      log('match:stats', await A.eval(`return App.store.get('stats');`));
      out.errors.push(...A.errors.map((e) => 'host: ' + e));
      out.errors.push(...B.errors.map((e) => 'client: ' + e));
    }
  } catch (e) {
    out.fatal = e.message;
    console.error('FATAL', e.message);
  } finally {
    try { chromeA.kill('SIGKILL'); } catch (e) {}
    try { chromeB && chromeB.kill('SIGKILL'); } catch (e) {}
    try { server.kill('SIGKILL'); } catch (e) {}
  }
  fs.writeFileSync('/tmp/drive-result.json', JSON.stringify(out, null, 2));
  console.log('---- summary ----');
  console.log(JSON.stringify({ steps: out.steps.map((s) => s.step), errors: out.errors, fatal: out.fatal, roundOver: out.roundOver, movement: out.movement }, null, 2));
}

main();
