---
description: "Experimental Web plugin that saves panel widths and right-panel presentation in browser local storage."
kind: "package-reference"
---

# @deepseek-ai/dsh-experimental-client-ui-layout-persistence

English | [中文](README.zh.md)

## Summary

Keeps the Web frame's layout across reloads. A single local-storage record holds the left sidebar width and open state, the right panel width, and its open and manual fullscreen preferences. The center uses the remaining space.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Add the row below to the Web profile's `cordis.patch.yml`. Its row id and settings namespace are both `layout`. Change preferences under Settings → General → Frame layout.

| Field | Default | Meaning |
| --- | --- | --- |
| `framePersistence` | `local` | `local` restores the frame and saves changes in this browser. `off` uses Session presentation and stops frame reads and writes. |
| `defaultRightPanel` | `collapsed` | Initial presentation if the record lacks a right-panel preference. Use `collapsed`, `expanded`, or `fullscreen`. |
| `minPaneWidth` | `264` | Floor in pixels for a nonzero saved width, applied before the layout's own clamps. |

A saved sidebar of `0` stays closed and a saved right-panel width of `null` stays unset.

Switching to `off` cancels pending saves and releases the shared right-panel preference. Widths already in memory stay until reload. Switching back to `local` applies `defaultRightPanel` and resumes saving from the current widths.

### Minimal configuration

```yaml
- insert:
    - id: layout
      name: '@deepseek-ai/dsh-experimental-client-ui-layout-persistence'
```

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The record at `dsh.frame-layout.v1` holds the two widths and an optional `rightPanel` with `expanded` and manual `mode`. Width-only records use the configured default presentation. The plugin reads once after the settings become ready, applies `minPaneWidth` and restores the preferences before responsive layout. It batches writes over 200 ms and flushes pending changes when the browser hides the page for navigation or reload.

A malformed or unsupported record is discarded with one warning and the frame uses its defaults. Storage errors leave the frame usable in memory. A later change can retry a failed write.

The frame preference applies across Session switches. Tabs, splits, ratios and floating panels belong to the [right sidebar](../../client/ui-sidebar-right/README.md#state). Automatic fullscreen and temporary changes in available space affect only rendering.

| File | Responsibility |
| --- | --- |
| `src/index.ts` | Host `Config` and the settings registration |
| `src/settings.ts` | Namespace, defaults, and the settings type |
| `src/client/index.ts` | Settings registration and browser lifecycle |
| `src/client/FrameLayoutSettings.tsx` | Localized settings form |
| `src/client/persistence.ts` | Restore once, debounced save, mode changes |
| `src/client/storage.ts` | Key, version, validation, and serialization |

</details>

<a id="further-exploration"></a>
## Further Exploration

- [`@deepseek-ai/dsh-client-ui-layout`](../../client/ui-layout/README.md) — owns the frame geometry this package saves and restores.
- [`@deepseek-ai/dsh-client-ui-sidebar-right`](../../client/ui-sidebar-right/README.md) — owns the right panel's per-Session state.

-----

<a id="model-experience"></a>
## Model Experience

None, as these preferences only affect what the browser displays.

#### KV Cache effect

No effect. The package never constructs a model request and never mutates a prompt.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Experimental.** The package carries no product-support commitment and is not mounted by the default Web bundle.
- **Per browser profile.** Local storage is per origin, so the layout does not follow the user across browsers or devices.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
