// Compare the latest official stable release with the base of this Chinese edition.
// Download Git objects only. Never check out or execute code from the candidate.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(join(root, file), 'utf8');
const base = JSON.parse(read('wled00/data/zh-cn.json'));
const output = join(root, 'build_output', 'upstream-check');
const remote = 'https://github.com/wled/WLED.git';
const stable = /^\d+\.\d+\.\d+$/;
if (!stable.test(base.upstream) || !/^[a-f0-9]{40}$/.test(base.commit)) throw Error('Invalid base metadata');

// Run Git with explicit arguments. A merge conflict is a reportable result.
function git(args, allowed = [0]) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 24 * 1024 * 1024 });
  if (!allowed.includes(result.status)) throw Error(result.stderr || 'Git operation failed');
  return result.stdout.replace(/\r\n/g, '\n').trimEnd();
}

// Classify upstream release binaries by device suffix, independent of the version.
function variants(names, version) {
  const prefix = `WLED_${version}_`;
  return names.filter(name => name.startsWith(prefix) && /\.bin(?:\.gz)?$/.test(name))
    .map(name => name.slice(prefix.length)).sort();
}

// Only use a published stable tag and ordinary filenames returned by the official project.
async function latest() {
  const response = await fetch('https://api.github.com/repos/wled/WLED/releases/latest', {
    headers: { 'User-Agent': 'WLED-ZH-CN-upstream-check' }, signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw Error('Cannot read official releases, HTTP ' + response.status);
  const release = await response.json();
  if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)) throw Error('Expected a stable tag');
  const version = release.tag_name.slice(1);
  const names = release.assets.map(a => a.name).filter(n => /^WLED_[A-Za-z0-9_.+-]+\.bin(?:\.gz)?$/.test(n)).sort();
  if (!variants(names, version).length) throw Error('Release assets not ready');
  return { version, names };
}

// Extract human-facing labels from WLED effect metadata without evaluating the firmware source.
function labels(commit) {
  const fx = git(['show', commit + ':wled00/FX.cpp']);
  const pal = git(['show', commit + ':wled00/FX_fcn.cpp']);
  const names = new Set(JSON.parse(pal.match(/JSON_palette_names\[\].*?R"=====\(([\s\S]*?)\)====="/)[1]));
  const parameters = new Set();
  for (const [, spec] of fx.matchAll(/_data_FX_\w+\[\].*?=\s*"([^"]+)"/g)) {
    const [name, fields = ''] = spec.split('@');
    names.add(name);
    for (const part of fields.split(';').slice(0, 3)) {
      for (const field of part.split(',')) if (/[a-z]/i.test(field)) parameters.add(field.trim());
    }
  }
  if (names.size < 150 || parameters.size < 80) throw Error('Review upstream label format');
  return { names, parameters };
}

// Save an evidence file even when the candidate cannot merge cleanly.
const { version, names } = await latest();
const tag = 'v' + version;
git(['fetch', '--no-tags', '--no-recurse-submodules', remote, 'refs/tags/' + tag]);
const target = git(['rev-parse', 'FETCH_HEAD^{commit}']);
if (version === base.upstream && target !== base.commit) throw Error('Official tag moved. Check the pinned SHA.');
git(['cat-file', '-e', base.commit + '^{commit}']);
const changed = git(['diff', '--name-status', base.commit, target]);
const patch = git(['diff', '--no-ext-diff', '--no-textconv', '--unified=0', base.commit, target,
  '--', 'wled00/data', 'wled00/wled_server.cpp', 'wled00/set.cpp', 'wled00/FX.cpp', 'wled00/FX_fcn.cpp', 'usermods/audioreactive']);
const additions = patch.split('\n').filter(line => line.startsWith('+++ ') || line.startsWith('@@') ||
  (/^\+[^+]/.test(line) && /[a-z]{3}/i.test(line) && /["'`<>]/.test(line) && !/^\+\s*\/\//.test(line)));
const [tree, ...conflicts] = git(['merge-tree', '--write-tree', '--name-only', '--no-messages',
  '--merge-base=' + base.commit, 'HEAD', target], [0, 1]).split('\n');
const existing = variants(read('.github/zh-cn-assets.txt').trim().split(/\r?\n/), base.upstream);
const next = variants(names, version);
const dict = read('wled00/data/zh-cn.js');
const translations = key => JSON.parse(dict.match(new RegExp('const ' + key + ' = (\\{[\\s\\S]*?\\n\\});'))[1]);
let coverage = {};
try {
  const { names: modes, parameters } = labels(target);
  const knownNames = translations('zhNames'), knownParams = translations('zhParameters');
  coverage.missingLabels = [...modes].filter(n => !Object.hasOwn(knownNames, n));
  coverage.missingParameters = [...parameters].filter(p => !Object.hasOwn(knownParams, p));
} catch {
  coverage.manualReview = 'Metadata format changed. Check FX.cpp and FX_fcn.cpp manually.';
}
const report = {
  current: base.upstream + '-zh.' + base.revision, official: version, baseCommit: base.commit, target,
  newRelease: target !== base.commit, changedFiles: changed ? changed.split('\n').length : 0,
  addedBinaries: next.filter(n => !existing.includes(n)), removedBinaries: existing.filter(n => !next.includes(n)),
  ...coverage, conflicts: conflicts.filter(Boolean), candidateTree: tree,
  review: 'Review new UI strings and changes to workflows, dependencies and OTA before merging.'
};
mkdirSync(output, { recursive: true });
for (const [file, content] of Object.entries({
  'summary.json': JSON.stringify(report, null, 2), 'files.txt': changed,
  'ui-review.txt': additions.join('\n'), 'ui.patch': patch, 'assets.txt': names.join('\n')
})) writeFileSync(join(output, file), content + '\n');
console.log(JSON.stringify(report, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const counts = [
    `## WLED ${report.current} → ${version}`,
    report.newRelease ? '发现新的官方稳定版，需要人工复核。' : '上游基线与最新官方稳定版一致。',
    `变更 ${report.changedFiles} 个文件，合并冲突 ${report.conflicts.length} 个。`,
    `固件文件新增 ${report.addedBinaries.length} 个，移除 ${report.removedBinaries.length} 个。`,
    coverage.manualReview || `待翻译名称 ${report.missingLabels.length} 个，参数 ${report.missingParameters.length} 个。`,
    '请下载检查报告查看界面差异。此次检查未修改分支、发布固件或连接设备。'
  ];
  writeFileSync(process.env.GITHUB_STEP_SUMMARY, counts.join('\n\n') + '\n', { flag: 'a' });
}
