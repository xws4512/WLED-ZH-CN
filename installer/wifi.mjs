import { localDeviceLink } from './flash.mjs';

// Serial packets may contain credentials. Never pass them to the browser console.
const quiet = {log() {}, debug() {}, warn() {}, error() {}};
const bytes = value => new TextEncoder().encode(value).length;

// Preserve the exact SSID, including case and spaces. Never treat an ambiguous
// security flag as an instruction to join an open network.
export function networksBySignal(rows) {
	const seen = new Map();
	for (const row of rows) {
		const name = row?.name;
		if (typeof name !== 'string' || !name.trim() || bytes(name) > 32 || /[\0\r\n\uFFFD]/.test(name)) continue;
		const known = seen.get(name);
		const rssi = Number.isFinite(row.rssi) && row.rssi < 0 && row.rssi >= -127 ? row.rssi : null;
		const secured = typeof row.secured === 'boolean' ? row.secured : null;
		if (!known) seen.set(name, {name, rssi, secured});
		else {
			if ((rssi ?? -128) > (known.rssi ?? -128)) known.rssi = rssi;
			if (known.secured !== secured) known.secured = null;
		}
	}
	return [...seen.values()].sort((a, b) => (b.rssi ?? -128) - (a.rssi ?? -128) || a.name.localeCompare(b.name));
}

// Open only a regular Improv session. This path never loads the flasher.
async function createClient(port) {
	const {ImprovSerial} = await import('@improv-wifi/serial-sdk/dist/serial.js');
	return new ImprovSerial(port, quiet);
}

