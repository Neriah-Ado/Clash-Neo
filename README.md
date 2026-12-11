<p align="center">
  <img src="public/favicon.svg" width="96" height="96" alt="Clash-Neo logo">
</p>

<h1 align="center">Clash-Neo</h1>

<p align="center">
  Liquid-glass Clash/mihomo dashboard demo with a security-hardened Electron shell.
</p>

<p align="center">
  <a href="https://github.com/Neriah-Ado/Clash-Neo/releases"><img src="https://img.shields.io/github/v/release/Neriah-Ado/Clash-Neo?label=release" alt="Release"></a>
  <a href="https://github.com/Neriah-Ado/Clash-Neo/actions/workflows/ci.yml"><img src="https://github.com/Neriah-Ado/Clash-Neo/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/Electron-45-4f46e5" alt="Electron 45">
  <img src="https://img.shields.io/badge/license-GPL--3.0-blue" alt="GPL-3.0 license">
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a>
</p>

Clash-Neo is a dashboard demo inspired by the information architecture of [clash-verge-rev](https://github.com/clash-verge-rev/clash-verge-rev). It combines a liquid-glass interface with virtualized data views, deterministic mock services, and a hardened Electron desktop shell.

The current build uses local mock data. It does not connect to a real mihomo core or modify system proxy settings.

## Features

- Liquid-glass material system with adjustable blur, highlight, refraction, and motion.
- Real-time traffic chart with bounded frame rate and background pause.
- Proxy groups, node selection, regional failover simulation, and latency diagnostics.
- Virtualized connection and log views for stable rendering under load.
- Rule search and a domain/IP rule-match explainer.
- Subscription import simulation with URL validation and share-link recognition.
- Four built-in themes and responsive layouts.
- Security-hardened Electron shell with sandboxing, strict CSP, and a renderer network kill switch.
- Automated unit, coverage, audit, version, packaging, and packaged-app smoke checks.

## Requirements

- Node.js `22.12.0` or newer.
- npm `11.19.1` is recommended for reproducible installs.
- Windows 10/11 x64 or ARM64, or Linux x64/ARM64, for the published desktop packages.
- A modern Chromium-based browser for web development.

## Installation

### Windows release

Download the latest assets from the [Releases page](https://github.com/Neriah-Ado/Clash-Neo/releases):

| Asset | Architecture | Purpose |
| --- | --- | --- |
| `Clash-Neo-Setup-<version>-x64.exe` | x64 | NSIS installer |
| `Clash-Neo-Setup-<version>-arm64.exe` | ARM64 | NSIS installer |
| `Clash-Neo-Portable-<version>-x64.exe` | x64 | Portable build |

The binaries are not commercially code-signed. Windows SmartScreen may display a warning on first launch.

### Linux release

| Asset | Architecture | Purpose |
| --- | --- | --- |
| `Clash-Neo-<version>-x86_64.AppImage` | x64 | Portable AppImage |
| `Clash-Neo-<version>-amd64.deb` | x64 | Debian/Ubuntu package |
| `Clash-Neo-<version>-arm64.AppImage` | ARM64 | Portable AppImage |
| `Clash-Neo-<version>-arm64.deb` | ARM64 | Debian/Ubuntu package |

Some Linux distributions require FUSE to run AppImage files. If AppImage cannot start, use the DEB package.

### From source

```bash
git clone https://github.com/Neriah-Ado/Clash-Neo.git
cd Clash-Neo
npm ci
npm run dev
```

The development server listens on `http://127.0.0.1:5180` by default.

## Configuration

Clash-Neo currently stores settings in memory and does not require a configuration file. The Settings page exposes:

- Theme selection.
- Glass blur strength.
- Specular highlight opacity.
- Edge refraction toggle.
- Wallpaper motion speed.
- High-load stress mode with 2,000 simulated connections.

Subscription and proxy data are simulated locally. A future backend adapter can replace the mock service functions without changing the view contracts.

## Development

```bash
npm run dev              # Vite development server
npm run build            # TypeScript check and production build
npm test                 # Vitest regression tests
npm run test:coverage    # Coverage report
npm run audit:ci         # Dependency audit gate
npm run version:check    # Package/release version consistency
npm run electron:dev         # Build and launch Electron
npm run electron:build       # Windows packages in release/
npm run electron:build:linux # Linux AppImage/DEB packages in release/
```

GitHub Actions runs the audit, version, coverage, build, Windows/Linux packaging, artifact verification, and packaged-app smoke jobs.

## Project structure

```text
electron/       Electron main process and security policy
public/         Static assets and glass styles
src/            React views, components, hooks, and mock services
src/lib/        Domain logic and regression tests
scripts/        Release/version utilities
.github/        CI and release workflows
```

## Security and reliability

- Production CSP disables remote connections, objects, forms, and base URI changes.
- Electron uses context isolation, sandboxing, disabled Node integration, and denied permission requests.
- Renderer network access is restricted to normalized packaged assets inside `dist/`; UNC and out-of-app files are rejected.
- External links are validated and opened by the system browser.
- Subscription URLs reject credentials and private, loopback, or link-local destinations.
- CI pins Node and Action versions, uses strict install-script allowlisting, and fails on any known dependency vulnerability.
- Connection, log, and proxy views use bounded rendering strategies to avoid DOM growth.

## Release artifacts

Pushing a `v*` tag that matches `package.json` triggers the release workflow. The workflow builds and verifies Windows and Linux artifacts, generates SHA-256 checksums, and publishes a GitHub Release.

## License

[GPL-3.0](LICENSE)
