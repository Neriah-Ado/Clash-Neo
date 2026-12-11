<p align="center">
  <img src="public/favicon.svg" width="96" height="96" alt="Clash-Neo 图标">
</p>

<h1 align="center">Clash-Neo</h1>

<p align="center">
  带安全加固 Electron 壳的液态玻璃风格 Clash/mihomo 仪表盘演示项目。
</p>

<p align="center">
  <a href="https://github.com/Neriah-Ado/Clash-Neo/releases"><img src="https://img.shields.io/github/v/release/Neriah-Ado/Clash-Neo?label=release" alt="Release"></a>
  <a href="https://github.com/Neriah-Ado/Clash-Neo/actions/workflows/ci.yml"><img src="https://github.com/Neriah-Ado/Clash-Neo/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/Electron-45-4f46e5" alt="Electron 45">
  <img src="https://img.shields.io/badge/license-GPL--3.0-blue" alt="GPL-3.0 许可">
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a>
</p>

Clash-Neo 是一个参考 [clash-verge-rev](https://github.com/clash-verge-rev/clash-verge-rev) 信息架构构建的仪表盘演示项目。项目将液态玻璃界面、虚拟化数据视图、本地模拟服务与安全加固的 Electron 桌面壳结合在一起。

当前版本使用本地模拟数据，不会连接真实 mihomo 内核，也不会修改系统代理设置。

## 功能

- 液态玻璃材质系统，支持磨砂强度、高光、折射与流动速度调节。
- 实时流量图表，限制帧率并在后台自动暂停。
- 代理组、节点选择、同地区故障转移模拟与延迟诊断。
- 连接与日志虚拟滚动，在高负载下保持渲染规模稳定。
- 规则搜索与域名/IP 规则命中解释器。
- 订阅导入模拟，包含 URL 校验与分享链接识别。
- 四套内置主题与响应式布局。
- 安全加固的 Electron 壳，启用沙箱、严格 CSP 与渲染层网络断路。
- 自动化单元测试、覆盖率、依赖审计、版本检查、打包与打包后冒烟测试。

## 环境要求

- Node.js `22.12.0` 或更高版本。
- 建议使用 npm `11.19.1`，以便获得可复现的安装结果。
- 已发布的桌面包支持 Windows 10/11 x64、ARM64，以及 Linux x64、ARM64。
- Web 开发环境需要使用现代 Chromium 浏览器。

## 安装

### Windows 发行版

从 [Releases 页面](https://github.com/Neriah-Ado/Clash-Neo/releases) 下载最新产物：

| 文件 | 架构 | 用途 |
| --- | --- | --- |
| `Clash-Neo-Setup-<version>-x64.exe` | x64 | NSIS 安装包 |
| `Clash-Neo-Setup-<version>-arm64.exe` | ARM64 | NSIS 安装包 |
| `Clash-Neo-Portable-<version>-x64.exe` | x64 | 免安装便携版 |

当前二进制未进行商业代码签名，Windows 首次运行时可能显示 SmartScreen 提示。

### Linux 发行版

| 文件 | 架构 | 用途 |
| --- | --- | --- |
| `Clash-Neo-<version>-x86_64.AppImage` | x64 | 便携 AppImage |
| `Clash-Neo-<version>-amd64.deb` | x64 | Debian/Ubuntu 安装包 |
| `Clash-Neo-<version>-arm64.AppImage` | ARM64 | 便携 AppImage |
| `Clash-Neo-<version>-arm64.deb` | ARM64 | Debian/Ubuntu 安装包 |

部分 Linux 发行版运行 AppImage 需要 FUSE。若 AppImage 无法启动，请使用 DEB 安装包。

### 从源码构建

```bash
git clone https://github.com/Neriah-Ado/Clash-Neo.git
cd Clash-Neo
npm ci
npm run dev
```

开发服务器默认监听 `http://127.0.0.1:5180`。

## 配置

Clash-Neo 当前将设置保存在内存中，不需要配置文件。设置页提供以下选项：

- 主题选择。
- 玻璃磨砂强度。
- 镜面高光透明度。
- 边缘折射开关。
- 壁纸流动速度。
- 包含 2,000 条模拟连接的高负载压测模式。

订阅与代理数据均在本地模拟。后续可以通过替换模拟服务函数接入真实后端，而无需改变视图层接口。

## 开发

```bash
npm run dev              # Vite 开发服务器
npm run build            # TypeScript 检查与生产构建
npm test                 # Vitest 回归测试
npm run test:coverage    # 覆盖率报告
npm run audit:ci         # 依赖审计门禁
npm run version:check    # 包版本与发布版本一致性检查
npm run electron:dev         # 构建并启动 Electron
npm run electron:build       # Windows 产物输出到 release/
npm run electron:build:linux # Linux AppImage/DEB 产物输出到 release/
```

GitHub Actions 会执行依赖审计、版本检查、覆盖率、构建、Windows/Linux 打包、产物校验与打包后冒烟测试。

## 项目结构

```text
electron/       Electron 主进程与安全策略
public/         静态资源与玻璃样式
src/            React 视图、组件、Hooks 与模拟服务
src/lib/        领域逻辑与回归测试
scripts/        发布与版本工具
.github/        CI 与发布工作流
```

## 安全与可靠性

- 生产 CSP 禁止远程连接、对象、表单提交与 Base URI 变更。
- Electron 启用上下文隔离与沙箱，关闭 Node 集成，并拒绝权限请求。
- 渲染层网络访问仅限 `dist/` 内规范化后的打包资源，拒绝 UNC 与应用外文件。
- 外部链接经过校验后交由系统浏览器打开。
- 订阅 URL 拒绝凭据、私网、回环与链路本地地址。
- CI 固定 Node 与 Action 版本，启用严格安装脚本白名单，并在存在已知依赖漏洞时失败。
- 连接、日志与代理视图使用有界渲染策略，避免 DOM 规模无限增长。

## 发布产物

推送与 `package.json` 版本一致的 `v*` 标签会触发发布工作流。工作流会构建并校验 Windows 与 Linux 产物、生成 SHA-256 校验值，并发布 GitHub Release。

## 许可

[GPL-3.0](LICENSE)
