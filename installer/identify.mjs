import { boards } from './boards.mjs';
import { matches } from './flash.mjs';

// Read the bounded WLED descriptor, not strings from arbitrary chip memory.
// See wled00/wled_metadata.h and the DJB2 sanity check in wled_metadata.cpp.
export function descriptor(bytes) {
	if (bytes.length < 108) return;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (view.getUint32(0, true) !== 0x57535453 || ![1, 2].includes(view.getUint32(4, true))) return;
	const name = bytes.subarray(56, 104);
	const end = name.indexOf(0);
	if (end < 1) return;
	const id = String.fromCharCode(...name.subarray(0, end));
	let hash = 5381;
	for (let i = 0; i < end; i++) hash = (hash * 33 + name[i]) >>> 0;
	if (hash !== view.getUint32(104, true)) return;
	return boards.find(b => b.id === id);
}

// Only consult the two small application headers in a recognized WLED layout.
// A table from another product must never decide which regions to read.
async function knownSlots(table, catalog, options) {
	if (options[0].family === 'ESP8266') return [0x1018];
	if (table.length < 3072 || table.every(b => b === 255)) return [];
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', table.slice(0, 3072)));
	const hash = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
	if (!options.some(b => catalog.boot[b.boot[1][1]].sha256 === hash)) return [];
	const slots = [], view = new DataView(table.buffer, table.byteOffset, table.byteLength);
	for (let i = 0; i < 3072 && view.getUint16(i, true) === 0x50aa; i += 32) {
		if (table[i + 2] === 0 && [16, 17].includes(table[i + 3]))
			slots.push(view.getUint32(i + 4, true) + 0x120);
	}
	return slots;
}

// Return a recommendation, never authorization to write. Conflicting OTA slots
// or unrecognized specialist boards require an explicit selection.
export async function identify(loader, family, mb, table, catalog) {
	const options = boards.filter(b => matches(b, family, mb));
	if (!options.length) return {};
	const hints = new Set();
	for (const offset of await knownSlots(table, catalog, options)) {
		const b = descriptor(await loader.readFlash(offset, 112));
		if (b) hints.add(b);
	}
	if (hints.size) {
		const [board] = hints;
		if (hints.size === 1 && options.includes(board))
			return {board, reason: '设备上已有 WLED 型号标记，已匹配相同版本类型。'};
		return {reason: '设备上的固件标记不一致或与硬件不匹配，请核对后选择。'};
	}
	if (family === 'ESP32-S3' && mb === 32)
		return {reason: '此容量只有微雪 HUB75 专用固件。请先确认使用的是微雪 ESP32-S3-RGB-Matrix。'};

	let id, reason = '已按芯片和闪存容量推荐通用版。';
	if (family === 'ESP32') {
		id = 'ESP32';
		reason += '带网口、WROVER 模组或 HUB75 矩阵屏请改选专用版。';
	} else if (family === 'ESP8266') {
		id = ({1: 'ESP01', 2: 'ESP02', 4: 'ESP8266'})[mb];
	} else if (family === 'ESP32-S3') {
		// The esptool-js S3 target reports 1 for embedded 8 MB PSRAM and 2 for 2 MB.
		const cap = await loader.chip.getPsramCap?.(loader);
		if (mb === 8 && (cap === 1 || cap === 2)) {
			id = cap === 1 ? 'ESP32-S3_8MB_opi' : 'ESP32-S3_8MB_qspi';
			reason = `检测到 ${cap === 1 ? '8 MB 八线' : '2 MB 四线'}内置 PSRAM，已推荐对应固件。`;
		} else if (mb === 4 && cap === 1) {
			return {reason: '检测到 4 MB 闪存和八线 PSRAM，没有确定匹配的通用版。请核对设备资料。'};
		} else {
			id = ({4: 'ESP32-S3_4M_qspi', 8: 'ESP32-S3_8MB_none', 16: 'ESP32-S3_16MB_opi'})[mb];
			reason = mb === 8 ? '未确认 PSRAM 类型，默认推荐不依赖 PSRAM 的版本。' :
				mb === 16 ? '按常见 S3 配置推荐。若模组标有 WROOM-2，请改选八线闪存版。' :
				'按常见 S3 配置推荐，请确认板载内存为四线 PSRAM。';
		}
		reason += '矩阵屏请另选专用版。';
	} else {
		id = family;
	}
	return {board: options.find(b => b.id === id), reason};
}
