import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { boards, families, fileName, flashPlan } from './boards.mjs';
import { descriptor, identify } from './identify.mjs';
import { install, matches, prepare, layoutChanged, localDeviceLink, requireHardware } from './flash.mjs';

const read = path => readFileSync(join('public', path));
const catalog = JSON.parse(read('catalog.json'));
const version = catalog.releases[0].version;
const request = async url => new Response(read(url));
const first = boards[0];

test('form controls and inline SVG symbols have distinct IDs in the deployed HTML', () => {
	const html = read('index.html').toString();
	const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
	assert.equal(ids.length, new Set(ids).size);
	for (const symbol of html.matchAll(/<use href="#([^"]+)"/g)) assert.ok(ids.includes(symbol[1]));
	const buttons = [...html.matchAll(/<button\b[^>]*\bid="([^"]+)"/g)].map(m => m[1]);
	for (const id of ['wifi', 'copy', 'write', 'connect']) assert.ok(buttons.includes(id), id);
	for (const [, id] of readFileSync('app.mjs', 'utf8').matchAll(/\$\('([^']+)'\)/g))
		assert.ok(ids.includes(id), 'Missing element ' + id);
});

test('the bundled esptool can load every required RAM stub without a CDN', async () => {
	const bundle = await build({
		stdin: {resolveDir: process.cwd(), contents: "export {getStubJsonByChipName} from 'esptool-js'"},
		platform: 'browser', format: 'esm', target: 'es2022', bundle: true, write: false
	});
	const mod = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
	for (const family of families) {
		const stub = await mod.getStubJsonByChipName(family, 0);
		assert.ok(stub.decodedText.length > 0 && stub.decodedData.length > 0);
	}
});

// The fake loader records flash operations. No test requires an actual USB device.
function fake(board, record) {
	return {chip: {CHIP_NAME: board.family}, IS_STUB: true,
		detectFlashSize: async () => board.mb + 'MB', canVerifyWrittenFlashMd5: () => true,
		eraseFlash: async () => record.push('erase'),
		writeFlash: async o => {
			assert.equal(o.eraseAll, false);
			assert.deepEqual([o.flashMode, o.flashFreq, o.flashSize], ['keep', 'keep', 'keep']);
			o.fileArray.forEach(({data, address}, i) => {
				record.push(address);
				o.reportProgress(i, data.length, data.length);
			});
		}};
}

test('29 distinct profiles cover every application exactly once', () => {
	assert.deepEqual(families.map(f => boards.filter(b => b.family === f).length), [6, 2, 1, 10, 10]);
	assert.equal(new Set(boards.map(b => b.id)).size, 29);
	for (const release of catalog.releases) {
		const manifest = read('firmware/' + release.version + '/SHA256SUMS.txt').toString()
			.trim().split(/\r?\n/).map(s => s.split('  ')[1]).filter(f => f.endsWith('.bin'));
		assert.deepEqual(boards.map(b => fileName(release.version, b)).sort(), manifest.sort());
	}
});

test('default mode has a single connection path without a model picker', () => {
	const html = read('index.html').toString();
	assert.match(html, /id="automatic" aria-pressed="true"/);
	assert.match(html, /id="manualFields" hidden/);
	assert.match(html, /id="manualSummary" hidden/);
	assert.match(html, /连接并识别/);
});

test('all shipped WLED application descriptors identify the exact edition by hardware type', async () => {
	for (const b of boards) {
		const app = read('firmware/' + version + '/' + fileName(version, b));
		const offset = b.boot.length ? 0x120 : 0x1018;
		const meta = app.subarray(offset, offset + 112);
		assert.equal(descriptor(meta), b, b.id);
		const table = b.boot.length ? read('boot/' + b.boot[1][1]) : null;
		const loader = {chip: {}, readFlash: async (address, length) => {
			assert.equal(length, 112);
			return address === b.offset + offset ? meta : new Uint8Array(112).fill(255);
		}};
		const result = await identify(loader, b.family, b.mb, table, catalog);
		assert.equal(result.board, b, b.id);
		const corrupted = Uint8Array.from(meta);
		corrupted[104] ^= 1;
		assert.equal(descriptor(corrupted), undefined);
	}
});

test('blank hardware picks a standard build without auto-selecting special hardware', async () => {
	for (const [chip, mb, cap, id] of [
		['ESP32', 4, 0, 'ESP32'], ['ESP32-C3', 4, 0, 'ESP32-C3'], ['ESP32-S2', 4, 0, 'ESP32-S2'],
		['ESP32-S3', 4, 2, 'ESP32-S3_4M_qspi'], ['ESP32-S3', 8, 0, 'ESP32-S3_8MB_none'],
		['ESP32-S3', 8, 1, 'ESP32-S3_8MB_opi'], ['ESP32-S3', 8, 2, 'ESP32-S3_8MB_qspi'],
		['ESP32-S3', 16, 1, 'ESP32-S3_16MB_opi'], ['ESP32-S3', 32, 0, undefined],
		['ESP8266', 1, 0, 'ESP01'], ['ESP8266', 2, 0, 'ESP02'], ['ESP8266', 4, 0, 'ESP8266'],
		['ESP32-C6', 4, 0, undefined]
	]) {
		const loader = {chip: {getPsramCap: async () => cap}, readFlash: async () => new Uint8Array(112).fill(255)};
		const result = await identify(loader, chip, mb, new Uint8Array(4096).fill(255), catalog);
		assert.equal(result.board?.id, id);
	}
});

test('conflicting OTA hints require a choice and unfamiliar layouts do not guide reads', async () => {
	const table = read('boot/part-4MB_1MB_FS.bin');
	const loader = {chip: {}, readFlash: async addr => {
		const b = addr < 0x20000 ? boards[0] : boards[1];
		return read('firmware/' + version + '/' + fileName(version, b)).slice(288, 400);
	}};
	assert.equal((await identify(loader, 'ESP32', 4, table, catalog)).board, undefined);
	loader.readFlash = () => assert.fail('must not read a location from an unrecognized table');
	const unknown = new Uint8Array(4096);
	assert.equal((await identify(loader, 'ESP32', 4, unknown, catalog)).board, first);
});

for (const board of boards) test(board.id + ' checks every component and uses the correct offsets', async () => {
	for (const release of catalog.releases) {
		const files = await prepare(catalog, release.version, board, request);
		const offsets = board.family === 'ESP8266' ? [0] :
			[['ESP32', 'ESP32-S2'].includes(board.family) ? 4096 : 0, 32768, 57344, 65536];
		const record = [], seen = [];
		const options = {confirmed: true, erase: false, table: new Uint8Array(4096).fill(255),
			progress: pct => seen.push(pct)};
		await install(fake(board, record), board, files, options);
		assert.deepEqual(record, offsets);
		assert.equal(seen.at(-1), 100);
		assert.ok(seen.every((p, i) => !i || p >= seen[i-1]));
		record.length = 0;
		await install(fake(board, record), board, files, {...options, erase: true});
		assert.deepEqual(record, ['erase', ...offsets]);
	}
});

test('special layouts are explicit and wrong families are rejected', () => {
	const hd = boards.find(b => b.id.endsWith('HD-WF2'));
	assert.equal(hd.boot[0][1], 'esp32s3-qio-8.bin');
	assert.equal(hd.boot[1][1], 'part-4MB_700k_FS.bin');
	assert.equal(boards.find(b => b.id.endsWith('WROVER')).boot[1][1], hd.boot[1][1]);
	assert.ok(matches(hd, 'ESP32-S3', 4));
	assert.ok(matches(hd, 'ESP32-S3', 8));
	assert.ok(!matches(hd, 'ESP32', 4));
	assert.ok(!matches(first, 'ESP32-S2', 4));
	assert.ok(!matches(first, 'ESP32', 8));
});

test('unknown partitions, wrong capacity and missing consent never touch flash', async () => {
	const files = await prepare(catalog, version, first, request);
	const table = new Uint8Array(4096);
	const record = [], loader = fake(first, record);
	for (const options of [{confirmed: false, erase: true}, {confirmed: true, erase: false}])
		await assert.rejects(install(loader, first, files, {...options, table}));
	loader.detectFlashSize = async () => '8MB';
	await assert.rejects(install(loader, first, files, {confirmed: true, erase: true}));
	assert.throws(() => requireHardware({...loader, secureDownloadMode: true}, first, 4));
	assert.throws(() => requireHardware({...loader, securityInfoCache: {flashCryptCnt: 1}}, first, 4));
	assert.deepEqual(record, []);
	table.set(files[1].data);
	assert.equal(layoutChanged(table, first, files), false);
});

test('a damaged image, incomplete catalog or overlapping layout aborts preparation', async () => {
	const copy = structuredClone(catalog);
	copy.releases[0].files.ESP32.address = 0;
	assert.equal(flashPlan(copy, version, first).at(-1).address, 65536);
	copy.releases[0].files.ESP32.sha256 = '0'.repeat(64);
	await assert.rejects(prepare(copy, version, first, request), /SHA-256/);
	await assert.rejects(prepare(catalog, version, first, async () => new Response('<html>error</html>')));
	copy.boot['esp32-dio-4.bin'].size = 99999;
	assert.throws(() => flashPlan(copy, version, first));
	assert.throws(() => flashPlan(catalog, '../../bad', first));
});

test('accept only local WLED addresses, including on a private 172.16/12 LAN', () => {
	for (const s of ['http://192.168.4.1', 'http://10.0.0.3/', 'http://172.31.0.5']) assert.equal(localDeviceLink(s), s);
	for (const s of ['https://example.org','javascript:alert(1)','http://192.168.1.1@evil.net','http://8.8.8.8',
		'http://10.0.0.999','http://172.32.1.1', undefined]) assert.equal(localDeviceLink(s), '');
});
