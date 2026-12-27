import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { networksBySignal, setupWifi } from './wifi.mjs';

const html = readFileSync('public/index.html', 'utf8');
const home = {name: '工作室 2.4G', rssi: -51, secured: true};
const guest = {name: 'Guest', rssi: -67, secured: false};

// Create a real DOM with a local-only Improv stand-in, never a physical port.
function fixture(overrides = {}) {
	const {window} = new JSDOM(html, {pretendToBeVisual: true});
	const doc = window.document;
	const $ = id => doc.getElementById(id);
	const sent = [];
	const mock = Object.assign(new EventTarget(), {
		initialize: async () => ({firmware: 'WLED'}),
		scan: async () => [guest, home],
		provision: async (...args) => sent.push(args),
		close: async () => {}
	}, overrides);
	const ui = setupWifi(doc, {
		enter: () => { $('finish').hidden = false; },
		leave: () => { $('finish').hidden = true; },
		requestPort: async () => ({open: async () => {}, close: async () => {}}),
		client: () => mock
	});
	return {$, mock, sent, ui, window};
}

test('scan results retain exact SSIDs and strongest signal without unsafe merging', () => {
	const results = networksBySignal([guest, {...home, rssi: -89}, home, {name: ''}, {name: ' '},
		{name: 'x'.repeat(33)}, {name: 'Guest ', rssi: NaN}, null, {name: 'Guest', secured: true}]);
	assert.deepEqual(results.map(r => r.name), [home.name, 'Guest', 'Guest ']);
	assert.equal(results[0].rssi, -51);
	assert.equal(results[1].secured, null);
	assert.equal(results[2].rssi, null);
});

test('Wi-Fi-only mode scans automatically, requires a click, masks and forgets the password', async () => {
	const {$, sent, window} = fixture();
	await $('wifiOnly').onclick();
	assert($('steps').hidden && $('installed').hidden);
	assert.equal($('ssid').value, '');
	assert.equal(sent.length, 0);
	assert.match($('networks').firstChild.textContent, /工作室 2.4G.*加密.*-51/);
	$('networks').firstChild.click();
	assert.equal($('ssid').value, home.name);
	await $('wifi').onclick();
	assert.equal(sent.length, 0);
	$('pwd').value = 'sample only';
	$('reveal').click();
	assert.equal($('pwd').type, 'text');
	assert.equal($('reveal').getAttribute('aria-label'), '隐藏密码');
	$('reveal').click();
	assert.equal($('pwd').type, 'password');
	assert.equal($('pwd').value, 'sample only');
	$('reveal').click();
	await $('wifi').onclick();
	assert.deepEqual(sent[0], [home.name, 'sample only', 35000]);
	assert.equal($('pwd').type, 'password');
	assert.equal($('pwd').value, '');
	assert.equal($('networks').children.length, 0);
	await $('restart').onclick();
	assert(!$('steps').hidden);
	window.close();
});

test('open networks cannot inherit passwords and untrusted SSIDs stay text', async () => {
	const {$, sent, window} = fixture({scan: async () => [home, {...guest, name: '<b>Guest</b>'}]});
	await $('wifi').onclick();
	$('networks').firstChild.click();
	$('pwd').value = 'sample only';
	$('reveal').click();
	$('networks').lastChild.click();
	assert.equal($('networks').querySelector('b'), null);
	assert.equal($('pwd').value, '');
	assert($('pwd').disabled && $('reveal').disabled);
	assert.equal($('pwd').type, 'password');
	await $('wifi').onclick();
	assert.deepEqual(sent[0].slice(0, 2), ['<b>Guest</b>', '']);
	window.close();
});

test('scan errors and empty scans allow retry or manual entry without overwriting input', async () => {
	const {$, mock, sent, window} = fixture({scan: async () => {throw Error('TIMEOUT');}});
	await $('wifi').onclick();
	assert(!$('rescan').disabled);
	assert.match($('scanStatus').textContent, /重新扫描/);
	$('ssid').value = 'Hidden SSID';
	$('pwd').value = 'sample only';
	mock.scan = async () => [];
	await $('rescan').onclick();
	assert.match($('scanStatus').textContent, /未发现/);
	mock.scan = async () => [home];
	await $('rescan').onclick();
	assert.equal($('ssid').value, 'Hidden SSID');
	assert.equal($('networks').children.length, 1);
	await $('wifi').onclick();
	assert.equal(sent[0][0], 'Hidden SSID');
	window.close();
});

