---
description: "实验性 Web 插件：在浏览器本地存储中保存面板宽度和右侧面板的呈现状态。"
kind: "package-reference"
---

# @deepseek-ai/dsh-experimental-client-ui-layout-persistence

[English](README.md) | 中文

## 概述

重新加载后恢复 Web 界面框架的布局。浏览器本地存储中的一条记录保存左侧栏的宽度和开关、右侧面板的宽度和开关，以及手动全屏偏好。中栏使用剩余空间。

## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延后工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用此包

将下方的行加入 Web profile 的 `cordis.patch.yml`。行 id 与设置命名空间均为 `layout`。在「设置 → 通用 → 框架布局」中修改偏好。

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `framePersistence` | `local` | `local` 在此浏览器恢复框架并保存变化。 `off` 使用 Session 的呈现方式并停止读写框架布局。 |
| `defaultRightPanel` | `collapsed` | 记录中没有右侧面板偏好时的初始状态。可选 `collapsed`、`expanded` 或 `fullscreen`。 |
| `minPaneWidth` | `264` | 非零已保存宽度的像素下限，在布局自身的限制之前应用。 |

已保存的侧边栏为 `0` 时保持关闭，右侧面板宽度为 `null` 时保持未设置。

切换为 `off` 会取消待执行的保存并释放共享的右侧面板偏好。内存中的宽度保留到重新加载。切回 `local` 时应用 `defaultRightPanel`，并从当前宽度开始保存。

### 最小配置

```yaml
- insert:
    - id: layout
      name: '@deepseek-ai/dsh-experimental-client-ui-layout-persistence'
```

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

本地存储键 `dsh.frame-layout.v1` 下的记录保存两侧面板宽度，可选的 `rightPanel` 保存 `expanded` 和手动 `mode`。只含宽度的旧记录采用配置中的默认呈现方式。设置就绪后读取一次，应用 `minPaneWidth`，然后在计算响应式布局前恢复偏好。插件在 200 毫秒内合并写入，并在浏览器因导航或重新加载而隐藏页面时写入待保存的值。

记录损坏或版本不受支持时，插件丢弃该记录，发出一条警告，并使用默认布局。存储错误发生后，当前布局仍可在内存中使用。下次变更可以重试写入。

切换 Session 时继续使用框架偏好。标签、分栏、比例和浮窗由[右侧栏](../../client/ui-sidebar-right/README.zh.md#state)按 Session 保存。自动全屏和空间不足时的临时调整只影响渲染。

| 文件 | 职责 |
| --- | --- |
| `src/index.ts` | Host `Config` 与设置注册 |
| `src/settings.ts` | 命名空间、默认值和设置类型 |
| `src/client/index.ts` | 设置注册和浏览器生命周期 |
| `src/client/FrameLayoutSettings.tsx` | 本地化设置表单 |
| `src/client/persistence.ts` | 一次恢复、防抖保存、模式切换 |
| `src/client/storage.ts` | 键、版本、校验和序列化 |

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [`@deepseek-ai/dsh-client-ui-layout`](../../client/ui-layout/README.zh.md) — 持有本包保存和恢复的框架几何尺寸。
- [`@deepseek-ai/dsh-client-ui-sidebar-right`](../../client/ui-sidebar-right/README.zh.md) — 持有右侧面板按 Session 的状态。

-----

<a id="model-experience"></a>
## 模型体验

无，因为这些偏好只影响浏览器显示。

#### KV 缓存影响

无影响。本包从不构造模型请求，也从不修改提示词。

## 已知限制与延后工作

<a id="known-limitations-and-deferred-work"></a>

- **实验性。** 本包不承诺产品支持，默认 Web 包也不挂载它。
- **按浏览器配置。** 本地存储按源隔离，布局不会跟随用户跨浏览器或设备。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作背景——点击展开</summary>

无。

</details>
