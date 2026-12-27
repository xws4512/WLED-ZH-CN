import { boards, families, fileName, flashPlan } from './boards.mjs';
import { identify } from './identify.mjs';
import { matches, requireHardware, install, layoutChanged, prepare, localDeviceLink } from './flash.mjs';

const $ = id => document.getElementById(id);
const text = (id, value) => { $(id).textContent = value; };
const size = bytes => bytes >= 1048576 ? (bytes / 1048576).toFixed(2) + ' MB' : Math.round(bytes / 1024) + ' KB';
const supported = window.isSecureContext && !!navigator.serial?.requestPort && !!crypto.subtle;
const releasesURL = 'https://github.com/xws4512/WLED-ZH-CN/releases';
const byId = id => boards.find(b => b.id === id);
const current = () => byId($('board').value);
const version = () => $('version').value;
const label = b => b.title + (b.title.includes(' MB') ? '' : '  ·  ' + b.mb + ' MB');
const logSink = {log() {}, debug() {}, warn() {}, error() {}};
let catalog, session, writing = false, wifiSession, automatic = true;

// The automatic path needs only a release. A hidden manual choice never participates.
function setMethod(auto) {
	automatic = auto;
	$('automatic').setAttribute('aria-pressed', String(auto));
	$('manual').setAttribute('aria-pressed', String(!auto));
	for (const id of ['manualFields', 'manualSummary', 'manualTools']) $(id).hidden = auto;
	for (const id of ['autoHelp', 'usbIntro', 'autoTools']) $(id).hidden = !auto;
	if (supported) $('connect').querySelector('span').textContent = auto ? '连接并识别' : '连接设备';
	if (catalog) update();
}

// Keep every transition explicit so a connection can never start a write.
function show(id, message = '') {
	for (const step of ['choice', 'busy', 'confirm', 'flashing', 'finish']) $(step).hidden = step !== id;
	const n = {choice: 0, busy: 1, confirm: 1, flashing: 2, finish: 3}[id];
	document.querySelectorAll('.steps li').forEach((item, i) => {
		item.classList.toggle('done', i < n);
		if (i === n) item.setAttribute('aria-current', 'step');
		else item.removeAttribute('aria-current');
	});
	text('feedback', message);
	$('feedback').hidden = !message;
	$('openFiles').disabled = id !== 'choice' || !catalog;
	$(id).querySelector('h2[tabindex]')?.focus({preventScroll: true});
	if ($('installer').getBoundingClientRect().top < -45 || id !== 'choice' && innerWidth < 760)
		$('installer').scrollIntoView({block: 'start'});
}

// Display the chosen release and application. The USB boot files are never offered as OTA files.
function update() {
	$('release').href = releasesURL + '/tag/v' + version();
	if (automatic) return;
	const b = current();
	const app = flashPlan(catalog, version(), b).at(-1);
	text('variant', b.title);
	text('note', b.detail);
	text('mode', b.mode);
	text('size', b.mb + ' MB');
	text('bytes', size(app.size));
	text('filename', fileName(version(), b));
	text('digest', app.sha256);
	$('sums').href = 'firmware/' + version() + '/SHA256SUMS.txt';
	$('downloadBin').href = app.url;
	$('downloadBin').download = fileName(version(), b);
}

// Rebuild the board choices whenever the active chip family changes.
function setFamily(family, preferredId) {
	const options = boards.filter(b => b.family === family);
	for (const btn of $('families').children)
		btn.setAttribute('aria-pressed', String(btn.textContent === family));
	$('board').replaceChildren(...options.map(b => new Option(label(b), b.id)));
	if (options.some(b => b.id === preferredId)) $('board').value = preferredId;
	text('count', `本系列 ${options.length} 款 / 共 ${boards.length} 款`);
	update();
}

// Render a searchable list of the boards in one verified release.
function renderFiles() {
	const v = $('fileVersion').value;
	const query = $('search').value.trim().toLowerCase().split(/\s+/);
	const list = boards.filter(b => {
		const line = [b.title, b.family, b.detail, b.mode, b.mb + 'MB', fileName(v, b)].join(' ').toLowerCase();
		return query.every(term => line.includes(term));
	});
	text('matches', list.length ? `找到 ${list.length} 款固件` : '未找到对应型号，试试芯片名或容量。');
	$('results').replaceChildren(...list.map(b => {
		const link = document.createElement('a');
		const file = fileName(v, b);
		link.href = flashPlan(catalog, v, b).at(-1).url;
		link.download = file;
		const name = document.createElement('strong'), item = document.createElement('span');
		name.textContent = label(b);
		item.textContent = file;
		name.append(item);
		link.append(name, $('downloadBin').querySelector('svg').cloneNode(true));
		link.setAttribute('aria-label', '下载 ' + file);
		return link;
	}));
	$('results').scrollTop = 0;
}

