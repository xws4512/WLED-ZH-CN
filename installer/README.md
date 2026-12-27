# WLED 简体中文在线安装器

[打开安装站](https://xws4512.github.io/WLED-ZH-CN/) · [部署记录](https://github.com/xws4512/WLED-ZH-CN/actions/workflows/installer.yml)

本目录是独立的静态站点，使用 [Espressif esptool-js](https://github.com/espressif/esptool-js)、浏览器 Web Serial 及 [Improv Wi-Fi](https://www.improv-wifi.com/serial/)。所有脚本、固件和启动文件均由本站同源提供。浏览器只在用户选择串口后连接设备。网络凭据仅经本机串口交给返回 WLED 标识的设备，请只连接可信硬件。

## USB 配网

写入固件后点击“设置 Wi-Fi”。已刷好固件的控制器可在首页点击“已刷好固件？仅配网”，直接选择串口，不会重新写入固件。串口打开时设备可能重启。只有设备通过 Improv 报告 WLED 标识后，网站才会请求附近的 Wi-Fi 列表。

扫描由控制器执行，结果按信号强弱排列，点击网络即可填写名称。隐藏网络或扫描失败时可手动输入。密码默认隐藏，点击“显示”或“隐藏”可切换。切换网络、提交或断开连接会清空密码。列表和凭据不会发给安装站或写入浏览器本地存储。

16.1.0-zh.1 的 ESP32-C3、ESP32-S2、ESP32-S3 以及 ESP02_min 已在固件中关闭 Improv 串口扫描。若设备不支持串口扫描，仍可手动填写，或在设备自己的“Wi-Fi 与网络”设置页扫描。详见 [Improv 串口协议](https://www.improv-wifi.com/serial/) 和 [本版本的实现](../wled00/improv.cpp)。

## 发布

1. 保持 Pages 来源为 GitHub Actions。默认分支 `zh-CN` 的 [部署流程](../.github/workflows/installer.yml) 在发布任务成功、手动发布正式版或推送网站改动后运行，也可以手动重新部署。
2. 由 `GITHUB_TOKEN` 发布时，GitHub 对下游触发有限制。因此使用 `workflow_run` 监听成功的 **Publish verified WLED zh-CN firmware**，并保留 `release` 触发器接收用户手动发布的版本。修改固件发布任务的工作流名称时同步更新监听条件。参见 [GitHub 触发规则](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)。
3. `releases.py` 在最近 100 条发布记录中选择最近三个符合 `vX.Y.Z-zh.N` 的正式版。最新版本必须通过 GitHub 附件摘要、校验清单、29 款型号、镜像头和分区检查。若有 ZIP 则同时对照独立附件，只有单个文件时逐个下载。历史版本如缺文件或与当前硬件表不兼容则略过。失败不会发布不完整的新站点。
4. 仅 `public/` 目录上传至 Pages，浏览器不会读取 GitHub 令牌或依赖跨域固件代理。旧版完整下载仍保留在 Releases。更换域名时在仓库 Pages 设置中配置 HTTPS 域名，并更新说明中的链接。站内资源使用相对地址。

## 本地验证

使用 Node.js 22、Python 3.12。将验收过的 ZIP 解压到以版本号命名的文件夹，文件夹名不带 v。以下命令从 `installer/` 执行。

```sh
npm ci --ignore-scripts
node build.mjs /path/to/16.1.0-zh.1
npm test
python checks.py
python -m http.server 8176 --bind 127.0.0.1 --directory public
```

打开 http://127.0.0.1:8176/ 。多个版本按从新到旧顺序传给 `build.mjs`。构建环境已登录 GitHub CLI 时也可直接运行 `python releases.py`。测试覆盖下载摘要、文件边界、目标容量、错误设备、用户确认、擦除分支及模拟写入，不替代真实设备验证。

## 硬件表与启动文件

默认“自动识别”无需选择板型。`identify.mjs` 只在已知布局下读取 WLED 应用描述区的 112 字节，参考 [WLED 元数据结构](../wled00/wled_metadata.h) 校验名称。两个 OTA 槽出现不同标记时不自行决定。未找到标记时按芯片、容量及可读的 S3 内置 PSRAM 信息推荐普通版本。新旧固件标记只能说明安装过的版本，不能证明厂商接线。未知分区仍需备份并明确确认擦除。

- `boards.mjs` 以 [官方发布配置](../.github/platformio_release.ini.template) 和 [PlatformIO 环境](../platformio.ini) 为依据。USB 安装会覆盖启动区域，应先备份。设备已运行 WLED 时，优先考虑通过设备本身的 OTA 功能更新。
- ESP8266 系列使用 0x0000 的应用镜像。ESP32 和 S2 引导程序写入 0x1000，C3 和 S3 写入 0x0000。ESP32 各系列的分区表、OTA 启动数据和应用程序分别写入 0x8000、0xE000 和 0x10000。刷写前后使用 esptool 的校验机制，禁止根据文件名推断写入位置。
- HD-WF2 按上游配置使用带 8 MB 标志的 QIO 引导程序和 4 MB、700 KB 文件区的布局。WROVER 使用同一分区布局和单独的 80 MHz QIO 引导程序。参考 [WLED 官方安装器](https://github.com/wled/WLED-WebInstaller/blob/main/app.js) 的 HUB75_LAYOUTS。
- `boot/` 中的二进制文件由 `make_boot.py` 生成。来源为 [Tasmota Arduino-ESP32 2.0.18](https://github.com/tasmota/arduino-esp32/releases/tag/2.0.18) 中的 Espressif 启动镜像与 OTA 数据、[esptool 4.7.4](https://github.com/tasmota/esptool/releases/tag/v4.7.4) 以及仓库 `tools/` 下的分区 CSV。Espressif ESP-IDF 启动组件遵循 Apache-2.0，网站的开源许可页列出了相关依赖和许可正文。
- 同一个硬件布局只需一套启动文件。更新芯片、SDK、分区或闪存模式时，先依据上游环境复核 `make_boot.py`、`boards.mjs` 与测试。安装相同版本的 PlatformIO 工具后运行 `python make_boot.py`，比对对应构建目录里的 bootloader.bin、partitions.bin 及 `boot/profiles.json`，再提交更新。不要把启动文件当作 OTA 固件。
