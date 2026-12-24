// Who gets in: the Origin of a socket, wrong codes, and where the access code ends up.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { startChrome } from './helpers/chrome.mjs';
import { ask, openSocket } from './helpers/requests.mjs';
import { startTabLive, until } from './helpers/tab-live.mjs';

const times = async (n, send) => { for (let i = 0; i < n; i++) await send(); };

describe('the Origin of a socket', () => {
  let live;
  before(async () => { live = await startTabLive(); });
  after(() => live.stop());

  it('is accepted when it is Tab Live\'s own page, by address or by name', async () => {
    const { port, token: code } = live;
    const byAddress = await openSocket({ port, code, headers: { origin: `http://127.0.0.1:${port}` } });
    const byName = await openSocket({ port, code, host: `localhost:${port}`, headers: { origin: `http://localhost:${port}` } });
    assert.deepEqual([byAddress, byName], [101, 101]);
  });
  it('is not needed, as a script sends none', async () => {
    const status = await openSocket({ port: live.port, code: live.token });
    assert.equal(status, 101);
  });
  it('is refused when it is another page, even with the right code', async () => {
    const origins = ['https://evil.example', `http://127.0.0.1:${live.port + 1}`, `http://localhost:${live.port}`, 'null'];
    const statuses = [];
    for (const origin of origins) statuses.push([origin, await openSocket({ port: live.port, code: live.token, headers: { origin } })]);
    assert.deepEqual(statuses, origins.map((origin) => [origin, 401]));
  });
  it('is not checked with allowAnyHost, for a proxy that changes the Host', async () => {
    const any = await startTabLive({ allowAnyHost: true });
    const status = await openSocket({ port: any.port, code: any.token, headers: { origin: 'https://live.example' } });
    assert.equal(status, 101);
    await any.stop();
  });
});

describe('wrong codes', () => {
  let live;
  before(async () => { live = await startTabLive(); });
  after(() => live.stop());

  it('are not counted when another page sends them, so it cannot lock this device out', async () => {
    const { port, token: code } = live;
    await times(6, () => openSocket({ port, code: 'wrong', headers: { origin: 'https://evil.example' } }));
    assert.equal(await ask({ port, code }), 200);
  });
  // The page retries its socket by itself: when a retry counted as a wrong code, the two seconds never ended.
  it('lock the device out for two seconds after five, however often its page retries with the right one', async () => {
    const { port, token: code } = live;
    await times(5, () => openSocket({ port, code: 'wrong' }));
    assert.equal(await ask({ port, code }), 429);
    await times(4, () => openSocket({ port, code }));
    await until('let in again', async () => (await ask({ port, code })) === 200, 3000);
  });
});

describe('the access code in the address', () => {
  let live, chrome;
  before(async () => { live = await startTabLive(); chrome = await startChrome(); });
  after(async () => { await chrome.stop(); await live.stop(); });

  // Every page of this Chrome shares its storage, as the pages of a real one do. `safari` adds the property that
  // tells Safari on an iPhone from the rest.
  async function open(url, { safari = false } = {}) {
    const page = await chrome.page((await chrome.cdp.send('Target.createTarget', { url: 'about:blank' })).targetId);
    await page.s('Page.enable');
    if (safari) await page.s('Page.addScriptToEvaluateOnNewDocument', { source: 'navigator.standalone = false' });
    await page.s('Page.navigate', { url });
    await until('the page', () => page.ev(`document.readyState === 'complete' && document.getElementById('login').hidden !== document.getElementById('app').hidden`));
    return page;
  }
  const inside = (page) => until('inside', () => page.ev(`!document.getElementById('app').hidden`));
  const type = async (page) => { await page.ev(`tokenInput.value = '${live.token}'; loginForm.requestSubmit()`); await inside(page); };

  it('is not left there after typing it, and that browser does not ask again', async () => {
    const first = await open(live.url); await type(first);
    const second = await open(live.url); await inside(second);
    assert.deepEqual([await first.ev('location.href'), await second.ev('location.href')], [live.url, live.url]);
    await second.ev('localStorage.clear()');
  });
  it('is taken out of a link that brings it', async () => {
    const page = await open(`${live.url}#token=${live.token}`); await inside(page);
    assert.equal(await page.ev('location.href'), live.url);
    await page.ev('localStorage.clear()');
  });
  it('stays there in Safari on an iPhone, where a Home Screen app starts with nothing stored', async () => {
    const withCode = `${live.url}#token=${live.token}`;
    const typed = await open(live.url, { safari: true }); await type(typed);
    const linked = await open(withCode, { safari: true }); await inside(linked);
    assert.deepEqual([await typed.ev('location.href'), await linked.ev('location.href')], [withCode, withCode]);
  });
});
