const ROOT = require('path').join(__dirname, '..');   // repo root (server.js, data/)
// Season 3: Dual Monitor patch (replaces Badge Reel), pickup radius in Zoom Lens, flatter XP curve,
// automatic season rollover via the rules version in server.js.
const { chromium } = require('playwright-core'); const { spawn } = require('child_process'); const fs = require('fs');
const PORT = 18280, U = 'http://127.0.0.1:' + PORT;
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let log = '';
const startSrv = async () => { const s = spawn('node', ['server.js', PORT], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, RATE_SCALE: '0' } }); s.stdout.on('data', d => log += d); await sleep(500); return s; };
const stopSrv = async s => { s.kill(); await sleep(300); };
const hsApi = async () => (await fetch(U + '/api/highscores')).json();
(async () => {
  fs.rmSync(ROOT + '/data', { recursive: true, force: true });
  // ---- fresh install: season 1, nothing archived
  let srv = await startSrv(); let hs = await hsApi();
  ok(hs.season === 1 && hs.archive.length === 0 && hs.solo.length === 0, 'fresh install starts with an empty season 1, no archive');
  await stopSrv(srv);
  // ---- upgrade of a season-2 server (as on the LAN box): season 2 archived, season 3 starts
  const s2 = { season: 2, name: 'Season 2 · ranked by points', solo: [{ id: 'cccccccccccccccc', score: 2191, time: 300, kills: 900, level: 20, bosses: 1,
    players: [{ n: 'Bob', c: 'devops', w: [['shout', 5]], p: [['magnet', 3], ['area', 2]] }], date: Date.now() - 3600000 }], multi: [],
    archive: [{ season: 1, name: 'Season 1 · ranked by time', rankedBy: 'time', solo: [{ id: 'bbbbbbbbbbbbbbbb', time: 757, kills: 1564, level: 19, bosses: 0, players: [{ n: 'Alice', c: 'helpdesk' }], date: Date.now() - 86400000 }], multi: [] }] };
  fs.mkdirSync(ROOT + '/data', { recursive: true }); fs.writeFileSync(ROOT + '/data/highscores.json', JSON.stringify(s2));
  srv = await startSrv(); hs = await hsApi();
  ok(hs.season === 3 && hs.solo.length === 0 && hs.archive.map(a => a.season).join() === '2,1' && hs.archive[0].solo[0].score === 2191 && hs.archive[0].rankedBy === 'points',
     'season 2 archived (points), season 3 starts empty, season 1 still there: ' + hs.name);
  ok(/season 2 archived, season 3 started/.test(log), 'rollover is logged');
  await stopSrv(srv); srv = await startSrv(); hs = await hsApi();
  ok(hs.season === 3 && hs.archive.length === 2, 'restart does not archive again');

  const b = await chromium.launch({ executablePath: process.env.CHROME }); const errs = [];
  const pg = async url => { const p = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept()); await p.goto(url || U); await p.waitForTimeout(300); return p; };

  // ---- offline mechanics (file://, deterministic)
  const L = await pg('file://' + ROOT + '/index.html');
  const mech = await L.evaluate(() => {
    let seed = 5; Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let q = Math.imul(seed ^ seed >>> 15, 1 | seed); q = q + Math.imul(q ^ q >>> 7, 61 | q) ^ q; return ((q ^ q >>> 14) >>> 0) / 4294967296; };
    const fresh = () => { mode = 'solo'; myId = 0; newRun(CHARS[0]); state = 'lab'; enemies = []; pickups = []; spawnT = goonT = bossT = 1e9; return me; };
    const dummy = (dx, dy) => { spawnEnemy('laser', false, me.x + dx, me.y + dy); const e = enemies[enemies.length - 1]; Object.assign(e, { x: me.x + dx, y: me.y + dy, hp: 1e9, maxhp: 1e9, spd: 0, dmg: 0 }); return e; };
    const R = {};
    // XP curve: needed XP per level
    fresh(); const need = {}; for (let lv = 1; lv <= 25; lv++){ need[teamLevel] = teamNext(); gainXp(me, teamNext()); me.pending = 0; }
    R.need = need;
    // echo rate: mouse L1, 30 s, dual 0 vs 5
    const echoes = d => { fresh(); me.weapons = [{ id: 'mouse', lvl: 1, t: 0, ang: 0 }]; me.pass.dual = d; dummy(200, 0);
      let n = 0, e = 0; const orig = fireWeapon; fireWeapon = (p, w, echo) => { n++; if (echo) e++; return orig(p, w, echo); };
      for (let i = 0; i < 600; i++){ update(.05); me.hp = me.maxhp; } fireWeapon = orig; return { shots: n - e, echoes: e }; };
    R.e0 = echoes(0); R.e5 = echoes(5); R.e1 = echoes(1);
    // whip echo strikes behind
    fresh(); dummy(100, 0); const whip = { id: 'whip', lvl: 1, t: 9, ang: 0 }; me.weapons = [whip];
    fx = []; fireWeapon(me, whip); fireWeapon(me, whip, true); R.whip = fx.filter(f => f.kind === 'cone').map(f => Math.round(f.ang * 100) / 100);
    // ping echo picks other printers
    fresh(); for (let i = 0; i < 6; i++) dummy(80 + i * 60, (i % 2) * 120 - 60);
    const ping = { id: 'ping', lvl: 1, t: 9, ang: 0 }; me.weapons = [ping];
    zaps = []; fireWeapon(me, ping); const first = zaps.map(z => Math.round(z.x) + ',' + Math.round(z.y));
    zaps = []; fireWeapon(me, ping, true); const second = zaps.map(z => Math.round(z.x) + ',' + Math.round(z.y));
    R.ping = { first, second };
    // badges + pickup radius
    R.badges = [0, 3, 5].map(d => badgeN({ pass: { dual: d } }, { lvl: 5 }));
    const reach = a => { fresh(); me.pass.area = a; let best = 0; for (let d = 40; d <= 400; d += 20){ pickups = [{ x: me.x + d, y: me.y, kind: 'xp', v: 1, life: 999, bob: 0 }]; for (let i = 0; i < 60; i++) update(.05); if (!pickups.length) best = d; } return best; };
    R.reach = [reach(0), reach(5)];
    R.pdef = { dual: !!PDEF.dual, magnet: !!PDEF.magnet, area: PDEF.area.desc, stats: [1, 3, 5].map(l => PDEF.dual.stats(l)) };
    return R;
  });
  const exp = {}; for (let lv = 1, n = 8; lv <= 25; lv++){ exp[lv] = n; n = Math.round(n * (lv + 1 <= 10 ? 1.32 : 1.15)); }
  ok(JSON.stringify(mech.need) === JSON.stringify(exp), 'XP curve: +32 %/level up to 10, then +15 % (L10 ' + mech.need[10] + ', L20 ' + mech.need[20] + ', L25 ' + mech.need[25] + ')');
  ok(mech.need[20] < 500 && mech.need[25] < 1000, 'late levels are reachable: L20 needs ' + mech.need[20] + ' XP (was 1659), L25 ' + mech.need[25] + ' (was 6649)');
  const r5 = mech.e5.echoes / mech.e5.shots, r1 = mech.e1.echoes / mech.e1.shots;
  ok(mech.e0.echoes === 0 && Math.abs(r5 - .8) < .12 && Math.abs(r1 - .15) < .1, `Dual Monitor echo rate: 0 % / ${Math.round(r1 * 100)} % / ${Math.round(r5 * 100)} % (expected 0 / 15 / 80)`);
  ok(mech.whip.length === 2 && Math.abs(Math.abs(mech.whip[1] - mech.whip[0]) - Math.PI) < .05, 'whip echo cracks behind you: ' + mech.whip.join(' / '));
  ok(mech.ping.first.length === 2 && mech.ping.second.length === 2 && !mech.ping.second.some(z => mech.ping.first.includes(z)), 'ping echo strikes different printers');
  ok(mech.badges.join() === '6,7,8', 'ID badges at weapon level 5 with Dual Monitor 0/3/5: ' + mech.badges.join('/'));
  ok(mech.reach[0] < mech.reach[1] && mech.reach[1] >= 120, 'Zoom Lens widens the RAM pickup radius: ' + mech.reach.join(' -> ') + ' px');
  ok(mech.pdef.dual && !mech.pdef.magnet && /pickup radius/.test(mech.pdef.area), 'Badge Reel replaced by Dual Monitor, Zoom Lens describes the pickup bonus: ' + mech.pdef.stats.join(' | '));

  // ---- field manual
  await L.click('#btnManual'); await L.waitForTimeout(200);
  for (const tab of await L.$$('#manTabs button')){ if ((await tab.textContent()).toUpperCase().includes('PATCH') || (await tab.textContent()).toUpperCase().includes('POWER')) await tab.click(); }
  await L.waitForTimeout(200); const man = await L.textContent('#manual');
  ok(man.includes('Dual Monitor') && !man.includes('Badge Reel'), 'field manual lists Dual Monitor, no Badge Reel');

  // ---- multiplayer: the client renders the host's extra badges (patches come with the snapshot)
  const H = await pg(); await H.click('#btnHost'); await H.waitForTimeout(400);
  const A = await pg(); await A.fill('#codeIn', await H.evaluate('roomCode')); await A.click('#btnJoin'); await A.waitForTimeout(400);
  await H.click('#btnStartShift'); await H.waitForTimeout(800);
  await H.evaluate(`me.weapons.push({ id: 'badge', lvl: 5, t: 0, ang: 0 }); me.pass.dual = 5;`); await H.waitForTimeout(600);
  const cb = await A.evaluate(`(() => { const h = players.find(p => p.id === hostId); const w = h && h.weapons.find(w => w.id === 'badge'); return w ? badgeN(h, w) : -1; })()`);
  ok(cb === 8, 'client sees 8 badges for the host (badge L5 + Dual Monitor 5): ' + cb);
  await H.close(); await A.close();

  // ---- real solo run with Dual Monitor: stored with the loadout, no integrity flag
  const P = await pg(); await P.fill('#nameIn', 'Carol'); await P.click('#btnSolo'); await P.click('#charSel button >> nth=0'); await P.waitForTimeout(400);
  await P.evaluate(`me.pass.dual = 2`);
  for (let i = 0; i < 80 && await P.evaluate('t < 12 || cardsOpen()'); i++){ await P.evaluate(`me.hp = me.maxhp; if (cardsOpen()) document.querySelector('#cards button').click()`); await P.waitForTimeout(250); }
  await P.evaluate(`me.iframe = 0; hurtPlayer(me, 1e6)`);
  let v = ''; for (let i = 0; i < 40 && !/pts|INTEGRITY|Not ranked/.test(v); i++){ await P.waitForTimeout(150); v = await P.textContent('#deadRank'); }
  hs = await hsApi(); const e = hs.solo[0] || { players: [{}] };
  ok(v.includes('#1 in SOLO') && (e.players[0].p || []).some(([id, l]) => id === 'dual' && l === 2), 'season 3 run stored with Dual Monitor in the loadout: ' + JSON.stringify(e.players[0].p));
  // hall of fame: archived Badge Reel chip still has a readable name
  await P.click('#dead .hsbtn'); await P.waitForTimeout(400); await P.selectOption('#hsSeason', '1'); await P.waitForTimeout(200);
  const chips = await P.$$eval('#hsTable .chip', els => els.map(e => e.title));
  ok(chips.some(t => t.startsWith('Badge Reel (retired')), 'season 2 archive shows the retired Badge Reel chip: ' + chips.join(', '));
  ok(!/INTEGRITY FAIL/.test(log), 'no integrity failures: ' + ((log.match(/INTEGRITY FAIL[^\n]*/g) || []).join(' | ') || 'none'));
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  await b.close(); await stopSrv(srv); fs.rmSync(ROOT + '/data', { recursive: true, force: true });
})();
