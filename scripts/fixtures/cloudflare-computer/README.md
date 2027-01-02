# Cloudflare Computer feasibility probe

English | [中文](README.zh.md)

This fixture exercises the published Cloudflare Computer SDK for [Issue #162](https://github.com/takurot/deepseek-harness-xai/issues/162). It uses one SQLite-backed Durable Object, one fixed synthetic text file, and one fixed JavaScript module that reads the file through the Codemode backend. The Worker accepts no paths, file contents, workspace identifiers, commands, or modules from callers. The checked-in configuration disables the public Workers subdomain and preview URLs.

## Local verification

Use Node 24.9 or later. In this directory, install the locked fixture dependencies and start Wrangler with a fresh directory for local storage. Choose an unused path if the example path already contains data.

```sh
npm ci --no-audit --no-fund
WRANGLER_SEND_METRICS=false npx --no-install wrangler dev --local --ip 127.0.0.1 --port 19162 --persist-to .wrangler/probe-state
```

In a second terminal, run the fixture tests. The write test checks that the file is absent before writing it. The Codemode test verifies that the module can read those same bytes.

```sh
node --test vfs.test.mjs
```

Stop and restart Wrangler with the same persisted state directory, then run the read test without the write test.

```sh
node --test --test-name-pattern='reads the persisted synthetic file' vfs.test.mjs
```

## Capability evidence

The lockfile pins the published SDK and Wrangler. The local Worker uses the compatibility date and Node compatibility flag from the [upstream release example](https://github.com/cloudflare/computer/tree/%40cloudflare%2Fcomputer%400.11.6/examples/container).

| Capability | Local evidence | Live disposition |
| --- | --- | --- |
| VFS write, read, persistence | Fixed content survives a local process restart | Not tested |
| VFS guarded operations and mount coherence | Pending | Not tested |
| Codemode | Fixed module reads the VFS fixture through the Worker Loader with read access and outbound networking disabled in configuration | Deployment rejected with `10195` |
| Worker Shell | Published as a separate experimental backend | Not tested |
| Container FUSE and remote exec | Published as experimental backends | Not tested |
| Handle consumption, cancellation, quiescence, and sync | Pending | Not tested |
| Egress, filesystem confinement, and cleanup | Pending | Not tested |
| Runtime limits, billing usage, and latency | Pending | Not tested |

Deployment of the Codemode probe returned Cloudflare error `10195` because the account did not qualify for Dynamic Workers at upload time. No Codemode runtime executed in that deployment attempt.

The Linux candidate needs a pinned final deployment image and a real FUSE mount. The computerd base image digest identifies an input to that build. Live validation must establish confinement and compare command termination, confirmed process stop, and synchronization independently. Keep provider implementation gated on the live result.
