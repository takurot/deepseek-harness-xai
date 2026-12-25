---
description: "Annotate a turn comparison in the Web review tab and send the comments in one message."
kind: "package-reference"
---

# @deepseek-ai/dsh-experimental-client-ui-review-comments

English | [中文](README.zh.md)

## Summary

Comment on either side of a turn's file comparison. Keep drafts in this browser and send one message for all the comments on that turn, even when they cover different files. The comments refer to the reviewed snapshot, not the file as it looks now.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Open a turn's changed-files review with Coding View enabled. Choose a line action to enter a comment. To comment on a range, choose **Select a range** before typing, then choose the other end on the same side of the same file. The review tray lists the turn's drafts; use it to edit or remove a comment or to send the batch.

A rejected or unconfirmed send keeps the drafts. If delivery is unconfirmed, check the original conversation and its queue before deciding whether to send again. The review does not retry on its own. Use **Navigate comment lines** to enter the gutter by keyboard, then use Up, Down, Home, or End to move. Press Enter to edit; Escape returns focus to the line or the navigation button.

### Minimal configuration

Add the plugin row to a Web profile that includes [Deliverables](../../client/ui-deliverables/README.md). The shipped profile does not mount it by default.

```yaml
- id: reviewComments
  name: '@deepseek-ai/dsh-experimental-client-ui-review-comments'
```

Choose **Review comment settings** in the tray to edit both preferences. They apply to this browser and origin, not an individual Session or a YAML profile.

| Field | Default | Meaning |
|---|---|---|
| `includeHunkContext` | `true` | Include bounded snapshot excerpts and hunk headers near the selected endpoints. |
| `maxCommentsPerBatch` | `50` | Positive whole number of comments allowed in one message. |

The editor limits each comment to 2,000 Unicode code points. The send action rejects a batch over the comment limit or with more than 64 KiB of UTF-8 text, without removing drafts.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The gutter and tray share one Session-scoped draft store. It saves draft text and snapshot coordinates in browser storage. A draft key distinguishes the comparison, file, side, and inclusive line range. If storage cannot be read or written, the tray shows edits held in memory and asks you to retry reading before applying them. Damaged saved data is never overwritten without confirmation.

The send action borrows the initiating Session's scoped Conversation service and retains that Client generation until settlement. Before calling Conversation, the review saves a guard for the submitted revisions. A confirmed receipt clears that guard and removes only those revisions in the same storage write. A lost receipt, plug-in unload, or failed cleanup leaves the guard in place. The tray asks you to check the original queue and conversation before unlocking another send.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Deliverables](../../client/ui-deliverables/README.md#the-review-tab) — snapshot comparisons and their action slots.
- [Conversation](../../client/ui-conversation/README.md) — the ordinary queued prompt path.

-----

<a id="model-experience"></a>
## Model Experience

### Review comment prompt

#### What the model sees

Sending a batch adds one ordinary `user/message` with the reviewed turn, each file path, the old or new side, the line range, the comment text, and optional snapshot excerpts. Editing an unsent draft does not change the Session log or call a model.

#### Token effect

Each send adds the formatted comments and any included excerpts to the input. There is no new system prompt section or tool schema.

#### KV Cache effect

The plugin does not change prompt prefixes or cache policy. A submitted review becomes part of the ordinary conversation history.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Drafts only persist in this browser and origin when local storage is writable. They are not shared with other devices or reattached to later turns.
- Use review comments from one tab at a time. Guard writes are not atomic across independent tabs sharing the same origin. Storage must be available to send, and edits held only in memory can be lost on reload.

-----

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
