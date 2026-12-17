const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildLaunchPlan } = require('../src/browser/ix-launch-plan');

test('ix launch plan maps hideDebugPanel to protected-hidedebugpanel', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hs-browser-launch-plan-'));
  const hidden = await buildLaunchPlan({
    chrome: process.execPath,
    profileId: 'devtools-hidden',
    profileDir: path.join(dir, 'hidden'),
    fingerprint: { privacy: { hideDebugPanel: true } },
    baseArgs: [],
    urls: [],
    remoteDebuggingPort: 'off',
  });
  assert.ok(hidden.args.includes('--protected-hidedebugpanel=1'));

  const allowed = await buildLaunchPlan({
    chrome: process.execPath,
    profileId: 'devtools-allowed',
    profileDir: path.join(dir, 'allowed'),
    fingerprint: { privacy: { hideDebugPanel: false } },
    baseArgs: [],
    urls: [],
    remoteDebuggingPort: 'off',
  });
  assert.ok(allowed.args.includes('--protected-hidedebugpanel=0'));
});
