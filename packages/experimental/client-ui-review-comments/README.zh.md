---
description: "在 Web 审阅标签页为轮次对比添加评论，并将评论合并为一条消息发送。"
kind: "package-reference"
---

# @deepseek-ai/dsh-experimental-client-ui-review-comments

[English](README.md) | 中文

## 概述

在文件对比的新旧两侧添加评论。浏览器保留草稿，你可以将同一轮次、不同文件的评论合并为一条消息发送。评论指向审阅时的快照，而不是文件的当前内容。

## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与推迟事项](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

启用代码工作视图，然后打开某一轮次的改动审阅。选择行操作以输入评论。若要评论多行，请在输入前选择**选择行范围**，再选择同一文件同一侧的另一端。审阅区列出该轮次的草稿，你可以在此编辑、移除或批量发送评论。

发送被拒绝或结果未确认时保留草稿。若结果未确认，请查看原会话及其队列，再决定是否重发。审阅区不会自动重试。选择**浏览可评论的行**，可通过键盘进入行号栏，再用上、下方向键或 Home、End 移动。按 Enter 编辑；按 Escape 将焦点移回对应行或导航按钮。

### 最小配置

将插件条目添加到包含[交付项](../../client/ui-deliverables/README.zh.md)的 Web 配置。默认 Web 配置不加载此插件。

```yaml
- id: reviewComments
  name: '@deepseek-ai/dsh-experimental-client-ui-review-comments'
```

在审阅区打开**审阅评论设置**以编辑两项偏好。设置适用于当前浏览器和来源，不属于某个会话或 YAML 配置。

| 字段 | 默认值 | 含义 |
|---|---|---|
| `includeHunkContext` | `true` | 包含所选端点附近的快照片段和差异块头，片段长度有限。 |
| `maxCommentsPerBatch` | `50` | 一条消息可包含的评论数上限，必须为正整数。 |

编辑器将单条评论限制在 2,000 个 Unicode 码点以内。超出评论数上限或 UTF-8 文本超过 64 KiB 时，发送会被拒绝且草稿不会移除。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

行号栏和审阅区共享以会话为范围的草稿存储。浏览器保存草稿文本和快照坐标。草稿键区分对比、文件、新旧侧和包含端点的行范围。存储无法读写时，审阅区会提示编辑仅保留在内存，并要求重新读取后再应用。已损坏的数据未经确认不会被覆盖。

发送操作使用发起时会话的 Conversation 服务，并持有该客户端会话实例直至提交完成。调用 Conversation 前，审阅区会保存已提交草稿版本的发送保护记录。收到确认回执后，在同一次写入中清除保护记录并仅移除这些草稿版本。回执丢失、插件卸载或清理失败时，保护记录会保留。再次发送前，请按审阅区提示核对原会话和队列。

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [交付项](../../client/ui-deliverables/README.zh.md#the-review-tab)——快照对比及其操作插槽。
- [会话](../../client/ui-conversation/README.zh.md)——普通提示词的排队发送路径。

-----

<a id="model-experience"></a>
## 模型体验

### 审阅评论提示词

#### 模型看到的内容

批量发送会添加一条普通 `user/message`，包含审阅轮次、各文件路径、新旧侧、行范围、评论文本以及可选的快照片段。编辑未发送草稿不会修改会话日志，也不会调用模型。

#### Token 影响

每次发送都会向输入添加整理后的评论及所选片段。插件不添加系统提示词章节或工具 Schema。

#### KV Cache 影响

插件不修改提示词前缀或缓存策略。提交的审阅消息进入普通会话历史。

## 已知限制与推迟事项

<a id="known-limitations-and-deferred-work"></a>

- 只有浏览器本地存储可写时，草稿才在当前浏览器和来源下保留。草稿不会在设备间共享，也不会附到后续轮次。
- 请一次仅在一个标签页使用审阅评论。同源的独立标签页之间，保护记录的写入不是原子操作。发送需要本地存储可用，而仅在内存中的编辑可能因重新加载而丢失。

-----

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文——点击展开</summary>

无。

</details>