test('late results after exit and unplug cannot leak into the next connection', async () => {
	const {$, mock, window} = fixture();
	await $('wifi').onclick();
	let release;
	mock.scan = () => new Promise(resolve => {release = resolve;});
	const scanning = $('rescan').onclick();
	assert($('wifi').disabled);
	await $('restart').onclick();
	release([home]);
	await scanning;
	assert.equal($('networks').children.length, 0);
	mock.scan = async () => [guest];
	await $('wifi').onclick();
	$('pwd').value = 'sample only';
	$('reveal').click();
	mock.dispatchEvent(new Event('disconnect'));
	assert.equal($('pwd').value, '');
	assert.equal($('pwd').type, 'password');
	assert($('wifiBox').hidden);
	await new Promise(resolve => setImmediate(resolve));
	assert(!$('wifi').disabled && !$('restart').disabled);
	window.close();
});

test('reject a non-WLED port before requesting any networks', async () => {
	const {$, window} = fixture({initialize: async () => ({firmware: 'Other'}), scan: () => assert.fail()});
	await $('wifi').onclick();
	assert($('wifiBox').hidden);
	assert.match($('wifiResult').textContent, /未能连接/);
	window.close();
});

// Feed actual Improv v1 packets through the same bundled SDK used by the website.
test('real SDK handles WLED scan frames and a rejected scan followed by manual provisioning', async () => {
	const bundle = await build({stdin: {resolveDir: process.cwd(), contents:
		"export {setupWifi} from './wifi.mjs'"}, target:'es2022', platform:'browser', format:'esm', bundle:true, write:false});
	const site = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
	for (const supported of [true, false]) {
		const {window} = new JSDOM(html);
		const $ = id => window.document.getElementById(id);
		const commands = [];
		let reader;
		// WLED sends separate responses terminated by a zero-string result.
		function packet(type, data) {
			const bytes = [73,77,80,82,79,86,1,type,data.length,...data];
			reader.enqueue(Uint8Array.from([...bytes, bytes.reduce((a,b) => a + b, 0) & 255, 10]));
		}
		function reply(cmd, strings) {
			const data = strings.flatMap(s => {
				const bytes = new TextEncoder().encode(s);
				return [bytes.length, ...bytes];
			});
			packet(4, [cmd, data.length, ...data]);
		}
		const port = {
			open: async () => {}, close: async () => {},
			readable: new ReadableStream({start(c) {reader = c;}}),
			writable: new WritableStream({write(bytes) {
				const command = bytes[9];
				commands.push(command);
				if (command === 2) packet(1, [2]);
				if (command === 3) reply(3, ['WLED','16.1.0','esp8266','Sample']);
				if (command === 4) {
					if (supported) {
						reply(4, [home.name,'-54','YES']);
						reply(4, ['Guest','-60','NO']);
						reply(4, []);
					} else packet(2, [2]);
				}
				if (command === 1) {
					packet(2, [0]);
					reply(1, ['http://192.168.4.1']);
				}
			}})
		};
		const ui = site.setupWifi(window.document, {enter() {}, leave() {}, requestPort: async () => port});
		ui.begin();
		await $('wifi').onclick();
		assert.deepEqual(commands, [2,3,4]);
		if (supported) {
			assert.equal($('networks').children.length, 2);
			$('networks').firstChild.click();
			assert.equal($('ssid').value, home.name);
		} else {
			assert.match($('scanStatus').textContent, /不支持/);
			assert(!$('ssid').disabled);
			$('ssid').value = 'Manual';
		}
		$('pwd').value = 'fake data';
		await $('wifi').onclick();
		assert.deepEqual(commands, [2,3,4,1]);
		assert(!$('lamp').hidden);
		window.close();
	}
});
