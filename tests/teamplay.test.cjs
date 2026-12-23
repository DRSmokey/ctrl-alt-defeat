const ROOT = require('path').join(__dirname, '..');   // repo root (server.js)
// Season 4, wave 1: PTR mode, revive system, recall after a boss, spectating, minimap, reroll/banish, kill streaks, damage stats
const { chromium } = require('playwright-core'); const { spawn } = require('child_process'); const fs = require('fs'); const os = require('os'); const path = require('path');
const PORT = 18300, U = 'http://127.0.0.1:' + PORT, DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cad-ptr-'));
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
const SHOT = n => ({ path: ROOT + '/tests/screenshots/' + n + '.png' });
(async () => {
  fs.mkdirSync(ROOT + '/tests/screenshots', { recursive: true });
  const srv = spawn('node', ['server.js', PORT], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, RATE_SCALE: '0', PTR: '1', DATA_DIR: DATA } });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); await new Promise(r => setTimeout(r, 500));
  const b = await chromium.launch({ executablePath: process.env.CHROME }); const errs = [];
  const pg = async () => { const p = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(U); await p.waitForTimeout(400); return p; };
  const until = (p, expr, ms = 6000) => p.waitForFunction(expr, null, { timeout: ms, polling: 50 }).then(() => true, () => false);

  // ---- PTR mode
  const api = await (await fetch(U + '/api/highscores')).json();
  ok(api.ptr === true && api.version === require(ROOT + '/package.json').version && /PTR/.test(api.name), 'server reports PTR + version of package.json: ' + api.version);
  const S = await pg();
  ok(await S.isVisible('#ptrNote') && (await S.textContent('#ptrVer')) === 'v' + api.version && !await S.isVisible('#ptrBadge'), 'menu shows the PTR notes with the version');
  await S.screenshot(SHOT('t-ptr-menu'));

  // ---- reroll / banish (solo = host path)
  await S.fill('#nameIn', 'Alice'); await S.click('#btnSolo'); await S.click('#charSel button >> nth=0'); await S.waitForTimeout(400);
  ok(await S.isVisible('#ptrBadge'), 'PTR badge visible while playing: ' + await S.textContent('#ptrBadge'));
  const lvl = p => p.evaluate(`players.forEach(q => { q.iframe = 1e6; }); gainXp(me, teamNext() - teamXp)`);
  const ids = p => p.evaluate('me.offered.map(cardKey)');
  await lvl(S); await until(S, 'cardsOpen()'); await S.screenshot(SHOT('t-cards'));
  const a0 = await ids(S); await S.keyboard.press('r'); const a1 = await ids(S);
  ok(a1.length === 3 && !a1.some(x => a0.includes(x)) && await S.evaluate('me.rr') === 2, 'R rerolls to three different cards: ' + a0.join() + ' -> ' + a1.join());
  await S.click('#btnReroll'); await S.keyboard.press('r'); await S.keyboard.press('r');
  ok(await S.evaluate('me.rr') === 0 && await S.isDisabled('#btnReroll') && await S.evaluate('cardsOpen()'), 'three rerolls per shift, then the button is disabled');
  const b0 = await ids(S); await S.keyboard.press('b'); await S.screenshot(SHOT('t-banish')); await S.keyboard.press('2'); const b1 = await ids(S);
  ok(b1.length === 3 && b1[0] === b0[0] && b1[2] === b0[2] && b1[1] !== b0[1] && await S.evaluate('me.bn') === 2 && await S.evaluate('cardsOpen() && !banMode'), 'banish replaces only the chosen card: ' + b0[1] + ' -> ' + b1[1]);
  const seen = await S.evaluate(`(() => { const s = new Set(); for (let i = 0; i < 400; i++) rollCards(me).forEach(c => s.add(cardKey(c))); return [...s]; })()`);
  ok(!seen.includes(b0[1]) && seen.length > 10, 'banished card never shows up again (400 rolls)');
  await S.keyboard.press('1'); ok(await until(S, '!cardsOpen()') && await S.evaluate('me.pending') === 0, 'normal pick still works after a banish');
  const dry = await S.evaluate(`(() => { const p = { weapons: WIDS.slice(0, 6).map(id => ({ id, lvl: 5 })), pass: Object.fromEntries(PIDS.map(id => [id, 5])), banned: [] }; return rollCards(p).map(cardKey); })()`);
  ok(dry.join() === 'x:snack', 'fully maxed build gets a filler card instead of an empty screen');

  // ---- kill streaks + stats
  await S.evaluate(`t = 1; spawnT = 1e9; for (let i = 0; i < 60; i++){ spawnEnemy('usb', false, me.x, me.y); const e = enemies[enemies.length - 1]; Object.assign(e, { x: me.x + 150, y: me.y, hp: 5 }); hurtEnemy(e, 50, false, me, 'mouse'); }`);
  ok(await S.evaluate('me.cb >= 60 && comboTier(me.cb) === 2'), 'kill streak counts and reaches a tier'); await S.waitForTimeout(150); await S.screenshot(SHOT('t-streak'));
  const pts = await S.evaluate('runPts'); await S.evaluate('enemies = []; pickups = []; window.__t1 = t');
  ok(await until(S, 'me.cb === 0') && Math.abs(await S.evaluate('t - __t1') - 2) < .5, 'streak ends 2 s after the last kill, st=' + await S.evaluate('st'));
  ok(await S.evaluate('me.stat.w.mouse >= 300 && me.stat.w.mouse < 700 && me.stat.streak >= 60') && pts > 0, 'overkill is not counted as damage');
  await S.keyboard.press('m'); ok(await S.evaluate('mapOn') === false, 'M hides the minimap'); await S.keyboard.press('m');

  // ---- multiplayer
  const H = await pg(); await H.fill('#nameIn', 'Host'); await H.click('#btnHost'); await H.waitForTimeout(400); const code = await H.evaluate('roomCode');
  const join = async n => { const p = await pg(); await p.fill('#nameIn', n); await p.fill('#codeIn', code); await p.click('#btnJoin'); await p.waitForTimeout(400); return p; };
  const A = await join('Anna'), C = await join('Carl');
  await H.click('#btnStartShift'); await H.waitForTimeout(700);
  const P = n => `players.find(p => p.name === '${n}')`;
  const calm = 'enemies = []; eprojs = []; pickups = []; spawnT = 1e9; goonT = 1e9; bossT = 1e9;';
  // client reroll + banish
  await lvl(H); await until(A, 'cardsOpen()');
  const c0 = await H.evaluate(P('Anna') + '.offered.map(cardKey)'); await A.keyboard.press('r'); await A.waitForTimeout(300);
  const c1 = await H.evaluate(P('Anna') + '.offered.map(cardKey)'), shown = await A.$$eval('#cards h3', e => e.map(x => x.textContent));
  const names = await H.evaluate(P('Anna') + '.offered.map(c => (c.kind === "w" ? WDEF : PDEF)[c.id].name)');
  ok(!c1.some(x => c0.includes(x)) && JSON.stringify(shown) === JSON.stringify(names), 'client reroll: host rolls, client shows the new cards');
  await A.keyboard.press('b'); await A.keyboard.press('3'); await A.waitForTimeout(300);
  ok(await H.evaluate(`${P('Anna')}.banned.join() === '${c1[2]}' && ${P('Anna')}.bn === 2 && ${P('Anna')}.rr === 2`), 'client banish validated by the host');
  await A.evaluate(`for (let i = 0; i < 9; i++) netSend({ k: 'reroll', sq: 999 })`); await A.waitForTimeout(200); ok(await H.evaluate(P('Anna') + '.rr') === 2, 'stale / forged reroll requests are ignored');
  for (const p of [H, A, C]) await p.keyboard.press('1');
  ok(await until(H, 'st === 0'), 'shift continues after everybody picked');

  // downed: crawl, 25 s window
  await H.evaluate(`${calm} const p = ${P('Anna')}; Object.assign(p, { x: 1000, y: 1000, iframe: 0 }); players[0].x = 2000; ${P('Carl')}.x = 2000; hurtPlayer(p, 1e6);`);
  ok(await H.evaluate(`${P('Anna')}.dn`) > 24, 'downed admins have 25 s');
  await A.waitForTimeout(500); const x0 = await H.evaluate(P('Anna') + '.x'); const t0 = await H.evaluate('t');
  await A.keyboard.down('d'); await A.waitForTimeout(1500); await A.screenshot(SHOT('t-downed')); await A.keyboard.up('d');
  const v = (await H.evaluate(P('Anna') + '.x') - x0) / (await H.evaluate('t') - t0), full = await H.evaluate(P('Anna') + '.speed');
  ok(v > full * .18 && v < full * .3, `downed admin crawls at ~25 % speed: ${v.toFixed(0)} of ${full.toFixed(0)} px/s`);
  // progress is kept, then decays
  const near = n => `Object.assign(${P(n)}, { x: ${P('Anna')}.x + 40, y: ${P('Anna')}.y })`, far = n => `${P(n)}.x = 2000`;
  await H.evaluate(near('Host')); await until(H, P('Anna') + '.rv > 1'); await H.evaluate(far('Host'));
  const r1 = await H.evaluate(P('Anna') + '.rv'); await H.waitForTimeout(1500); const r2 = await H.evaluate(P('Anna') + '.rv');
  ok(r1 > 1 && Math.abs(r2 - r1) < .08, `revive progress is kept without a helper: ${r1.toFixed(2)} -> ${r2.toFixed(2)}`);
  ok(await until(H, `${P('Anna')}.rv < ${r2 - .3}`), 'progress decays after ~3 s');
  // two helpers
  const time = async who => { await H.evaluate(`${P('Anna')}.rv = 0; ${P('Anna')}.dn = 25; window.__t0 = t; ${who.map(near).join(';')}`); await until(H, P('Anna') + '.dn === 0'); const r = await H.evaluate(`({ s: t - __t0, hp: ${P('Anna')}.hp / ${P('Anna')}.maxhp, inv: ${P('Anna')}.invT })`); await H.evaluate(far('Host') + ';' + far('Carl')); return r; };
  const one = await time(['Host']); await H.evaluate(`${P('Anna')}.hp = 1; hurtPlayer(${P('Anna')}, 50)`);
  ok(Math.abs(one.hp - .5) < .02 && one.inv > 2.5 && await H.evaluate(P('Anna') + '.dn') === 0, 'back with 50 % HP and 3 s of protection');
  await H.evaluate(`${P('Anna')}.iframe = 0; hurtPlayer(${P('Anna')}, 1e6)`); const two = await time(['Host', 'Carl']);
  ok(one.s > 1.8 && one.s < 2.4 && two.s > .8 && two.s < 1.3, `two helpers are twice as fast: ${one.s.toFixed(1)} s -> ${two.s.toFixed(1)} s`);

  // OUT -> spectate -> boss kill brings them back, with catch-up cards
  await H.evaluate(`${calm} ${P('Anna')}.iframe = 0; hurtPlayer(${P('Anna')}, 1e6); ${P('Anna')}.dn = .1; players[0].x = 600; players[0].y = 600; Object.assign(${P('Carl')}, { x: 2900, y: 2100 })`);
  ok(await until(A, 'me && me.out'), 'after the window the admin is OUT'); await A.waitForTimeout(300);
  const c = () => A.evaluate('({ x: cam.x + W / 2, y: cam.y + H / 2, n: specTarget().name })');
  const s1 = await c(); await A.keyboard.press('d'); await A.waitForTimeout(300); const s2 = await c(); await A.screenshot(SHOT('t-spectate'));
  ok(s1.n !== s2.n && Math.abs(s1.x - s2.x) > 800, `spectator switches between living admins: ${s1.n} -> ${s2.n}`);
  await lvl(H); await until(H, 'cardsOpen()'); for (const p of [H, C]){ await until(p, 'cardsOpen()'); await p.keyboard.press('1'); } await until(H, 'st === 0');
  await H.evaluate(`winShown = true; endless = true; t = Math.max(t, 1); spawnEnemy('boss'); boss = enemies[enemies.length - 1]; Object.assign(boss, { x: 800, y: 600, hp: 1 }); hurtEnemy(boss, 5, false, players[0], 'mouse')`);
  ok(await H.evaluate(`!${P('Anna')}.out && ${P('Anna')}.level === teamLevel && Math.min(...players.filter(p => p.name !== 'Anna').map(p => dist(${P('Anna')}.x, ${P('Anna')}.y, p.x, p.y))) < 90`), 'a boss kill restores OUT admins next to the team');
  ok(await until(A, '!me.out && cardsOpen()') && (await A.textContent('#lvlSub')).includes('Catch-up') && await H.evaluate('st') === 0, 'restored admin catches up on missed cards while the shift runs');
  await A.keyboard.press('1'); await A.waitForTimeout(300);
  await H.screenshot(SHOT('t-minimap'));

  // team wipe ends the run; statistics reach the client
  await H.evaluate(`${P('Anna')}.stat.w = { ping: 1234, shout: 400 }; for (const p of players){ p.iframe = 0; p.pending = 0; } for (const p of [...players]) hurtPlayer(p, 1e6)`);
  ok(await until(A, 'state === "dead"') && await until(H, 'state === "dead"'), 'team wipe still ends the shift'); await A.waitForTimeout(500);
  const card = await A.textContent('.dmgcard.mine');
  ok((await A.$$('.dmgcard')).length === 3 && card.includes('1,234 · 76%') && card.includes('taken'), 'client sees damage per weapon for the whole team: ' + card.slice(0, 90));
  ok(/revives 2/.test(await H.textContent('.dmgcard.mine')), 'revives are counted'); await A.screenshot(SHOT('t-stats'));
  ok(await A.$$eval('.dmgcard canvas.wg', cv => cv.length > 0 && cv.every(c => c.getContext('2d').getImageData(0, 0, 28, 28).data.some(x => x))), 'weapon icons are drawn');
  const flags = (log.match(/INTEGRITY FAIL[^\n]*/g) || []).join(' | ').replace(/^.*?\]: /, '').split(' | ').filter(f => f && !/moved faster than possible/.test(f));
  ok(flags.length === 0, 'nothing but the deliberate test teleports is flagged: ' + (flags.join(' | ') || 'none'));
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  await b.close(); srv.kill(); fs.rmSync(DATA, { recursive: true, force: true });

  // ---- anti-cheat: re-entering after OUT may jump, everything else may not (raw protocol, no browser)
  const { WebSocket } = globalThis; const D2 = fs.mkdtempSync(path.join(os.tmpdir(), 'cad-ptr-')), P2 = PORT + 1;
  const s2v = spawn('node', ['server.js', P2], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PTR: '1', DATA_DIR: D2 } }); let log2 = ''; s2v.stdout.on('data', d => log2 += d); await new Promise(r => setTimeout(r, 500));
  const run = async outBetween => { const w = new WebSocket('ws://127.0.0.1:' + P2); let res = null; w.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'hs') res = m; }; await new Promise(r => w.onopen = r);
    w.send(JSON.stringify({ t: 'hello', role: 'host' })); await new Promise(r => setTimeout(r, 100));
    const pl = (x, dn) => [1, x, 500, 50, 110, 0, dn, 0, 1, 0, 0, 8, 0, [0, 1, 0], 0, 'X', 135, []], snap = (t, x, dn, st) => w.send(JSON.stringify({ k: 's', t, st, p: [pl(x, dn)], e: [], h: [], bs: -1, bsn: 0 }));
    snap(0, 500, 0, 0); snap(.1, 500, outBetween ? -1 : 0, 0); snap(.2, 2500, 0, 0); snap(.3, 2500, 0, 3); await new Promise(r => setTimeout(r, 200)); w.close(); return res; };
  const legit = await run(true), cheat = await run(false);
  ok(!legit.flagged && cheat.flagged && cheat.flagged[0].includes('moved faster'), 'anti-cheat: position jump only allowed when coming back from OUT');
  s2v.kill(); fs.rmSync(D2, { recursive: true, force: true });
})();