// Share the same controls between post-install provisioning and Wi-Fi-only mode.
export function setupWifi(doc, {enter, leave, requestPort = () => navigator.serial.requestPort(), client = createClient}) {
	const $ = id => doc.getElementById(id);
	const text = (id, value) => { $(id).textContent = value; };
	const pwd = $('pwd'), ssid = $('ssid'), list = $('networks');
	let session = null;

	// The button always describes the next action.
	function reveal(visible) {
		pwd.type = visible ? 'text' : 'password';
		const label = visible ? '隐藏' : '显示';
		text('revealText', label);
		$('reveal').setAttribute('aria-label', label + '密码');
		$('reveal').querySelector('use').setAttribute('href', visible ? '#icon-hide' : '#icon-eye');
	}

	// Clear stale passwords on network changes, before transmission and on exit.
	function forgetPassword() {
		reveal(false);
		pwd.value = '';
	}

	function lockForm(active) {
		const {sending, scanning, unsupported, selected} = active;
		$('wifi').disabled = sending || scanning;
		$('restart').disabled = sending;
		$('rescan').disabled = sending || scanning || unsupported;
		$('rescan').setAttribute('aria-busy', String(scanning));
		text('scanText', scanning ? '正在扫描…' : '重新扫描');
		ssid.disabled = sending;
		for (const item of list.children) item.disabled = sending;
		const open = selected?.secured === false;
		pwd.disabled = $('reveal').disabled = sending || open;
		pwd.placeholder = open ? '开放网络，无需密码' : '请输入 Wi-Fi 密码';
		text('wifiText', sending ? '正在连接…' : '发送到设备');
	}

	// Never select the strongest network without a click.
	function choose(active, row) {
		if (active !== session || active.sending) return;
		if (ssid.value !== row.name || active.selected?.secured !== row.secured) forgetPassword();
		ssid.value = row.name;
		active.selected = row;
		for (const [index, el] of Array.from(list.children).entries())
			el.setAttribute('aria-pressed', String(active.rows[index] === row));
		lockForm(active);
		if (!pwd.disabled) pwd.focus();
	}

	function icon(name) {
		const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
		const use = doc.createElementNS(svg.namespaceURI, 'use');
		use.setAttribute('href', '#icon-' + name);
		svg.setAttribute('aria-hidden', 'true');
		svg.append(use);
		return svg;
	}

	// Names come from nearby access points and must remain plain text.
	function render(active) {
		list.replaceChildren(...active.rows.map(row => {
			const button = doc.createElement('button');
			button.type = 'button';
			button.className = 'network';
			const name = doc.createElement('bdi'), status = doc.createElement('small');
			name.textContent = row.name;
			if (row.secured) status.append(icon('lock'));
			status.append(row.secured === false ? '开放' : row.secured ? '加密' : '请核对');
			if (row.rssi !== null) status.append(' · ' + row.rssi + ' dBm');
			button.append(icon('wifi'), name, status);
			button.setAttribute('aria-pressed', String(active.selected === row));
			button.onclick = () => choose(active, row);
			return button;
		}));
		list.scrollTop = 0;
		list.hidden = !active.rows.length;
	}

	// A failed or unsupported scan must leave manual provisioning available.
	async function scan() {
		const active = session;
		if (!active?.ready || active.scanning || active.sending || active.unsupported) return;
		reveal(false);
		active.scanning = true;
		lockForm(active);
		text('scanStatus', '控制器正在扫描附近网络，也可以直接填写名称。');
		try {
			const rows = networksBySignal(await active.improv.scan(12000));
			if (active !== session) return;
			active.rows = rows;
			if (active.selected) {
				const match = rows.find(r => r.name === active.selected.name);
				if (match && match.secured !== active.selected.secured) forgetPassword();
				active.selected = match || null;
			}
			render(active);
			text('scanStatus', rows.length ? `找到 ${rows.length} 个网络，按信号从强到弱排列。点击名称即可选择。` :
				'未发现可用网络。请靠近路由器后重新扫描，或手动输入名称。');
		} catch (error) {
			if (active !== session) return;
			active.unsupported = error === 'UNKNOWN_RPC_COMMAND' || active.improv.error === 2;
			$('rescan').hidden = active.unsupported;
			text('scanStatus', active.unsupported ? '当前固件不支持串口扫描，请手动填写 Wi-Fi 名称。' :
				'扫描未完成，请重新扫描或手动填写 Wi-Fi 名称。');
		} finally {
			if (active === session) {
				active.scanning = false;
				lockForm(active);
			}
		}
	}

	// Invalidate in-flight callbacks before releasing the serial reader.
	async function close() {
		const active = session;
		session = null;
		forgetPassword();
		ssid.value = '';
		list.replaceChildren();
		list.hidden = $('wifiBox').hidden = true;
		$('rescan').hidden = false;
		text('scanStatus', '');
		text('wifiText', '设置 Wi-Fi');
		$('wifi').disabled = $('restart').disabled = !!active;
		if (!active) return;
		try { await active.improv?.close(); } catch {}
		try { await active.port?.close(); } catch {}
		if (!session) $('wifi').disabled = $('restart').disabled = false;
	}

	function showLocalLink(value) {
		const url = localDeviceLink(value);
		$('lamp').hidden = !url;
		if (url) $('lamp').href = url;
		else $('lamp').removeAttribute('href');
		return !!url;
	}

	// Request serial access only in response to a user gesture.
	async function open() {
		if (session) return;
		const active = {rows: [], ready: false, scanning: false, sending: false, unsupported: false};
		session = active;
		showLocalLink();
		$('wifi').disabled = $('restart').disabled = true;
		text('wifiResult', '请选择运行 WLED 的 USB 串口。');
		try {
			const port = await requestPort();
			if (active !== session) return;
			active.port = port;
			text('wifiResult', '正在检测设备的 Improv 配网功能…');
			await port.open({baudRate: 115200});
			if (active !== session) { await port.close(); return; }
			const improv = await client(port);
			if (active !== session) return;
			active.improv = improv;
			const info = await improv.initialize(9000);
			if (active !== session) return;
			if (info?.firmware !== 'WLED') throw Error('Unknown firmware');
			active.ready = true;
			improv.addEventListener('disconnect', () => {
				if (session !== active) return;
				text('wifiResult', '设备已断开，请重新连接串口。');
				showLocalLink();
				void close();
			}, {once: true});
			text('wifiResult', showLocalLink(improv.nextUrl) ? '设备已联网。若无需更换网络，可直接打开控制页。' : '已连接 WLED，请选择或输入网络名称。');
			$('wifiBox').hidden = false;
			$('wifiIntro').hidden = true;
			await scan();
		} catch (error) {
			if (active !== session) return;
			await close();
			text('wifiResult', error.name === 'NotFoundError' ? '已取消选择串口。' :
				'未能连接 WLED 配网服务。请等设备启动，关闭占用串口的程序后重试。');
		}
	}

	async function send() {
		const active = session;
		if (!active?.ready || active.scanning || active.sending) return;
		const name = ssid.value, password = active.selected?.secured === false ? '' : pwd.value;
		reveal(false);
		if (!name || bytes(name) > 32 || bytes(password) > 63) {
			text('wifiResult', '请填写网络名称，名称最多 32 字节，密码最多 63 字节。');
			return;
		}
		if (active.selected?.secured && !password) {
			text('wifiResult', '此网络需要密码，请填写后再发送。');
			pwd.focus();
			return;
		}
		active.sending = true;
		forgetPassword();
		lockForm(active);
		showLocalLink();
		text('wifiResult', '正在等待设备连接 Wi-Fi…');
		try {
			await active.improv.provision(name, password, 35000);
			if (active !== session) return;
			const url = active.improv.nextUrl;
			await close();
			text('wifiResult', showLocalLink(url) ? '设备已联网，电脑需连接同一局域网。' : '配网请求已完成，请在路由器中查看设备 IP。');
		} catch {
			if (active !== session) return;
			active.sending = false;
			lockForm(active);
			text('wifiResult', '连接未成功，请核对网络名称和密码后重试。');
		}
	}

	// Start either the final step of the installer or a separate provisioning session.
	function begin(onlyWifi = false) {
		$('steps').hidden = onlyWifi;
		$('installed').hidden = onlyWifi;
		$('wifiIntro').hidden = false;
		text('finishTitle', onlyWifi ? '为已有设备配置 Wi-Fi' : '写入完成，校验通过');
		text('wifiIntro', onlyWifi ? '此操作不重刷固件。打开串口时控制器可能重启。' :
			'待设备启动后，点击“设置 Wi-Fi”并选择 USB 串口。支持扫描的设备会列出附近的网络。');
		text('wifiResult', '');
		showLocalLink();
		enter();
		if (onlyWifi) return open();
	}

	ssid.oninput = () => {
		if (!session) return;
		forgetPassword();
		session.selected = null;
		for (const item of list.children) item.setAttribute('aria-pressed', 'false');
		lockForm(session);
	};
	$('wifiOnly').onclick = () => begin(true);
	$('reveal').onclick = () => reveal(pwd.type === 'password');
	$('rescan').onclick = scan;
	$('wifi').onclick = () => session ? send() : open();
	$('restart').onclick = async () => {
		await close();
		showLocalLink();
		$('steps').hidden = false;
		leave();
	};
	doc.addEventListener('visibilitychange', () => { if (doc.hidden) reveal(false); });
	return {begin, close};
}