// Use a native modal for both the release browser and SHA-256 inspection.
function dialog(library) {
	text('dialogTitle', library ? '固件下载' : 'SHA-256 校验值');
	$('library').hidden = !library;
	$('integrity').hidden = library;
	text('copyStatus', '复制校验值');
	if (library) {
		$('search').value = '';
		$('fileVersion').value = version();
		renderFiles();
	}
	$('drawer').showModal();
	if (library) $('search').focus();
}

// Return control of the port to the OS after flashing, cancellation or an error.
async function disconnect(reset = true) {
	const active = session;
	session = null;
	if (!active) return;
	if (reset && active.loader?.chip) {
		try { await active.loader.after('hard_reset'); } catch { active.manualReset = true; }
	}
	try { await active.transport.disconnect(); } catch { active.manualReset = true; }
}

// Detect first. Only ask for a model on the manual path or when there is no safe suggestion.
async function connect() {
	if (!supported || session || writing) return;
	let port;
	try {
		port = await navigator.serial.requestPort();
	} catch (err) {
		show('choice', err.name === 'NotFoundError' ? '已取消选择串口，未写入设备。' : '未获得串口权限。请检查浏览器权限，或在独立页面打开本站。');
		return;
	}
	text('busyHeading', '正在识别设备');
	text('busyNote', '正在读取芯片和闪存信息。此步骤不会写入闪存。');
	show('busy');
	try {
		const {Transport, ESPLoader} = await import('esptool-js');
		const transport = new Transport(port, false);
		const loader = new ESPLoader({transport, baudrate: 115200, romBaudrate: 115200,
			terminal: {clean() {}, write() {}, writeLine() {}}});
		session = {port, transport, loader, version: version()};
		await loader.main();
		const family = loader.chip.CHIP_NAME;
		const capacity = await loader.detectFlashSize();
		const mb = /^\d+MB$/.test(capacity) ? Number.parseInt(capacity, 10) : 0;
		const options = boards.filter(b => matches(b, family, mb));
		if (!options.length) {
			await disconnect();
			show('choice', `检测到 ${family}，${mb ? mb + ' MB' : '容量未知'}。没有安全匹配的固件，已断开连接。`);
			return;
		}
		requireHardware(loader, options[0], mb);
		const table = options[0].boot.length ? await loader.readFlash(0x8000, 0x1000) : null;
		Object.assign(session, {family, mb, table, options});
		$('compatible').replaceChildren(new Option('请按开发板型号选择', ''), ...options.map(b => new Option(label(b), b.id)));
		const picked = automatic ? await identify(loader, family, mb, table, catalog)
			: {board: options.includes(current()) ? current() : null};
		$('compatible').value = picked.board?.id || '';
		$('recommendation').hidden = !automatic || !picked.board;
		$('otherBoards').hidden = automatic && !!picked.board;
		$('change').hidden = options.length === 1;
		text('proposed', picked.board?.title || '');
		text('why', picked.reason || '');
		text('detected', `${family}  ·  ${mb} MB  ·  v${session.version}`);
		show('confirm', !automatic && !picked.board ? '已选固件与设备不符，请从下方兼容型号中重新选择。' : '');
		await confirmBoard();
	} catch (err) {
		await disconnect();
		const protectedChip = /安全启动|受限下载|写入后的校验/.test(err.message);
		show('choice', protectedChip ? err.message : '连接或读取失败，未写入设备。请关闭占用串口的程序，按住 BOOT 再连接，或查看常见问题。');
	}
}

