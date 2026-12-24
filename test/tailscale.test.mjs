// Tab Live behind Tailscale Serve, and limited to this machine and the tailnet. Serve connects from loopback, keeps
// the Host the browser sent and writes the device's address in X-Forwarded-For: these requests do the same.
import assert from 'node:assert/strict';
import os from 'node:os';
import { after, before, describe, it } from 'node:test';
import { ask, openSocket } from './helpers/requests.mjs';
import { startTabLive } from './helpers/tab-live.mjs';

const NAME = 'box.example.ts.net'; // on 443, so a browser sends it with no port
const inTailnet = (a) => /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a);
const own = Object.values(os.networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
const outside = own.find((a) => !inTailnet(a)), tailnet = own.find(inTailnet); // this machine's addresses, on another network and on the tailnet
const from = (device) => ({ 'x-forwarded-for': device });
const times = async (n, send) => { for (let i = 0; i < n; i++) await send(i); };

describe('serveHost', () => {
  let live, port, code;
  before(async () => { live = await startTabLive({ serveHost: NAME, hosts: ['127.0.0.1', outside].filter(Boolean).join() }); ({ port, token: code } = live); });
  after(() => live.stop());

  it('lets the page and its socket in under that name, in any case', async () => {
    const page = await ask({ port, code, host: NAME });
    const socket = await openSocket({ port, code, host: NAME.toUpperCase(), headers: { origin: `https://${NAME}`, ...from('100.64.1.1') } });
    assert.deepEqual({ page, socket }, { page: 200, socket: 101 });
  });
  it('refuses any other name, even with the right code', async () => {
    const hosts = ['evil.example', `${NAME}.evil.example`, `other.${NAME}`];
    const statuses = [];
    for (const host of hosts) statuses.push([host, await ask({ port, code, host })]);
    assert.deepEqual(statuses, hosts.map((host) => [host, 421]));
  });
  it('locks out the device that guessed, right code included, and no other', async () => {
    await times(5, () => ask({ port, host: NAME, code: 'wrong', headers: from('100.64.2.1') }));
    const guesser = await ask({ port, host: NAME, code, headers: from('100.64.2.1') });
    const other = await ask({ port, host: NAME, code, headers: from('100.64.2.2') });
    const machine = await ask({ port, code });
    assert.deepEqual({ guesser, other, machine }, { guesser: 429, other: 200, machine: 200 });
  });
  it('counts the codes a device sends on the socket too', async () => {
    await times(5, () => openSocket({ port, host: NAME, code: 'wrong', headers: from('100.64.3.1') }));
    const guesser = await ask({ port, host: NAME, code, headers: from('100.64.3.1') });
    const other = await ask({ port, host: NAME, code, headers: from('100.64.3.2') });
    assert.deepEqual({ guesser, other }, { guesser: 429, other: 200 });
  });
  it('believes no address claimed by who connects from elsewhere', { skip: !outside && 'no other network here' }, async () => {
    await times(5, (i) => ask({ port, to: outside, code: 'wrong', headers: from(`100.64.4.${i}`) }));
    const status = await ask({ port, to: outside, code, headers: from('100.64.4.9') });
    assert.equal(status, 429);
  });
});

it('without serveHost, believes no claimed address and answers to no other name', async () => {
  const live = await startTabLive(), { port, token: code } = live;
  const named = await ask({ port, code, host: NAME });
  await times(5, (i) => ask({ port, code: 'wrong', headers: from(`100.64.5.${i}`) }));
  const claimed = await ask({ port, code, headers: from('100.64.5.9') });
  assert.deepEqual({ named, claimed }, { named: 421, claimed: 429 });
  await live.stop();
});

describe('tailnetOnly', () => {
  const hosts = ['127.0.0.1', '::1', outside, tailnet].filter(Boolean).join();

  it('hangs up on another network', { skip: !outside && 'no other network here' }, async () => {
    const live = await startTabLive({ hosts, tailnetOnly: true });
    await assert.rejects(ask({ port: live.port, to: outside, code: live.token }), { code: 'ECONNRESET' });
    await live.stop();
  });
  it('answers there when it is off', { skip: !outside && 'no other network here' }, async () => {
    const live = await startTabLive({ hosts });
    assert.equal(await ask({ port: live.port, to: outside, code: live.token }), 200);
    await live.stop();
  });
  it('lets in this machine, by IPv4 and IPv6, and the tailnet', async () => {
    const live = await startTabLive({ hosts, tailnetOnly: true }), statuses = [];
    const ways = ['127.0.0.1', '::1', tailnet].filter(Boolean);
    for (const to of ways) statuses.push([to, await ask({ port: live.port, to, host: `127.0.0.1:${live.port}`, code: live.token })]);
    assert.deepEqual(statuses, ways.map((to) => [to, 200]));
    await live.stop();
  });
});
