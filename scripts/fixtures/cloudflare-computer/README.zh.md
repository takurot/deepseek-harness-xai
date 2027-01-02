# Cloudflare Computer 可行性探针

[English](README.md) | 中文

此 fixture（测试前置数据）为 [Issue #162](https://github.com/takurot/deepseek-harness-xai/issues/162) 验证已发布的 Cloudflare Computer SDK。它使用一个以 SQLite 为存储的 Durable Object、一个固定的合成文本文件，以及一个通过 Codemode 后端读取该文件的固定 JavaScript 模块。Worker 不接受调用方传入的路径、文件内容、工作区标识符、命令或模块。仓库中的配置禁用了公开的 Workers 子域和预览 URL。

## 本地验证

使用 Node 24.9 或更高版本。在此目录安装锁定的依赖，并使用全新的本地存储目录启动 Wrangler。如果示例路径已有数据，请选择未使用的路径。

```sh
npm ci --no-audit --no-fund
WRANGLER_SEND_METRICS=false npx --no-install wrangler dev --local --ip 127.0.0.1 --port 19162 --persist-to .wrangler/probe-state
```

在第二个终端运行 fixture 测试。写入测试先确认文件不存在。Codemode 测试验证模块能读取同一文件的字节。

```sh
node --test vfs.test.mjs
```

停止 Wrangler，使用同一存储目录重启，然后只运行读取测试。

```sh
node --test --test-name-pattern='reads the persisted synthetic file' vfs.test.mjs
```

## 能力证据

锁文件固定了已发布的 SDK 和 Wrangler 版本。本地 Worker 使用[上游发布版本示例](https://github.com/cloudflare/computer/tree/%40cloudflare%2Fcomputer%400.11.6/examples/container)中的兼容日期和 Node 兼容标志。

| 能力 | 本地证据 | 实际环境结论 |
| --- | --- | --- |
| VFS 写入、读取与持久化 | 本地进程重启后仍能读取固定内容 | 未测试 |
| VFS 带前置条件的操作和挂载一致性 | 待验证 | 未测试 |
| Codemode | 固定模块通过 Worker Loader 读取 VFS 文件。配置限制为只读并禁用出站网络 | 部署遭拒绝，错误 `10195` |
| Worker Shell | 作为单独的实验性后端发布 | 未测试 |
| Container FUSE 和 remote exec | 作为实验性后端发布 | 未测试 |
| 句柄消费、取消、进程停止和同步 | 待验证 | 未测试 |
| 出站网络、文件系统隔离与清理 | 待验证 | 未测试 |
| 运行时限制、计费用量和延迟 | 待验证 | 未测试 |

Codemode 探针上传时，该账户未通过 Dynamic Workers 的套餐检查，Cloudflare 返回错误 `10195`。此次部署尝试未运行 Codemode。

Linux 候选方案需要固定最终部署镜像和实际的 FUSE 挂载。computerd 基础镜像摘要标识该构建的一项输入。实际环境验证须确认隔离能力，并分别观察命令终止、进程停止和同步。后续 provider 实现须以实际环境结果为前提。
