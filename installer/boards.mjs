// The suffix is the stable link to a release artifact. Pinouts and PSRAM cannot
// be deduced from a serial-port identifier or a chip family alone.
export const boards = [];

// Register one application, its factory boot profile, and the matching board notes.
function board(id, family, mb, mode, title, detail, table = null) {
	const partitions = table || ({4: '4MB_1MB_FS', 8: '8MB', 16: '16MB_9MB_FS', 32: '32MB'})[mb];
	// The official HD-WF2 profile pairs an 8 MB header with a 4 MB layout.
	// See wled/WLED-WebInstaller app.js (HUB75_LAYOUTS) and platformio.ini.
	const headerMB = id === 'ESP32-S3_HD-WF2' ? 8 : mb;
	const boot = family === 'ESP8266' ? [] : [
		[family === 'ESP32' || family === 'ESP32-S2' ? 0x1000 : 0, `${family.toLowerCase().replace('-', '')}-${mode}-${headerMB}.bin`],
		[0x8000, `part-${partitions}.bin`],
		[0xe000, 'boot_app0.bin']
	];
	boards.push({id, family, mb, headerMB, title, detail, mode: mode.toUpperCase(), boot,
		offset: boot.length ? 0x10000 : 0, ota: !id.startsWith('ESP01')});
}

board('ESP32', 'ESP32', 4, 'dio', 'ESP32 通用版', '适用于经典 ESP32 开发板，如 ESP32-WROOM-32。');
board('ESP32_Ethernet', 'ESP32', 4, 'dio', 'ESP32 以太网版', '适用于带有线网络接口的经典 ESP32，需确认以太网芯片和引脚。');
board('ESP32_WROVER', 'ESP32', 4, 'qio', 'ESP32 WROVER', '带 PSRAM 的 WROVER 模组，采用 700 KB 文件分区。', '4MB_700k_FS');
board('ESP32_HUB75', 'ESP32', 4, 'dio', 'ESP32 HUB75 标准接线', '适用于 HUB75 矩阵屏，使用默认引脚布局。');
board('ESP32_HUB75_forum_pinout', 'ESP32', 4, 'dio', 'ESP32 HUB75 论坛接线', '采用 ESP32 论坛引脚布局的 HUB75 矩阵屏。');
board('ESP32_DEBUG', 'ESP32', 4, 'dio', 'ESP32 调试版', '开启串口调试输出，用于排查问题。日常使用建议选择通用版。');
board('ESP32-C3', 'ESP32-C3', 4, 'dio', 'ESP32-C3 标准版', '双线闪存模式，适合大多数 ESP32-C3 开发板。');
board('ESP32-C3-QIO', 'ESP32-C3', 4, 'qio', 'ESP32-C3 四线版', '仅用于确认支持 QIO 闪存模式的 ESP32-C3。');
board('ESP32-S2', 'ESP32-S2', 4, 'qio', 'ESP32-S2 Mini', '适用于 LOLIN S2 Mini 及硬件兼容的开发板。');
board('ESP32-S3_4M_qspi', 'ESP32-S3', 4, 'qio', 'ESP32-S3 · 4 MB · QSPI', '4 MB 闪存，使用四线 PSRAM，例如 LOLIN S3 Mini。');
board('ESP32-S3_8MB_none', 'ESP32-S3', 8, 'qio', 'ESP32-S3 · 8 MB · 无 PSRAM', '8 MB 闪存，没有外置 PSRAM。');
board('ESP32-S3_8MB_qspi', 'ESP32-S3', 8, 'qio', 'ESP32-S3 · 8 MB · QSPI', '8 MB 闪存，搭配四线 PSRAM。');
board('ESP32-S3_8MB_opi', 'ESP32-S3', 8, 'qio', 'ESP32-S3 · 8 MB · OPI', '8 MB 四线闪存，搭配八线 PSRAM。');
board('ESP32-S3_16MB_opi', 'ESP32-S3', 16, 'qio', 'ESP32-S3 · 16 MB · OPI', '16 MB 四线闪存，搭配八线 PSRAM，例如 N16R8。');
board('ESP32-S3_WROOM-2', 'ESP32-S3', 16, 'opi', 'ESP32-S3 WROOM-2', '16 MB 八线闪存及八线 PSRAM，请核对模组丝印。');
board('ESP32-S3_HD-WF2', 'ESP32-S3', 4, 'qio', '灰度 HD-WF2 · HUB75', 'HD-WF2 矩阵控制板，4 MB 可用闪存，700 KB 文件分区。', '4MB_700k_FS');
board('ESP32-S3_Adafruit_Matrixportal', 'ESP32-S3', 8, 'qio', 'Adafruit MatrixPortal S3', 'MatrixPortal S3 专用 HUB75 布局。安装会替换原引导程序。');
board('ESP32-S3_16MB_opi_HUB75', 'ESP32-S3', 16, 'qio', 'MOONHUB / LilyGO T7-S3', '16 MB 闪存、八线 PSRAM 的 HUB75 控制板。');
board('ESP32-S3_Waveshare_HUB75', 'ESP32-S3', 32, 'opi', '微雪 Waveshare · HUB75', '仅用于 32 MB 八线闪存的 ESP32-S3-RGB-Matrix。');

