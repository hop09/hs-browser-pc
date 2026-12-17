const test = require('node:test');
const assert = require('node:assert/strict');

let ProfileSchema;
try {
  ProfileSchema = require('../src/profiles/profile-schema');
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
}

test('sharing fields survive create, merge, and sanitize rules', (t) => {
  if (!ProfileSchema) {
    t.skip('dependencies are not installed in this workspace');
    return;
  }

  const created = ProfileSchema.create({
    name: 'Share Test',
    shared_with: ['Alice', { email: 'bob@example.com', permission: 'write' }, 'alice'],
  });
  assert.deepEqual(created.sharedWith, [
    { username: 'Alice', permission: 'read' },
    { email: 'bob@example.com', username: 'bob@example.com', permission: 'write' },
  ]);

  const merged = ProfileSchema.merge(created, { notes: 'changed' });
  assert.deepEqual(merged.sharedWith, created.sharedWith);

  const cleared = ProfileSchema.merge(created, { sharedWith: [] });
  assert.deepEqual(cleared.sharedWith, []);

  const sharedBy = ProfileSchema.create({ name: 'Shared By Test', shared_by: 'owner@example.com' });
  assert.equal(sharedBy.sharedBy, 'owner@example.com');
  assert.equal(sharedBy.permission, 'read');

  const sanitized = ProfileSchema.sanitize(sharedBy, {});
  assert.deepEqual(sanitized.sharedWith, []);
  assert.equal(sanitized.sharedBy, null);
  assert.equal(sanitized.permission, null);

  assert.equal(ProfileSchema.validate({ ...created, permission: 'owner' }).valid, false);
});
