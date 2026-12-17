const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');

function collect(pattern, text) {
  return new Set([...text.matchAll(pattern)].map((match) => match[1]));
}

test('every preload invoke channel has a main handler', () => {
  const invokes = collect(/ipcRenderer\.invoke\(['"]([^'"]+)['"]/g, preload);
  const handlers = collect(/ipcMain\.handle\(\s*['"]([^'"]+)['"]/g, main);
  const missing = [...invokes].filter((channel) => !handlers.has(channel));
  assert.deepEqual(missing, []);
});

test('every preload listener channel is sent by main', () => {
  const listeners = collect(/ipcRenderer\.on\(['"]([^'"]+)['"]/g, preload);
  const sent = new Set([
    ...collect(/sendToRenderer\(['"]([^'"]+)['"]/g, main),
    ...collect(/webContents\.send\(['"]([^'"]+)['"]/g, main),
  ]);
  const missing = [...listeners].filter((channel) => !sent.has(channel));
  assert.deepEqual(missing, []);
});

test('main window keeps explicit Electron hardening', () => {
  assert.match(main, /nodeIntegration:\s*false/);
  assert.match(main, /contextIsolation:\s*true/);
  assert.match(main, /sandbox:\s*true/);
  assert.match(main, /webviewTag:\s*false/);
  assert.match(main, /setWindowOpenHandler/);
  assert.match(main, /will-attach-webview/);
});