for (const [prefix, size] of [['ESP8266', 4], ['ESP02', 2], ['ESP01', 1]]) {
	const name = `${prefix} · ${size} MB`;
	const note = size === 1 ? ' 此版本不支持无线升级。' : '';
	board(prefix, 'ESP8266', size, 'dout', name + ' · 标准版', '常规 80 MHz，按实际闪存容量选择。' + note);
	board(prefix + '_160', 'ESP8266', size, 'dout', name + ' · 160 MHz', '仅在开发板支持 160 MHz 时选用。' + note);
	board(prefix + '_compat', 'ESP8266', size, 'dout', name + ' · 兼容版', '旧硬件或标准版工作异常时使用。' + note);
}
board('ESP02_min', 'ESP8266', 2, 'dout', 'ESP02 · 2 MB · 精简版', '适合存储空间紧张的 2 MB 设备，部分功能已精简。');

export const families = [...new Set(boards.map(b => b.family))];
export const versionPattern = /^\d+\.\d+\.\d+-zh\.[1-9]\d*$/;

// Only validated catalog versions and known variant ids may enter local paths.
export function fileName(version, board) {
	if (!versionPattern.test(version) || !boards.includes(board)) throw Error('无效的固件版本或型号');
	return `WLED_${version}_${board.id}.bin`;
}

// Match the header and flash organization without relying on the user-visible file name.
export function checkImage(data, board) {
	if (!(data instanceof Uint8Array) || data.length < 1024 || data[0] !== 0xe9)
		throw Error('固件文件格式不正确');
	const is8266 = board.family === 'ESP8266';
	const chip = {ESP32: 0, 'ESP32-S2': 2, 'ESP32-C3': 5, 'ESP32-S3': 9}[board.family];
	const sizeCode = is8266 ? ({1: 2, 2: 3, 4: 4})[board.mb] : Math.log2(board.headerMB);
	const headerMode = is8266 || board.mode === 'OPI' ? 3 : 2;
	if (data[2] !== headerMode || data[3] >> 4 !== sizeCode ||
		(!is8266 && (data[12] + data[13] * 256 !== chip || data[23] !== 1)))
		throw Error('固件头与芯片、闪存模式或容量不匹配');
}

// Build a fixed, ordered set of address ranges. Never accept addresses from the network.
export function flashPlan(catalog, version, board) {
	const name = fileName(version, board);
	const meta = catalog.releases.find(r => r.version === version)?.files[board.id];
	const parts = board.boot.map(([address, asset]) => ({
		...catalog.boot[asset], address, url: 'boot/' + asset
	}));
	parts.push({...meta, address: board.offset, url: `firmware/${version}/${name}`});
	let end = 0;
	for (const item of parts) {
		if (!Number.isSafeInteger(item.size) || item.size <= 0 || !/^[0-9a-f]{64}$/.test(item.sha256)
			|| item.address < end || item.address + item.size > board.mb * 1048576)
			throw Error('固件清单不完整或写入区域有重叠');
		end = item.address + item.size;
	}
	return parts;
}