// Inspect the existing partition layout before allowing the user to confirm a board.
async function confirmBoard() {
	const active = session;
	if (!active || writing) return;
	const b = byId($('compatible').value);
	const requestId = active.requestId = (active.requestId || 0) + 1;
	active.board = null;
	active.changed = false;
	$('erase').checked = $('ack').checked = false;
	$('erase').disabled = $('ack').disabled = $('write').disabled = true;
	$('layout').hidden = true;
	text('confirmNote', '请选择与实际接线、闪存和 PSRAM 相符的型号。');
	text('ackText', '我已核对开发板型号并备份重要数据');
	text('eraseInfo', '');
	if (!active.options.includes(b)) return;
	text('confirmNote', '正在下载并校验固件和启动文件…');
	try {
		const files = await prepare(catalog, active.version, b);
		if (session !== active || active.requestId !== requestId || $('compatible').value !== b.id) return;
		active.changed = layoutChanged(active.table, b, files);
		Object.assign(active, {board: b, files});
		text('confirmNote', b.detail + '  文件 SHA-256 已核对。');
		$('layout').hidden = !active.changed;
		text('layout', '现有分区和目标分区不同。若需要保留数据，请返回并先备份。继续刷写需明确选择全片擦除。');
		$('erase').disabled = $('ack').disabled = false;
		updateConsent();
	} catch {
		if (session === active && active.requestId === requestId && $('compatible').value === b.id)
			text('confirmNote', '未通过文件或分区校验，写入已锁定。请断开并刷新后重试。');
	}
}

// Changing the erase option always invalidates previous confirmation.
function updateConsent() {
	const erase = $('erase').checked;
	const ready = session?.board && (!session.changed || erase);
	$('ack').disabled = !ready;
	$('write').disabled = !ready || !$('ack').checked;
	text('eraseInfo', erase ? '所有数据都将被删除，无法撤销。' : '默认仅重写固件所需区域。升级前仍需备份，尤其是跨版本安装时。');
	text('ackText', erase ? '我确认安装所示固件，并同意清除设备上的所有数据' : '我确认安装所示固件，已备份重要数据或设备为空白板');
	text('write', erase ? '擦除并写入' : '开始写入');
}

// Update progress without writing arbitrary HTML or serial output to the page.
function progress(pct, stage) {
	$('progress').value = pct;
	text('progressTitle', stage);
	text('percent', pct + '%');
}

// A successful write is reported only after esptool finishes verifying all parts.
async function flash() {
	const active = session;
	if (writing || !active?.board || $('write').disabled || !$('ack').checked) return;
	const {board, loader, files, table} = active;
	const erase = $('erase').checked;
	writing = true;
	$('write').disabled = true;
	text('progressFile', fileName(active.version, board));
	progress(0, '正在复核设备');
	show('flashing');
	try {
		await install(loader, board, files, {confirmed: true, erase, table, progress});
		await disconnect();
		text('installed', `${board.title} · v${active.version}。` + (active.manualReset ? '请短按 RESET 重启开发板。' : '设备正在重启。'));
		text('wifiResult', '');
		show('finish');
	} catch (err) {
		await disconnect(false);
		show('choice', /SHA-256|不符|安全启动|分区表不同/.test(err.message) ? err.message :
			'写入未完成或设备校验失败。请检查供电和 USB 连接，按住 BOOT 进入下载模式后重新安装。');
	} finally { writing = false; }
}

// Release serial readers and forget the typed credentials after every attempt.
async function closeWifi() {
	const active = wifiSession;
	wifiSession = null;
	$('pwd').value = $('ssid').value = '';
	$('wifiBox').hidden = true;
	text('wifiText', '设置 Wi-Fi');
	if (!active) return;
	try { await active.improv?.close(); } catch {}
	try { await active.port.close(); } catch {}
}

// Check the reported firmware name via the Improv handshake before showing the network form.
async function wifi() {
	$('wifi').disabled = $('restart').disabled = true;
	$('lamp').hidden = true;
	try {
		if (!wifiSession) {
			const port = await navigator.serial.requestPort();
			wifiSession = {port};
			text('wifiResult', '正在检测设备的 Improv 配网功能…');
			const {ImprovSerial} = await import('@improv-wifi/serial-sdk/dist/serial.js');
			await port.open({baudRate: 115200});
			const improv = new ImprovSerial(port, logSink);
			wifiSession.improv = improv;
			const info = await improv.initialize(9000);
			if (info?.firmware !== 'WLED') throw Error('Unknown firmware');
			text('wifiResult', '已连接 WLED。请输入网络信息。');
			$('wifiBox').hidden = false;
			text('wifiText', '发送到设备');
			$('ssid').focus();
			if (localDeviceLink(improv.nextUrl)) {
				$('lamp').href = improv.nextUrl;
				$('lamp').hidden = false;
				text('wifiResult', '设备已联网。如无须更换网络，可直接打开控制页。');
			}
			return;
		}
		const {improv} = wifiSession;
		const ssid = $('ssid').value, pwd = $('pwd').value;
		const bytes = s => new TextEncoder().encode(s).length;
		if (!ssid || bytes(ssid) > 32 || bytes(pwd) > 63) {
			text('wifiResult', '请填写网络名称，名称最多 32 字节，密码最多 63 字节。');
			return;
		}
		$('pwd').value = '';
		text('wifiResult', '正在等待设备连接 Wi-Fi…');
		await improv.provision(ssid, pwd, 35000);
		const url = localDeviceLink(improv.nextUrl);
		await closeWifi();
		text('wifiResult', url ? '设备已联网，电脑需连接同一局域网。' : '配网请求已完成，请在路由器中查看设备 IP。');
		if (url) {
			$('lamp').href = url;
			$('lamp').hidden = false;
		}
	} catch (e) {
		await closeWifi();
		text('wifiResult', e.name === 'NotFoundError' ? '已取消选择串口。' : '串口配网未完成。请核对网络和串口，或使用 WLED-AP 热点。');
	} finally { $('wifi').disabled = $('restart').disabled = false; }
}

