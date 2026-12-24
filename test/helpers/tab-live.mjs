// Starts Tab Live from this folder on a free port, with its config, token and logs in a temporary folder.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('../../server.js', import.meta.url));
const running = new Set();
process.on('exit', () => { for (const p of running) p.kill('SIGKILL'); });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(1));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(what, fn, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch {}
    await sleep(50);
  }
  throw new Error(`timeout: ${what}`);
}

export function run(command, args, options) {
  const p = spawn(command, args, options);
  running.add(p); p.once('exit', () => running.delete(p));
  return p;
}
export async function stop(p, signal = 'SIGTERM') {
  if (p.exitCode !== null || p.signalCode !== null) return;
  const gone = new Promise((r) => p.once('exit', r));
  p.kill(signal); await gone;
}

export const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tab-live-test-'));
// Again until it is gone: Chrome's own processes write in it for a moment after Chrome ends.
export const removeDir = (dir) => until(`${dir} removed`, () => { fs.rmSync(dir, { recursive: true, force: true }); return true; });
export const freePort = () => new Promise((ok) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});

// `config` is what config.json holds. Without a cdpUrl, Tab Live runs with no browser behind it.
export async function startTabLive(config = {}) {
  const dir = tempDir(), port = await freePort(), log = path.join(dir, 'server.log');
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ port, cdpUrl: 'http://127.0.0.1:1', logDir: dir, desktopDir: dir, ...config }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('TAB_LIVE_')));
  const proc = run(process.execPath, [SERVER], { env: { ...env, TAB_LIVE_CONFIG_DIR: dir }, stdio: ['ignore', fs.openSync(log, 'a'), 'inherit'] });
  await until('Tab Live', async () => (await fetch(`http://127.0.0.1:${port}/healthz`)).ok);
  const token = fs.readFileSync(path.join(dir, 'token'), 'utf8').trim();
  return {
    port, token, url: `http://127.0.0.1:${port}/`,
    takeover: async () => (await fetch(`http://127.0.0.1:${port}/api/takeover`, { headers: { Authorization: `Bearer ${token}` } })).json(),
    errors: () => fs.readFileSync(log, 'utf8').split('\n').filter((l) => /uncaught|unhandled/.test(l)),
    stop: async (signal) => { await stop(proc, signal); await removeDir(dir); },
  };
}
