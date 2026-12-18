<div align="center">

<img src="docs/images/logo.png" alt="Xiaoman Family AI" width="84" />

# XIAOMAN

**AI, at home. In the chat your family already knows.**

[![Version](https://img.shields.io/badge/version-1.0.0--rc.1-17634e?style=flat-square)](https://github.com/bushichizi/xiaoman-family-ai/releases/tag/v1.0.0-rc.1)
[![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-527c6b?style=flat-square&logo=windows&logoColor=white)](#quick-start)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.16-43853d?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![npm](https://img.shields.io/badge/npm-10.9.9-CB3837?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/)
[![WeChat connector](https://img.shields.io/badge/WeChat_connector-2.4.10-07C160?style=flat-square&logo=wechat&logoColor=white)](https://www.npmjs.com/package/@tencent-weixin/openclaw-weixin)

[简体中文](README_CN.md) · **English**

[Download](https://github.com/bushichizi/xiaoman-family-ai/releases/tag/v1.0.0-rc.1) · [Quick start](#quick-start) · [Privacy](PRIVACY.md) · [Issues](https://github.com/bushichizi/xiaoman-family-ai/issues)

</div>

---

<p align="center"><img src="docs/images/dashboard.png" alt="Xiaoman family dashboard" width="760" /></p>

## Family AI, in WeChat

Ask by text or voice, share photos and documents, and keep asking follow-up questions in the chat your family already uses. Each member has a separate conversation and can choose elder-friendly replies.

Family reports, administrator chat archives and long-term preferences are separate opt-in features. File sessions stay in memory and are not added to either archive.

## Quick start

**[Download the Windows x64 portable release](https://github.com/bushichizi/xiaoman-family-ai/releases/download/v1.0.0-rc.1/xiaoman-win-x64.zip)**

1. Extract the ZIP to a writable folder and double-click `小满管理.cmd`.
2. Configure a model provider and API key in **Model settings**.
3. Create a household. Each member scans their own WeChat QR code; the administrator completes pairing.

Node.js is included. First launch requires internet access to install dependencies. Keep the PC awake, online and the management window open. Daily question limits are configured per household; AI usage is billed by your provider. See [FAQ](FAQ.md) for details.

<details>
<summary>Run from source</summary>

Requires Windows and Node.js 22.16 or later.

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd test
node src/web/server.js
```

</details>

## Privacy & scope

The dashboard is local-only and has no separate login password. Messages and necessary context are sent to the model provider you configure. Review [Privacy](PRIVACY.md) and [Security](SECURITY.md).

The current WeChat connector sends text replies, not native voice messages. This independent project is not affiliated with Tencent or WeChat. The project license has not yet been selected.

---

[FAQ](FAQ.md) · [Contributing](CONTRIBUTING.md) · [Report an issue](https://github.com/bushichizi/xiaoman-family-ai/issues) · [简体中文](README_CN.md)
