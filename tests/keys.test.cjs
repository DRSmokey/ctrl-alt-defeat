const ROOT = require('path').join(__dirname, '..');   // repo root (server.js, data/)
// Level-up cards via keyboard: 1/2/3 (number row + numpad), solo, host and client
const { chromium } = require('playwright-core'); const { spawn } = require('child_process'); const fs = require('fs');
const PORT = 18290, U = 'http://127.0.0.1:' + PORT;
const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
(async () => {
  const srv = spawn('node', ['server.js', PORT], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, RATE_SCALE: '0' } }); await new Promise(r => setTimeout(r, 500));
  const b = await chromium.launch({ executablePath: process.env.CHROME }); const errs = [];
  const pg = async () => { const p = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage(); p.on('pageerror', e => errs.push(e.message)); await p.goto(U); await p.waitForTimeout(300); return p; };
  const lvlOf = `(c => c.kind === 'w' ? ((me.weapons.find(w => w.id === c.id) || {}).lvl || 0) : (me.pass[c.id] || 0))`;
  const waitCards = (p, open) => p.waitForFunction(`cardsOpen() === ${open}`, null, { timeout: 5000 }).then(() => true, () => false);
  const levelUp = async p => { await p.evaluate(`me.hp = me.maxhp; me.iframe = 60; gainXp(me, teamNext() - teamXp)`); return waitCards(p, true); };

  const P = await pg(); await P.click('#btnSolo'); await P.click('#charSel button >> nth=0'); await P.waitForTimeout(400);
  await P.evaluate('me.iframe = 60'); await P.keyboard.press('1'); ok(await P.evaluate('state === "playing" && !cardsOpen()'), 'number keys do nothing without cards');
  for (const [key, n] of [['Digit1', 0], ['Digit2', 1], ['Digit3', 2], ['Numpad2', 1]]){
    const opened = await levelUp(P);
    if (n === 0){ ok((await P.$$eval('#cards .num', e => e.map(x => x.textContent).join())) === '1,2,3', 'cards show their number'); await P.screenshot({ path: ROOT + '/tests/screenshots/k-cards.png' }); }
    const c = await P.evaluate(`window.__c = me.offered[${n}]; window.__all = me.offered.map(${lvlOf}); __c`);
    await P.keyboard.press(key); const closed = await waitCards(P, false);
    const after = await P.evaluate(lvlOf + '(__c)');
    ok(opened && closed && after === c.lvl && await P.evaluate('me.pending') === 0, `${key} picks card ${n + 1} (${c.id} -> level ${after})`);
  }
  await levelUp(P); await P.keyboard.press('Digit4'); await P.keyboard.press('Control+Digit1'); ok(await P.evaluate('cardsOpen()'), '4 and Ctrl+1 pick nothing'); await P.keyboard.press('Digit1'); await waitCards(P, false);
  // two level-ups in a row, key held down: only the first card set is answered
  await P.evaluate(`gainXp(me, teamNext() - teamXp); gainXp(me, teamNext() - teamXp)`); await waitCards(P, true);
  await P.keyboard.down('Digit1'); for (let i = 0; i < 8; i++){ await P.waitForTimeout(60); await P.keyboard.down('Digit1'); }
  ok(await P.evaluate('cardsOpen() && me.pending === 1'), 'holding the key does not pick the next card set too'); await P.keyboard.up('Digit1');
  await P.keyboard.press('Digit1'); ok(await waitCards(P, false), 'pressing again picks the second one');

  const H = await pg(); await H.click('#btnHost'); await H.waitForTimeout(400);
  const A = await pg(); await A.fill('#codeIn', await H.evaluate('roomCode')); await A.click('#btnJoin'); await A.waitForTimeout(400);
  await H.click('#btnStartShift'); await H.waitForTimeout(800);
  await H.evaluate('for (const p of players) p.iframe = 60'); await levelUp(H); await waitCards(A, true);
  const cc = await H.evaluate('players.find(p => p !== me).offered[2]');
  await A.keyboard.press('Digit3'); await A.waitForTimeout(400);
  const got = await H.evaluate(`(c => { const q = players.find(p => p !== me); return c.kind === 'w' ? (q.weapons.find(w => w.id === c.id) || {}).lvl : q.pass[c.id]; })(${JSON.stringify(cc)})`);
  ok(got === cc.lvl && await H.evaluate('cardsOpen() && st === 1'), `client picks with 3 (${cc.id}), host still choosing`);
  await H.keyboard.press('Digit2'); await H.waitForTimeout(400); ok(await H.evaluate('st === 0 && !cardsOpen()'), 'host picks with 2, shift continues');
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  await b.close(); srv.kill(); fs.rmSync(ROOT + '/data', { recursive: true, force: true });
})();
