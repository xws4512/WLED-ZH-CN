import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, basename, resolve } from 'node:path';
import { build } from 'esbuild';
import { boards, checkImage, fileName, flashPlan, versionPattern } from './boards.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const bootDir = join(here, 'boot');
const profiles = JSON.parse(readFileSync(join(bootDir, 'profiles.json')));
const sha = b => createHash('sha256').update(b).digest('hex');

// Validate all referenced factory files against the pinned tools and WLED partition tables.
export function factory() {
	const boot = {};
	for (const [table, hash] of Object.entries(profiles.tables)) {
		const csv = readFileSync(join(here, '../tools/WLED_ESP32_' + table + '.csv'), 'utf8');
		if (sha(csv.replaceAll('\r\n', '\n')) !== hash) throw Error('Review partition changes for ' + table);
	}
	for (const [name, digest] of Object.entries(profiles.files)) {
		const bin = readFileSync(join(bootDir, name));
		if (sha(bin) !== digest) throw Error('Boot file mismatch ' + name);
		boot[name] = {size: bin.length, sha256: digest};
	}
	return boot;
}

// Look up the first OTA slot in the real partition table instead of guessing the app size.
function checkLayout(board, image) {
	if (!board.boot.length) {
		if (image.length >= board.mb * 1048576) throw Error('Image too large');
		return;
	}
	const loader = readFileSync(join(bootDir, board.boot[0][1]));
	checkImage(loader, board);
	if (!loader.subarray(2, 4).equals(image.subarray(2, 4))) throw Error('Boot mode or frequency mismatch ' + board.id);
	for (const file of [loader, image]) {
		if (sha(file.subarray(0, -32)) !== file.subarray(-32).toString('hex')) throw Error('Bad ESP32 image');
	}
	const data = readFileSync(join(bootDir, board.boot[1][1]));
	const offsets = new Map();
	for (let i = 0; i + 32 <= data.length && data.readUInt16LE(i) === 0x50aa; i += 32) {
		const start = data.readUInt32LE(i + 4), size = data.readUInt32LE(i + 8);
		if (start + size > board.mb * 1048576) throw Error('Partition exceeds flash');
		offsets.set(data[i + 2] + ':' + data[i + 3], {start, size});
	}
	const app = offsets.get('0:16'), ota = offsets.get('1:0');
	if (app?.start !== 0x10000 || app.size < image.length || ota?.start !== 0xe000 || ota.size !== 8192)
		throw Error('Incompatible partitions ' + board.id);
}

// Bind each filename to a complete verified release and a fixed hardware profile.
export function loadRelease(folder) {
	const version = basename(folder);
	if (!versionPattern.test(version)) throw Error('Expected a directory named like 16.1.0-zh.1');
	const entries = readFileSync(join(folder, 'SHA256SUMS.txt'), 'utf8').trim().split(/\r?\n/);
	const checks = new Map();
	for (const line of entries) {
		const match = /^([a-f0-9]{64})  ([\w.-]+\.bin(?:\.gz)?)$/.exec(line);
		if (!match || checks.has(match[2])) throw Error('Invalid checksum list');
		checks.set(match[2], match[1]);
	}
	if ([...checks.keys()].filter(f => f.endsWith('.bin')).length !== boards.length) throw Error('Review release target changes');
	const files = {};
	for (const board of boards) {
		const file = fileName(version, board), image = readFileSync(join(folder, file));
		if (!checks.has(file) || sha(image) !== checks.get(file)) throw Error('Invalid digest for ' + file);
		checkImage(image, board);
		checkLayout(board, image);
		files[board.id] = {size: image.length, sha256: checks.get(file)};
	}
	return {version, files};
}

// Ship the upstream notices with the bundled browser libraries and ESP-IDF boot images.
function notices() {
	const licenses = ['esptool-js/LICENSE', 'esp-flasher-stub/LICENSE-MIT', 'atob-lite/LICENSE.md',
		'pako/LICENSE', '@improv-wifi/serial-sdk/LICENSE', 'tslib/CopyrightNotice.txt', 'tslib/LICENSE.txt'];
	return 'WLED zh-CN — https://github.com/xws4512/WLED-ZH-CN\n' +
		'WLED by Christian Schwinne and contributors, EUPL-1.2 or later.\n' +
		'ESP32 bootloaders / OTA data from Espressif ESP-IDF via Tasmota Arduino-ESP32 2.0.18. Apache-2.0.\n' +
		'https://github.com/tasmota/arduino-esp32/releases/tag/2.0.18\n\n' +
		readFileSync(join(here, '../LICENSE'), 'utf8') + '\n\n' +
		licenses.map(f => f + '\n' + readFileSync(join(here, 'node_modules', f), 'utf8')).join('\n\n');
}

// Stage only the site, with immutable asset names and no credentials or user data.
async function stage(folders) {
	if (!folders.length) throw Error('Supply verified release directories, newest first');
	const out = join(here, 'public');
	const catalog = {boot: factory(), releases: []};
	for (const folder of folders) {
		try {
			const release = loadRelease(folder);
			const next = {...catalog, releases: [...catalog.releases, release]};
			for (const b of boards) flashPlan(next, release.version, b);
			const target = join(out, 'firmware', release.version);
			mkdirSync(target, {recursive: true});
			for (const name of [...boards.map(b => fileName(release.version, b)), 'SHA256SUMS.txt'])
				copyFileSync(join(folder, name), join(target, name));
			catalog.releases.push(release);
		} catch (e) {
			if (!catalog.releases.length) throw e;
			console.warn('Older version not compatible with these boot profiles:', basename(folder));
		}
	}
	mkdirSync(join(out, 'boot'), {recursive: true});
	for (const name of Object.keys(catalog.boot)) copyFileSync(join(bootDir, name), join(out, 'boot', name));
	const result = await build({
		entryPoints: [join(here, 'app.mjs')], bundle: true, platform: 'browser', format: 'esm', target: 'es2022',
		minify: true, legalComments: 'inline', write: false
	});
	const js = result.outputFiles[0].contents, css = readFileSync(join(here, 'style.css'));
	const script = 'app-' + sha(js).slice(0, 12) + '.js', style = 'style-' + sha(css).slice(0, 12) + '.css';
	writeFileSync(join(out, script), js);
	writeFileSync(join(out, style), css);
	// Embed both drawings so Windows hosts with an image/svg MIME mapping render them too.
	const drawing = file => 'data:image/svg+xml;base64,' + readFileSync(join(here, file)).toString('base64');
	writeFileSync(join(out, 'licenses.txt'), notices());
	writeFileSync(join(out, 'catalog.json'), JSON.stringify(catalog));
	writeFileSync(join(out, 'index.html'), readFileSync(join(here, 'index.html'), 'utf8')
		.replace('app.mjs', script).replace('style.css', style)
		.replaceAll('logo.svg', drawing('logo.svg')).replace('board.svg', drawing('board.svg')));
	console.log('Site ready:', catalog.releases.map(x => x.version), boards.length, 'targets');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
	await stage(process.argv.slice(2).map(f => resolve(f)));