// Activate only releases whose full catalog and board mapping pass structural checks.
async function start() {
	try {
		const response = await fetch('./catalog.json', {cache: 'no-store', mode: 'same-origin'});
		if (!response.ok) throw Error();
		const data = await response.json();
		if (!data.releases.length) throw Error();
		for (const r of data.releases) for (const b of boards) flashPlan(data, r.version, b);
		catalog = data;
		for (const id of ['version', 'fileVersion']) {
			$(id).replaceChildren(...catalog.releases.map(({version}, i) =>
				new Option('v' + version + (i === 0 ? '  ·  最新稳定版' : ''), version)));
		}
		for (const family of families) {
			const btn = document.createElement('button');
			btn.textContent = family;
			btn.onclick = () => setFamily(family);
			$('families').append(btn);
		}
		setFamily(families[0]);
		$('version').disabled = $('board').disabled = $('hash').disabled = $('openFiles').disabled = $('filesAlt').disabled = false;
		$('connect').disabled = !supported;
		text('support', supported ? '浏览器支持 Web Serial' : '请使用电脑上的 Chrome 或 Edge');
		if (!supported) {
			$('connect').querySelector('span').textContent = '此浏览器不支持串口';
			text('support', '请用 HTTPS 和支持串口的桌面浏览器，或直接下载固件。');
		}
	} catch {
		catalog = null;
		text('feedback', '无法加载固件清单。请检查网络并刷新，或前往 GitHub 发行页。');
		$('feedback').hidden = false;
		$('version').replaceChildren(new Option('版本不可用'));
		$('board').replaceChildren(new Option('暂时无法选择型号'));
	}
}

$('automatic').onclick = () => setMethod(true);
$('manual').onclick = () => setMethod(false);
$('change').onclick = () => {
	$('otherBoards').hidden = false;
	$('recommendation').hidden = true;
	text('why', '请根据硬件选择，切换后会重新校验固件。');
	$('compatible').focus();
};
$('version').onchange = $('board').onchange = update;
for (const [button, target] of [['how', 'which'], ['trouble', 'ports']])
	$(button).onclick = () => { $(target).open = true; $(target).scrollIntoView({block: 'center'}); };
$('search').oninput = $('fileVersion').onchange = renderFiles;
$('openFiles').onclick = $('filesAlt').onclick = () => dialog(true);
$('hash').onclick = () => dialog(false);
$('drawer').querySelector('.close').onclick = () => $('drawer').close();
$('drawer').onclick = e => { if (e.target === $('drawer') && !e.target.closest('button')) {
	const r = e.target.getBoundingClientRect();
	if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.target.close();
}};
$('copy').onclick = async () => {
	try { await navigator.clipboard.writeText($('digest').textContent); text('copyStatus', '已复制'); }
	catch { text('copyStatus', '请手动复制'); }
};
$('connect').onclick = connect;
$('compatible').onchange = confirmBoard;
$('cancel').onclick = async () => {
	$('cancel').disabled = $('write').disabled = true;
	await disconnect();
	$('cancel').disabled = false;
	show('choice');
};
$('ack').onchange = updateConsent;
$('erase').onchange = () => { $('ack').checked = false; updateConsent(); };
$('write').onclick = flash;
$('wifi').onclick = wifi;
$('restart').onclick = async () => { await closeWifi(); $('lamp').hidden = true; show('choice'); };
window.addEventListener('beforeunload', e => {
	if (writing) { e.preventDefault(); e.returnValue = ''; }
});
window.addEventListener('pagehide', () => { if (!writing) disconnect(); closeWifi(); });
start();
