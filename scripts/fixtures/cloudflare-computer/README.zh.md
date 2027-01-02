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
| VFS 写入、读取与持久化 | 本地进程重启后仍能读取固定内容 | 不同定时调用均读到了相同的字节。尚未测试驱逐和重启 |
| VFS 带前置条件的操作和挂载一致性 | 待验证 | 固定文件的双向同步通过。尚未测试前置条件和并发操作 |
| Codemode | 固定模块通过 Worker Loader 读取 VFS 文件。配置限制为只读并禁用出站网络 | 固定模块在两次定时调用中均读取到相同的 VFS 字节 |
| Worker Shell | 作为单独的实验性后端发布 | 未测试 |
| Container FUSE | 作为实验性后端发布 | 挂载类型为 `fuse`。固定命令以 UID 0 运行 |
| Remote exec | 作为实验性后端发布 | 未测试 |
| 句柄消费、取消、进程停止和同步 | 待验证 | 一次执行完成并确认了同步和读回。尚未测试取消与丢失 |
| 出站网络和文件系统隔离 | 待验证 | 未测试 |
| 资源清理 | 待验证 | 已删除临时 Worker、Container 应用和镜像标签 |
| 运行时限制、计费用量和延迟 | 待验证 | 未测试 |

在 Workers Paid 上部署的私有 Worker 使用同一 SDK 和兼容配置。第一次定时调用中，VFS 依次返回 404、204 和 200，Codemode 返回 200 和相同的字节。下一次调用未重写文件，两条路径均读到了这些字节。绑定到已部署 Durable Object 的独立 Wrangler 远程预览也通过了首次写入与两项读取测试。已删除私有 Worker 并确认其不存在。Workers Paid 启用前的部署尝试曾返回 Cloudflare 错误 `10195`。

Linux 探针使用固定到 `sha256:3e1ae7dbfbc1c690f5aa00899949be302e41e49218cf56c796ed46a2015673c7` 的镜像、`FUSE_MOUNT=fuse`、一个 `lite` 实例，以及 SDK 的 `none` 出站网络模式。运行时报告了 FUSE 挂载。一次固定命令的退出码为 0，推送两项、拉取一项，同步完成且没有跳过任何条目。SDK 读回了完全一致的合成输出。探针确认 Container 已停止，并验证 Worker、Container 应用与镜像标签已删除。

固定 Linux 命令以 UID 0 运行。此配置不满足 #162 的非 root 要求。守护进程隔离、出站网络拒绝、带前置条件的更新、取消以及丢失后的恢复仍未验证。在新的探针通过这些要求之前，Linux provider 保持禁用。
