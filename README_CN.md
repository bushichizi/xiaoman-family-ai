<div align="center">

<img src="docs/images/logo.png" alt="小满家庭 AI" width="84" />

# 小满家庭 AI

**让 AI 回到家人熟悉的微信里。**

[![版本](https://img.shields.io/badge/version-1.0.0--rc.1-17634e?style=flat-square)](https://github.com/bushichizi/xiaoman-family-ai/releases/tag/v1.0.0-rc.1)
[![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-527c6b?style=flat-square&logo=windows&logoColor=white)](#快速开始)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.16-43853d?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![npm](https://img.shields.io/badge/npm-10.9.9-CB3837?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/)
[![微信插件](https://img.shields.io/badge/WeChat_connector-2.4.10-07C160?style=flat-square&logo=wechat&logoColor=white)](https://www.npmjs.com/package/@tencent-weixin/openclaw-weixin)

**简体中文** · [English](README.md)

[下载](https://github.com/bushichizi/xiaoman-family-ai/releases/tag/v1.0.0-rc.1) · [快速开始](#快速开始) · [隐私说明](PRIVACY.md) · [问题反馈](https://github.com/bushichizi/xiaoman-family-ai/issues)

</div>

---

<p align="center"><img src="docs/images/dashboard.png" alt="小满家庭管理页" width="760" /></p>

## 在微信里，和家人自然交流

文字提问、语音输入、照片和文件分析，都在家人熟悉的微信里完成，还能接着追问。每位成员有独立对话，也可选择长辈模式。

家庭日报、管理员聊天存档、长期偏好分别授权，默认不共享。文件会话仅在内存处理，不进入日报或聊天存档。

## 快速开始

**[下载 Windows x64 便携版](https://github.com/bushichizi/xiaoman-family-ai/releases/download/v1.0.0-rc.1/xiaoman-win-x64.zip)**

1. 解压到可写目录，双击 `小满管理.cmd`。
2. 在「模型配置」中设置服务商和 API Key。
3. 创建家庭；每位成员本人扫码，再由管理员完成配对。

安装包自带 Node.js，首次启动需要联网安装依赖。保持电脑唤醒、联网，并让管理窗口保持打开。每日提问次数按家庭设置，模型费用由服务商收取；详见[常见问题](FAQ.md)。

<details>
<summary>开发者：从源码运行</summary>

需要 Windows 和 Node.js 22.16 或更新版本。

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd test
node src/web/server.js
```

</details>

## 隐私与使用范围

管理页仅监听本机，但没有单独登录密码。消息及必要上下文会发送给你配置的模型服务商。详见[隐私说明](PRIVACY.md)和[安全说明](SECURITY.md)。

当前微信插件只发送文字答复，不支持原生语音消息。本项目与腾讯、微信无隶属关系，项目许可证尚未确定。

---

[常见问题](FAQ.md) · [参与贡献](CONTRIBUTING.md) · [问题反馈](https://github.com/bushichizi/xiaoman-family-ai/issues) · [English](README.md)
