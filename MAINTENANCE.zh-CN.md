# 中文固件的更新流程

`zh-CN` 是用户下载和构建的默认分支。`main` 留作上游代码对照。上游开发分支可能比稳定版更新，请以 [wled/WLED 的正式发布](https://github.com/wled/WLED/releases/latest) 为准。不要在中文分支上直接执行 GitHub 的 **Sync fork**。在 `main` 同步上游也可能触发上游自带的工作流，请先检查触发条件。

## 检查官方更新

打开 [Check official WLED stable release](https://github.com/xws4512/WLED-ZH-CN/actions/workflows/check-upstream.yml)，选 `zh-CN` 后点击 **Run workflow**。也可以在完整克隆中使用 Node.js 20 和较新版本的 Git 运行 `node tools/check-upstream.mjs`。检查只从官方仓库获取稳定标签的 Git 对象，在临时合并树上比较，不切换工作分支，不执行新版本的代码，也不自动提交或发布。

下载 `upstream-review`，或查看本地 `build_output/upstream-check/`。

| 文件 | 用途 |
| --- | --- |
| `summary.json` | 核实当前和目标提交、冲突、未翻译的灯效与参数、目标固件变化 |
| `files.txt` | 查看所有上游变更文件，尤其是依赖、分区、OTA 和工作流 |
| `ui-review.txt` | 快速筛选可能需要翻译的新增行，包含代码候选，仍需人工判断 |
| `ui.patch` | 对照完整界面差异，确认删除、重命名和动态字符串 |
| `assets.txt` | 比对稳定版固件文件名，核对后用于刷新发布清单 |

## 上游有新稳定版

1. 确认工作区干净，从最新的 `zh-CN` 创建独立的更新分支。按报告中的 `official` 和 `target` 核对正式标签与提交。设备上已稳定运行的旧版固件先保留。
2. 在更新分支试合并正式标签。先审查所有差异，尤其是上游新增的 GitHub 工作流、依赖、权限和发布逻辑。原版计划任务继续归档，不要将上游发布流程直接开启。处理冲突时保留新的功能和安全修复，并将中文文案应用到新的界面结构中。
3. 检查 `wled00/data/zh-cn.js` 内的名称与参数。只翻译页面显示内容，保留 API 键、原始灯效名、数值编号、表单字段及用户名称。一起检查 `wled00/wled_server.cpp` 与 `wled00/set.cpp` 的用户提示。
4. 在 `wled00/data/zh-cn.json` 中更新 `upstream`、`commit`，将 `revision` 设为 1。`upstream` 应与 `package.json` 一致。按官方模板 `.github/platformio_release.ini.template` 对比已审查的 `assets.txt`，更新 `.github/zh-cn-assets.txt` 及首页选型表。若官方接口或数据格式变化，先适配检查工具和构建脚本。
5. 运行 `npm ci`、`npm run build -- -f`、`npm test` 和 `pio run -e esp32dev`。在普通与简洁模式核对颜色、亮度、搜索、分段、预设、设置和实时控制。确认合并结果后提交到个人更新分支。在 [Release builds](https://github.com/xws4512/WLED-ZH-CN/actions/workflows/zh-cn.yml) 选择该分支，构建全套固件。任何缺失的型号都会阻止合集生成。
6. 核实打包清单、校验值与代表性设备的回退方式。审阅后以快进方式合入 `zh-CN`，确保发布的提交就是构建使用的提交。保留官方许可证、版权与变更说明。

## 仅修订中文

上游版本和提交保持不变。将 `revision` 加 1，例如从 `16.1.0-zh.1` 变为 `16.1.0-zh.2`，完成同样的测试与构建。设备页面会显示修订号，原有 JSON 接口中的 WLED 版本号保持上游值。

## 发布和回退

从 **Release builds** 下载带版本号的完整合集，核对 `SHA256SUMS.txt` 和构建提交。使用 `v上游版本-zh.修订号` 作为 GitHub Release 标签，上传所有独立固件和 SHA-256 清单，可附加整个 ZIP 包。保留文件后缀中的完整硬件名称，以便设备按型号匹配。发布页应列出已实测型号、尚未实测的型号及升级注意事项。

确认升级前先下载旧固件，备份配置与预设，保留恢复设备所需的 USB 连接条件。如有问题，使用设备支持的回退功能或重新刷入旧版。修复时发布新的修订号，保留旧版本和原始校验值。仓库更新不会自动刷写任何设备。

## 手动发布已验证的构建

在 `zh-CN` 上手动运行 [Publish verified WLED zh-CN firmware](https://github.com/xws4512/WLED-ZH-CN/actions/workflows/publish.yml)。上传前先在 `.github/releases/v版本号.md` 写好对应版本的说明。发布说明可以晚于构建提交，但其他源码发生变化需要重新构建。发布标签指向实际构建的源提交。

输入 **run_id**（构建页网址中 `actions/runs/` 后面的数字）和 **sha256**（已下载并验收的合集 ZIP 的 64 位十六进制 SHA-256，不含前缀）。可运行 `python tools/publish-zh.py --check 路径.zip 校验值` 离线检查。发布任务使用 GitHub 提供的临时令牌，只在本任务申请读取构建结果和写入仓库内容的权限。检查、编译仍只读。

发布任务会验证分支、提交、构建结果、文件清单、摘要和压缩包，然后上传到草稿并核对 GitHub 返回的每个附件摘要。全部通过才公开。遇到已有版本或校验失败时，请检查发布记录与草稿，勿覆盖旧固件。

## 在线安装器随正式版更新

[中文安装站](https://xws4512.github.io/WLED-ZH-CN/) 使用 [GitHub Pages 部署流程](https://github.com/xws4512/WLED-ZH-CN/actions/workflows/installer.yml)。固件仍由维护者确认发布。发布工作流成功后，安装站会自动下载并核对中文正式版。手动发布正式版以及修改安装站源码也会触发部署。草稿、预发布和原版标签不参与选版。更新网页不会改动任何设备。

保留 `v上游版本-zh.修订号` 格式和 29 个型号的独立 .bin、SHA256SUMS.txt。建议保留完整 ZIP，加快下载。若校验失败，GitHub Pages 继续提供上次成功部署的内容。查看构建日志并修复后，可在默认分支手动运行安装站工作流。新硬件、引导程序或分区变化需要先按 [安装器维护说明](installer/README.md) 核对，不能只改固件名。
