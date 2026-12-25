// Tests for the display-only Simplified Chinese translation.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Script } = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '../wled00', name), 'utf8');
const labels = read('data/zh-cn.js');

// The label tables intentionally use JSON syntax so coverage can be checked without a DOM.
function table(name) {
  const match = labels.match(new RegExp('const ' + name + ' = (\\{[\\s\\S]*?\\n\\});'));
  assert.ok(match, name);
  return JSON.parse(match[1]);
}

test('Every built-in palette and effect has a Chinese display name', () => {
  const names = table('zhNames');
  const params = table('zhParameters');
  const palettes = JSON.parse(read('FX_fcn.cpp').match(/JSON_palette_names\[\].*?R"=====\(([\s\S]*?)\)====="/)[1]);
  const effects = [...read('FX.cpp').matchAll(/_data_FX_\w+\[\].*?=\s*"([^"]+)"/g)];
  assert.ok(effects.length >= 200 && palettes.length >= 73);
  for (const label of palettes) assert.match(names[label], /\p{Script=Han}/u, label);
  for (const [, spec] of effects) {
    const [label, fields = ''] = spec.split('@');
    assert.match(names[label], /\p{Script=Han}/u, label);
    for (const group of fields.split(';').slice(0, 3)) {
      for (const value of group.split(',')) {
        const key = value.trim();
        if (/[A-Za-z]/.test(key)) assert.ok(params[key], key);
      }
    }
  }
});

test('WLED loads the Chinese label tables before the controls', () => {
  const page = read('data/index.htm');
  assert.match(page, /src="zh-cn\.js"[\s\S]+src="index\.js"/);
  assert.match(page, /暂停至重启/);
  assert.match(page, /onclick="setLor\(0\)"/);
  assert.match(page, /onclick="setLor\(1\)"/);
  assert.match(page, /onclick="setLor\(2\)"/);
});

test('Control and settings pages are UTF-8 and their scripts parse', () => {
  for (const file of fs.readdirSync(path.join(__dirname, '../wled00/data'))) {
    if (['common.js', 'index.js', 'zh-cn.js'].includes(file)) {
      new Script(read('data/' + file), { filename: file });
    }
    if (!/^(index|settings.*|welcome|update|edit|msg)\.htm$/.test(file)) continue;
    const html = read('data/' + file);
    assert.match(html, /lang="zh-CN"/, file);
    assert.match(html, /charset=['"]?utf-8/i, file);
    for (const [, js] of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
      new Script(js, { filename: file });
    }
  }
});
