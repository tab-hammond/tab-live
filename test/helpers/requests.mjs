// Requests with a Host, an Origin and other headers of the caller's choice, which fetch and WebSocket do not allow.
// Both return the HTTP status, 101 for a socket that opened.
import http from 'node:http';

const statusOf = (options) => new Promise((ok, no) => {
  const q = http.get({ agent: false, ...options }, (r) => { r.resume(); ok(r.statusCode); });
  q.on('upgrade', (r, socket) => { socket.destroy(); ok(r.statusCode); }).on('error', no);
});

export const ask = ({ port, to = '127.0.0.1', host = `${to}:${port}`, code, headers }) =>
  statusOf({ host: to, port, path: '/api/state', headers: { host, ...(code && { authorization: `Bearer ${code}` }), ...headers } });

export const openSocket = ({ port, host = `127.0.0.1:${port}`, code, headers }) => statusOf({ host: '127.0.0.1', port, path: `/ws?t=${code}`,
  headers: { host, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGFiLWxpdmUtdGVzdC1rZQ==', ...headers } });
