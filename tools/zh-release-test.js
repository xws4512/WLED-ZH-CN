const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

test('Chinese revision matches the upstream package and release manifest', () => {
  const { upstream, commit, revision } = JSON.parse(read('wled00/data/zh-cn.json'));
  assert.equal(upstream, JSON.parse(read('package.json')).version);
  assert.match(commit, /^[a-f0-9]{40}$/);
  assert.ok(Number.isSafeInteger(revision) && revision > 0);
  const files = read('.github/zh-cn-assets.txt').trim().split(/\r?\n/);
  assert.deepEqual(files, [...new Set(files)].sort());
  assert.ok(files.every(file => file.startsWith('WLED_' + upstream + '_')));
  for (const file of files.filter(name => name.endsWith('.gz'))) assert.ok(files.includes(file.slice(0, -3)));
  const template = read('.github/platformio_release.ini.template').split(/default_envs\s*=/).at(-1);
  const targets = template.replace(/;[^\n]*/g, '').trim().split(/\s+/);
  assert.equal(new Set(targets).size, files.filter(name => name.endsWith('.bin')).length);
});

test('Update and info pages show the revision and keep the official device model for matching', () => {
  for (const page of ['index.js', 'settings_sec.htm', 'update.htm']) {
    assert.match(read('wled00/data/' + page), /-zh\.##ZH_REV##/);
  }
  assert.match(read('wled00/data/update.htm'), /_\$\{releaseVer\}_\$\{info\.release\}\.bin/);
  assert.doesNotMatch(read('wled00/data/settings_ui.htm'), /type="button" value="(Remove|Upload)"/);
});
