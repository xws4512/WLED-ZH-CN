import { checkImage, flashPlan } from './boards.mjs';

// HD-WF2 uses only a 4 MB address space on either chip capacity.
export function matches(board, family, flash) {
	return board.family === family && (flash === board.mb ||
		(board.id === 'ESP32-S3_HD-WF2' && flash === 8));
}

// Require the connected chip, flash profile, and readback support before any write.
export function requireHardware(loader, board, capacity) {
	const security = loader.securityInfoCache;
	const encrypted = (security?.flashCryptCnt ?? 0).toString(2).replaceAll('0', '').length % 2 === 1;
	if (loader.secureDownloadMode || security?.parsedFlags?.SECURE_BOOT_EN || encrypted)
		throw Error('此设备启用了安全启动、加密或受限下载模式，请使用厂商提供的工具。');
	if (!loader.IS_STUB || !loader.canVerifyWrittenFlashMd5())
		throw Error('设备无法完成写入后的校验，请重新连接。');
	if (!matches(board, loader.chip.CHIP_NAME, capacity))
		throw Error('芯片或闪存容量与所选固件不符，已停止操作。');
}

// Hash each complete response, rejecting missing files, HTML error pages and wrong versions.
export async function prepare(catalog, version, board, request = fetch) {
	const plan = flashPlan(catalog, version, board);
	const files = await Promise.all(plan.map(async item => {
		const res = await request(item.url, {mode: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(60000)});
		if (!res.ok) throw Error('固件下载失败，请检查网络后重试。');
		const data = new Uint8Array(await res.arrayBuffer());
		const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
		const hex = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
		if (data.length !== item.size || hex !== item.sha256)
			throw Error('文件大小或 SHA-256 校验失败，请刷新页面后重新下载。');
		return {data, address: item.address};
	}));
	checkImage(files.at(-1).data, board);
	if (board.boot.length) {
		checkImage(files[0].data, board);
		if (files[0].data[3] !== files.at(-1).data[3]) throw Error('引导程序与固件不匹配。');
	}
	return files;
}

// Read partition metadata only. An unknown layout requires explicit erase consent.
export function layoutChanged(table, board, files) {
	if (!board.boot.length) return false;
	const target = files.find(f => f.address === 0x8000).data;
	if (!table || table.length < target.length) throw Error('未能读取分区表。请重新连接。');
	return !table.every(b => b === 0xff) && !target.every((b, i) => b === table[i]);
}

// Only this function writes flash. Keep prebuilt headers and esptool's post-write verification.
export async function install(loader, board, files, {confirmed, erase, table, progress}) {
	if (!confirmed || typeof erase !== 'boolean') throw Error('请先确认型号与备份。');
	const capacity = await loader.detectFlashSize();
	requireHardware(loader, board, /^\d+MB$/.test(capacity) ? Number.parseInt(capacity, 10) : 0);
	if (!erase && layoutChanged(table, board, files)) throw Error('分区表不同，请备份后选择全片擦除。');
	const totalSize = files.reduce((sum, f) => sum + f.data.length, 0);
	if (erase) {
		progress(0, '正在擦除闪存');
		await loader.eraseFlash();
	}
	progress(0, '正在写入');
	await loader.writeFlash({
		fileArray: files, eraseAll: false, compress: true,
		flashMode: 'keep', flashSize: 'keep', flashFreq: 'keep',
		reportProgress(index, done, total) {
			const written = files.slice(0, index).reduce((sum, f) => sum + f.data.length, 0);
			const percentage = Math.floor((written + files[index].data.length * done / total) / totalSize * 100);
			const name = files.length === 1 ? '应用固件' : ['引导程序', '分区表', '启动数据', '应用固件'][index];
			progress(Math.min(99, percentage), done === total ? '正在校验' + name : '正在写入' + name);
		}
	});
	progress(100, '写入校验通过');
}

// Accept only literal private LAN addresses returned by WLED Improv.
export function localDeviceLink(value) {
	if (!/^http:\/\/\d{1,3}(?:\.\d{1,3}){3}\/?$/.test(value)) return '';
	const parts = value.slice(7).replace('/', '').split('.');
	if (parts.some(p => +p > 255 || String(+p) !== p)) return '';
	const [a, b] = parts.map(Number);
	return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ? value : '';
}
