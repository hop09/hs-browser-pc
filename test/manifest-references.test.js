const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const extensionsRoot = path.join(root, 'extensions');

function collectManifestRefs(manifest) {
  const refs = [];
  const add = (value) => {
    if (typeof value === 'string' && value && !value.includes('*')) refs.push(value);
  };
  const addIconMap = (value) => {
    if (typeof value === 'string') add(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(add);
  };

  add(manifest.background?.service_worker);
  (manifest.background?.scripts || []).forEach(add);
  add(manifest.side_panel?.default_path);
  add(manifest.action?.default_popup);
  addIconMap(manifest.action?.default_icon);
  addIconMap(manifest.icons);
  for (const script of manifest.content_scripts || []) {
    (script.js || []).forEach(add);
    (script.css || []).forEach(add);
  }
  for (const resource of manifest.web_accessible_resources || []) {
    if (typeof resource === 'string') add(resource);
    else (resource.resources || []).forEach(add);
  }
  return refs;
}

test('extension manifests reference files that exist', () => {
  const missing = [];
  for (const entry of fs.readdirSync(extensionsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(extensionsRoot, entry.name);
    const manifestPath = path.join(dir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    for (const ref of collectManifestRefs(manifest)) {
      if (!fs.existsSync(path.join(dir, ref))) missing.push(`${entry.name}:${ref}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('extension HTML pages do not reference missing local scripts', () => {
  const missing = [];
  for (const entry of fs.readdirSync(extensionsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(extensionsRoot, entry.name);
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.html')) continue;
      const html = fs.readFileSync(path.join(dir, file), 'utf8');
      for (const match of html.matchAll(/<script[^>]+src=["']([^"']+)["']/g)) {
        const src = match[1];
        if (/^(https?:)?\/\//.test(src)) continue;
        if (!fs.existsSync(path.join(dir, src))) missing.push(`${entry.name}/${file}:${src}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});
