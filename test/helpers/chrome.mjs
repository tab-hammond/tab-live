// A disposable headless Chrome with a profile of its own, and a small client to look inside its pages.
// Set CHROME_PATH when Chrome is somewhere else.
import fs from 'node:fs';
import path from 'node:path';
import { CDP, fetchJson } from '../../lib/cdp.js';
import { removeDir, run, stop, tempDir, until } from './tab-live.mjs';

const CHROME = process.env.CHROME_PATH || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');

export async function connectTo(port) {
  const cdp = new CDP((await fetchJson(`http://127.0.0.1:${port}/json/version`)).webSocketDebuggerUrl);
  await cdp.connect();
  return {
    cdp,
    pages: async () => (await cdp.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'page'),
    page: async (targetId) => {
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
      const s = (method, params) => cdp.send(method, params, sessionId);
      const ev = async (expression) => {
        const r = await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      };
      return { targetId, sessionId, s, ev };
    },
  };
}

export async function startChrome(...args) {
  const dir = tempDir();
  const proc = run(CHROME, ['--headless=new', '--window-size=1280,800', '--remote-debugging-port=0', `--user-data-dir=${dir}`,
    '--no-first-run', '--no-default-browser-check', '--password-store=basic', '--use-mock-keychain', '--mute-audio', ...args, 'about:blank'], { stdio: 'ignore' });
  const port = +(await until('Chrome', () => fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8'), 15000)).split('\n')[0];
  return { port, ...await connectTo(port), stop: async () => { await stop(proc); await removeDir(dir); } };
}
