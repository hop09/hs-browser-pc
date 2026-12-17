const test = require('node:test');
const assert = require('node:assert/strict');
const {
  assertCookies,
  assertPermission,
  assertProfileData,
  assertProfileId,
  assertProxyConfig,
} = require('../src/utils/ipc-validation');

test('profile IDs reject path traversal and separators', () => {
  assert.equal(assertProfileId('profile_123'), 'profile_123');
  assert.throws(() => assertProfileId('../secret'), /invalid/);
  assert.throws(() => assertProfileId('a/b'), /invalid/);
  assert.throws(() => assertProfileId(''), /required/);
});

test('sharing permission only accepts read or write', () => {
  assert.equal(assertPermission(undefined), 'read');
  assert.equal(assertPermission('write'), 'write');
  assert.throws(() => assertPermission('owner'), /read or write/);
});

test('profile data rejects bad cookies and oversized names', () => {
  assert.doesNotThrow(() => assertProfileData({ name: 'Ok', cookies: [{ name: 'sid', value: 'abc' }] }));
  assert.throws(() => assertProfileData({ name: 'x'.repeat(201) }), /too long/);
  assert.throws(() => assertCookies([{ name: 'sid', value: 123 }]), /must be a string/);
});

test('proxy config requires a valid host and port when enabled', () => {
  assert.doesNotThrow(() => assertProxyConfig({ host: '127.0.0.1', port: 8080, type: 'http' }));
  assert.throws(() => assertProxyConfig({ host: '', port: 8080 }), /required/);
  assert.throws(() => assertProxyConfig({ host: '127.0.0.1', port: 70000 }), /invalid/);
  assert.throws(() => assertProxyConfig({ host: '127.0.0.1', port: 8080, type: 'gopher' }), /invalid/);
});
