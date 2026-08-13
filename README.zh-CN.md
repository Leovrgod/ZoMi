# ZoMi 桌面编码代理

[English](README.en.md) · [简体中文](README.zh-CN.md) · [返回总览](README.md)

[![CI](https://github.com/Leovrgod/ZoMi/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/Leovrgod/ZoMi/actions/workflows/verify.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

ZoMi 是一款面向 macOS 和 Windows 的本地优先 Electron 桌面编码代理。它
把对话式工作区与真正修改项目时需要的权限、审批和验证能力放在了一起。

![ZoMi 工作区](docs/ui-audit-02-thread.png)

## ZoMi 提供什么

- 基于本地 SQLite 元数据和 Pi 会话存储的 Project 与持久化 Thread。
- 通过公共 SDK 接入 Pi，支持模型选择、流式响应、工具调用、压缩、Skills
  和 `AGENTS.md` 上下文。
- Read Only、Agent、Full Access 三种权限配置，并为危险或有副作用的操作
  提供明确的单次、Thread 或工作区级审批。
- 受工作区边界保护的 Files、Git/Diff、Terminal、Goal Ledger、MCP、Web
  Search，以及隔离的 Browser Preview 面板。
- 本地凭据处理：提供商凭据和应用元数据保留在用户设备上；核心路径不依赖
  ZoMi 后端、账号服务、代理、遥测服务或云端会话存储。

## 项目状态

ZoMi 仍在积极开发中。核心源码路径、Electron 安全边界、Pi 集成、持久化、
权限控制和本地优先工作流已经实现，并有源码测试与 Electron 检查覆盖。目标
平台的 Windows 运行时/安装器证据和需要真实凭据的提供商检查仍受环境影响；
请先阅读[实现状态与证据](docs/IMPLEMENTATION_STATUS.md)，不要把当前版本
当作已经完成的正式发布版。

## 开发环境

要求：

- Node.js 22.19 或更高版本
- npm 10 或更高版本
- macOS 或 Windows（用于原生依赖重建和运行时验证）

安装依赖并启动开发版：

```sh
npm ci
npm run rebuild:native
npm run dev
```

应用启动后是空的本地工作区。打开一个文件夹，创建 Thread，选择 Pi 模型，
然后在 Settings 中配置提供商 API Key 或支持的 OAuth 流程。凭据应保留在
应用的本地安全存储或 Pi 支持的运行时中；不要把凭据写入 shell 历史、源码、
Issue 或测试夹具。

## 验证与打包

主要的本地验证命令：

```sh
npm run typecheck
npm run lint
npm test
npm run smoke
npm run e2e
npm run build
```

由于 `better-sqlite3` 和 `node-pty` 包含原生代码，打包需要针对目标平台：

```sh
CSC_IDENTITY_AUTO_DISCOVERY=false npm run dist:dir
npm run smoke:packaged
npm run e2e:packaged
```

`.github/workflows/verify.yml` 会在 macOS 和 Windows 上运行源码与打包检查。
签名和公证属于依赖发布环境的独立步骤。

## 本地优先与安全边界

ZoMi 的正常请求路径是：

```text
ZoMi Desktop → 本地应用服务 → Pi 公共 SDK → 用户选择的提供商
```

渲染进程使用 context isolation、沙盒 preload、最小化的类型化 IPC bridge 和
运行时校验。文件系统、进程、Git、MCP、Preview、安全存储和 Pi 操作都留在
主进程服务中。工作区路径会被规范化和检查，子进程继承的环境会被过滤，凭据
值不会进入渲染器状态、元数据或日志。

Pi 是外部代理引擎。ZoMi 通过 `packages/pi-adapter` 集成已安装的公共
`@earendil-works/pi-coding-agent` 包，不 fork Pi、不修改 `node_modules`，
也不把 CLI 终端文本解析作为主要 API。

## 仓库结构

| 路径 | 用途 |
| --- | --- |
| `src/main/` | Electron 主进程与特权应用服务 |
| `src/preload/` | 沙盒化、类型化的渲染器桥接层 |
| `src/renderer/` | React 桌面界面 |
| `src/shared/` | 领域契约与共享类型 |
| `packages/pi-adapter/` | 公共 Pi SDK 的适配边界 |
| `tests/` | 单元、集成和 Electron 相关验证 |
| `docs/` | 架构、决策、状态与 UI 证据 |
| `.github/` | CI、Issue 表单、PR 模板和依赖更新策略 |

## 参与贡献

提交 Pull Request 前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。不要提交
`node_modules/`、`out/`、`dist/`、本地 SQLite、`.env` 文件、私钥、提供商
凭据或机器相关日志。安全问题请按 [SECURITY.md](SECURITY.md) 报告，不要
直接发公开 Issue。

## 许可证

ZoMi 使用 MIT 许可证，详见 [LICENSE](LICENSE)。依赖和 Pi 包属于独立作品，
分别遵循各自的许可证条款。
