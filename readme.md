# WLED 简体中文版

这是基于 [WLED v16.1.0](https://github.com/wled/WLED/releases/tag/v16.1.0) 的非官方中文固件。用手机或电脑打开控制器的 IP 地址，即可使用中文界面。控制器直接提供网页，无需安装翻译插件。

**[打开中文在线安装器](https://xws4512.github.io/WLED-ZH-CN/)** · [下载中文固件](https://github.com/xws4512/WLED-ZH-CN/releases) · [手动构建全部型号](https://github.com/xws4512/WLED-ZH-CN/actions/workflows/zh-cn.yml) · [官方文档](https://kno.wled.ge/)

## 浏览器安装

使用电脑上的 Chrome 或 Edge 打开安装器，默认选择**自动识别**，无需查找品牌或预选开发板。先备份配置、预设与自定义文件，断开外部供电与灯带，用 USB 数据线连接开发板，点击“连接并识别”并选择串口。网站优先参考设备已有的 WLED 型号标记，空白板按芯片与闪存推荐。确认后才会写入。带网口、特殊 PSRAM 或 HUB75 矩阵屏时，请核对专用配置，可在确认页更换固件，也可使用“手动选型”。

空白 ESP32 会连同引导程序和分区表一起安装。写入成功后，支持 Improv 的设备可以在同一页面配网。灯带的实际接线、GPIO 和灯珠数量仍需在 WLED 中设置。

**已安装 WLED 的设备无需重刷。** 在安装器首页点击“已刷好固件？仅配网”，选择 USB 串口。支持扫描的控制器会列出附近的 Wi-Fi。点选名称后可显示或隐藏密码，核对无误再发送。隐藏网络和不支持扫描的固件可以手动输入。[查看配网说明](installer/README.md#usb-配网)

网站跟随本仓库的中文正式版更新，覆盖下表 29 个型号。保留最近三版中的兼容版本。已有 WLED 时可优先采用下方 OTA 步骤。网页安装会重写启动区，未勾选整片擦除也应提前备份。

## 选对固件

先在 WLED 的“信息”和“更新固件”页查看芯片、固件型号与闪存容量。文件名中版本号后面的部分应与自己的硬件匹配。下表覆盖官方 16.1.0 的 29 个编译目标。请结合开发板厂商的说明确认闪存模式、PSRAM 和接线。

| 控制器 | 文件名后缀（省略 .bin） | 数量 |
| --- | --- | ---: |
| 经典 ESP32 | `ESP32`、`ESP32_Ethernet`、`ESP32_WROVER`、`ESP32_DEBUG` | 4 |
| ESP32-C3 | `ESP32-C3`、`ESP32-C3-QIO` | 2 |
| ESP32-S2 | `ESP32-S2` | 1 |
| ESP32-S3 | `ESP32-S3_4M_qspi`、`ESP32-S3_8MB_none`、`ESP32-S3_8MB_qspi`、`ESP32-S3_8MB_opi`、`ESP32-S3_16MB_opi`、`ESP32-S3_WROOM-2` | 6 |
| 专用 HUB75 矩阵板 | `ESP32_HUB75`、`ESP32_HUB75_forum_pinout`、`ESP32-S3_16MB_opi_HUB75`、`ESP32-S3_HD-WF2`、`ESP32-S3_Adafruit_Matrixportal`、`ESP32-S3_Waveshare_HUB75` | 6 |
| ESP8266，通常为 4 MB | `ESP8266`、`ESP8266_160`、`ESP8266_compat` | 3 |
| ESP8266，2 MB | `ESP02`、`ESP02_160`、`ESP02_compat`、`ESP02_min` | 4 |
| ESP8266，1 MB | `ESP01`、`ESP01_160`、`ESP01_compat`，不支持 OTA | 3 |

`_160` 表示 160 MHz，`_compat` 为兼容构建，`_min` 精简了部分功能，`_DEBUG` 用于调试。带 `.bin.gz` 的 4 个文件是 ESP02 同一固件的压缩形式。只在明确支持时使用。编译通过并不代表每种硬件都经过实机测试。

## 升级与恢复

1. 在“设置 → 安全与更新”中下载配置和预设，另行备份自定义文件。密码不包含在标准配置备份中。留好当前版本同型号的固件和 USB 数据线。
2. 选择正确的应用固件，对照 `SHA256SUMS.txt` 核验下载。在 Windows PowerShell 中可以使用 `Get-FileHash -Algorithm SHA256 文件名.bin`。
3. 已运行支持 OTA 的 WLED 时，从设备本地地址打开“更新固件 → 手动上传”。保留固件校验，更新期间保持供电。首次 USB 安装请参考[官方刷写指南](https://kno.wled.ge/basics/install-binary/)。这里的应用固件不包含完整启动分区。
4. 重启后刷新页面，核对 LED 数量、引脚、颜色顺序、限流、预设和实时同步。更新设备时若仍看到旧页面，可先强制刷新，并检查文件系统中是否存在自定义网页。
5. 如需回退，先尝试支持该功能的“回退更新”，或刷回同型号的原版本并按需恢复配置和预设。经典 ESP32 从 0.15.x 跨版本升级可能受旧引导程序影响，参见[官方讨论](https://github.com/wled/WLED/issues/5542)。无法启动时可能需要 USB 恢复。

[Anthropic / Claude 数据使用声明](./ANTHROPIC-DATA-USE.md)

## 后续更新

**使用者**可以在设备“信息 → 更新固件”查看中文修订号。优先从本仓库 Releases 选择与设备型号相符的文件，核验后手动上传。刷入上游英文固件会恢复英文界面。

**维护者**可以到 [检查上游稳定版](https://github.com/xws4512/WLED-ZH-CN/actions/workflows/check-upstream.yml) 点击 **Run workflow**。下载 `upstream-review` 可查看新版本变动、待翻译的名称和参数、界面文本候选、固件清单差异及试合并冲突。这个检查只读，不会修改分支、上传设备信息或刷机。界面文字筛选依靠规则，仍需人工检查。详见 [维护步骤](MAINTENANCE.zh-CN.md)。

## 汉化与构建

- 中文分支为 `zh-CN`，`main` 保留上游代码作对照。改动集中在 `wled00/data/` 和设备响应页面的提示文字。控制器自带的文件编辑器和图像工具也含中文。第三方扩展、硬件型号及部分底层诊断可能仍显示原文。
- 灯效与调色板显示名、参数标签集中在 `wled00/data/zh-cn.js`。支持中英文搜索。保留 JSON 接口、灯效和调色板编号、用户自定义名称以及设置字段。此项目汉化的是设备网页，矩阵滚动显示中文仍取决于设备所装字体。
- 上游检查、固件编译和固件发布仍为手动触发。运行 **WLED zh-CN · Release builds** 可获得各型号文件和带 SHA-256 清单的合集。检查、编译工作流只读。[手动发布](https://github.com/xws4512/WLED-ZH-CN/actions/workflows/publish.yml)需指定构建编号及已验收的 ZIP 摘要。只有固件发布任务申请仓库内容写入权限，安装站部署仅写入 Pages。原项目其他工作流保存在 `.github/upstream-workflows/`。
- 本地使用 Node.js 20 以上版本和 Python 3.12，在独立虚拟环境中执行以下命令。可将 `esp32dev` 换成 [发布清单](.github/platformio_release.ini.template) 中的环境名。

```sh
python -m pip install -r requirements.txt
npm ci
npm run build
npm test
pio run -e esp32dev
```

固件输出到 `build_output/release/`。发布合集在文件名中增加 `-zh.1` 标识。固件内部保留上游版本号以保持兼容。

本分支于 2026-12-26 对 WLED 16.1.0 进行了简体中文本地化，并添加了翻译覆盖测试及手动编译流程。改动由 AI 辅助完成。原项目版权归 Christian Schwinne 和 WLED 贡献者所有，遵循 [EUPL 1.2 或更高版本](LICENSE)。下方保留上游说明及原作者链接。

---

<p align="center">
  <a href="https://kno.wled.ge"><img src="https://s.wled.me/logo.svg" alt="WLED"></a><br>
  <a href="https://github.com/wled-dev/WLED/releases"><img src="https://img.shields.io/github/release/wled-dev/WLED.svg?style=flat-square"></a>
  <a href="https://raw.githubusercontent.com/wled-dev/WLED/main/LICENSE"><img src="https://img.shields.io/github/license/wled-dev/wled?color=blue&style=flat-square"></a>
  <a href="https://wled.discourse.group"><img src="https://img.shields.io/discourse/topics?colorB=blue&label=forum&server=https%3A%2F%2Fwled.discourse.group%2F&style=flat-square"></a>
  <a href="https://discord.gg/QAh7wJHrRM"><img src="https://img.shields.io/discord/473448917040758787.svg?colorB=blue&label=discord&style=flat-square"></a>
  <a href="https://kno.wled.ge"><img src="https://img.shields.io/badge/quick_start-wiki-blue.svg?style=flat-square"></a>
  <a href="https://github.com/Aircoookie/WLED-App"><img src="https://img.shields.io/badge/app-wled-blue.svg?style=flat-square"></a>
  <a href="https://gitpod.io/#https://github.com/wled-dev/WLED"><img src="https://img.shields.io/badge/Gitpod-ready--to--code-blue?style=flat-square&logo=gitpod"></a>
</p>

# Welcome to WLED! ✨

A fast and feature-rich firmware for ESP32 microcontrollers to control addressable LEDs — from simple strips to large 2D matrices and HUB75 panels.

Originally created by [Aircoookie](https://github.com/Aircoookie), now maintained by a community of contributors under the stewardship of the Open Home Foundation.

## 🤝 Contributing

Want to help improve WLED? Awesome! Please skim [CONTRIBUTING.md](CONTRIBUTING.md) first - it covers how we like PRs and issues to look, including our take on AI-assisted contributions.
If you're an AI coding agent, [AGENTS.md](AGENTS.md) is for you - please read it before modifying any files. 😊

## ⚙️ Features

### Effects & Visuals
- [**200+ built-in effects**](https://kno.wled.ge/features/effects/) including classic animations, audio-reactive, and 2D/matrix effects
- [50+ color palettes](https://kno.wled.ge/features/palettes/) plus a built-in **custom palette editor** (PixelForge)
- [**2D LED matrix support**](https://kno.wled.ge/advanced/mapping/) with dedicated 2D effects and flexible panel mapping
- [**HUB75 RGB matrix panel support**](https://kno.wled.ge/advanced/HUB75/) (ESP32)
- [**AudioReactive**](https://kno.wled.ge/advanced/audio-reactive/) effects — included by default, responding to sound via microphone, line-in, or network audio source
- Effect blending for smooth transitions between animations
- Antialiased drawing functions for smooth graphics

### Segments & Control
- [**Segments**](https://kno.wled.ge/features/segments/) — apply different effects, colors and palettes to independent parts of your LED setup simultaneously
- Up to **250 presets** to save and recall colors, effects and segment configurations — supports [playlists](https://kno.wled.ge/features/presets/) for automated cycling
- Nightlight function with configurable dimming curve
- Configurable **Auto Brightness Limiter** (per output) for safe operation

### Hardware Support
- **ESP32** (all variants: original, S2, S3, C3)
- [**Up to 17 LED outputs**](https://kno.wled.ge/features/multi-strip/) on ESP32 using parallel I2S + RMT
- [Addressable LED support](https://kno.wled.ge/basics/compatible-led-strips/): WS2812B, WS2811, WS2815, SK6812, WS2805, TM1914, APA102, WS2801, LPD8806, and many more
- RGBW, [RGB+CCT](https://kno.wled.ge/features/cct/) and white-only strips
- PWM outputs for analog LEDs and dimmers
- [**Ethernet** support](https://kno.wled.ge/features/ethernet-lan/) for a wide range of boards (QuinLED, LILYGO, Olimex, and more)
- Filesystem-based config for easy backup and restore of presets and settings
- Full OTA firmware updates (HTTP + ArduinoOTA), password-protectable

### Connectivity & Integrations
- **WLED app** for [Android](https://play.google.com/store/apps/details?id=ca.cgagnier.wlednativeandroid) and [iOS](https://apps.apple.com/gb/app/wled-native/id6446207239)
- [JSON](https://kno.wled.ge/interfaces/json-api/) and [HTTP request](https://kno.wled.ge/interfaces/http-api/) APIs
- **Multi-WiFi** — connect to up to 3 networks with automatic AP fallback
- **ESP-NOW** wireless sync between devices (no WiFi router required)
- [**MQTT**](https://kno.wled.ge/interfaces/mqtt/) with Home Assistant discovery
- [**E1.31, Art-Net**](https://kno.wled.ge/interfaces/e1.31-dmx/), [DDP](https://kno.wled.ge/interfaces/ddp/) and [TPM2.net](https://kno.wled.ge/interfaces/udp-realtime/) for DMX/professional lighting control
- [UDP realtime sync](https://kno.wled.ge/interfaces/udp-notifier/) across multiple WLED devices
- Alexa voice control (on/off, brightness, color)
- [Philips Hue sync](https://kno.wled.ge/interfaces/philips-hue/)
- [diyHue](https://github.com/diyhue/diyHue) and [Hyperion](https://github.com/hyperion-project/hyperion.ng) integration
- [Adalight / TPM2](https://kno.wled.ge/interfaces/serial/) (PC ambilight via serial)
- [Infrared remote control](https://kno.wled.ge/interfaces/infrared/) (24-key RGB, receiver required)
- Timers and schedules (NTP time sync, full timezone and DST support)

### Developer-Friendly
- **Usermod system** — extend WLED with community or custom modules without modifying core code
- Large and active [usermod library](https://kno.wled.ge/advanced/community-usermods/) including AudioReactive, temperature sensors, rotary encoders, displays, and much more
- Well-documented [JSON API](https://kno.wled.ge/interfaces/json-api/)
- Licensed under the **EUPL v1.2**

## 📲 Quick start guide and documentation

See the [documentation at kno.wled.ge](https://kno.wled.ge)!

[Tutorials and getting-started guides](https://kno.wled.ge/basics/tutorials/) to help you get your project running quickly.

## 🖼️ User interface

<img src="/images/macbook-pro-space-gray-on-the-wooden-table.jpg" width="50%"><img src="/images/walking-with-iphone-x.jpg" width="50%">

## 💾 Compatible hardware

See the [compatible hardware list](https://kno.wled.ge/basics/compatible-hardware) on the wiki.

## ✌️ Other

Licensed under the [EUPL v1.2](https://raw.githubusercontent.com/wled-dev/WLED/main/LICENSE).  
Credits to all [contributors](https://kno.wled.ge/about/contributors/)!  
CORS proxy by [Corsfix](https://corsfix.com/).

![CodeRabbit Pull Request Reviews](https://img.shields.io/coderabbit/prs/github/wled/WLED?utm_source=oss&utm_medium=github&utm_campaign=wled%2FWLED&labelColor=171717&color=FF570A&link=https%3A%2F%2Fcoderabbit.ai&label=PR+Reviews+supported+by+CodeRabbit)

Join the Discord server to discuss everything about WLED!

<a href="https://discord.gg/QAh7wJHrRM"><img src="https://discordapp.com/api/guilds/473448917040758787/widget.png?style=banner2" width="25%"></a>

Check out the WLED [Discourse forum](https://wled.discourse.group)!

If you'd like to reach the original creator privately: [christian.schwinne@openhomefoundation.org](mailto:christian.schwinne@openhomefoundation.org).

If WLED brightens up your day, you can send a gift to its individual maintainers (sponsor buttons above!) and [support the Open Home Foundation](https://www.openhomefoundation.org/structure/#support-our-work).

<p align="center">
  <a href="https://openhomefoundation.org"><img src="https://s.wled.me/ohf_project.png" alt="A project from the Open Home Foundation"></a>
</p>

---

*Disclaimer:*

If you are prone to photosensitive epilepsy, we recommend you do **not** use this software.  
If you still want to try, avoid strobe, lightning or noise modes and high effect speed settings.

As per the EUPL license, no liability is assumed for any damage to you or any other person or equipment.
