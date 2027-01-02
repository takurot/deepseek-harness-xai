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
| VFS write, read, persistence | Fixed content survives a local process restart | Exact bytes survived separate scheduled invocations. Eviction and restart remain untested |
| VFS guarded operations and mount coherence | Pending | Fixed files synchronized in both directions. Guards and concurrent operations remain untested |
| Codemode | Fixed module reads the VFS fixture through the Worker Loader with read access and outbound networking disabled in configuration | Fixed module read the exact VFS bytes in two scheduled invocations |
| Worker Shell | Published as a separate experimental backend | Not tested |
| Container FUSE | Published as experimental | Mounted as `fuse`. The fixed command ran as UID 0 |
| Remote exec | Published as experimental | Not tested |
| Handle consumption, cancellation, quiescence, and sync | Pending | One completed result with confirmed sync and readback. Cancellation and loss remain untested |
| Egress and filesystem confinement | Pending | Not tested |
| Resource cleanup | Pending | Temporary Workers, Container application, and registry tag removed |
| Runtime limits, billing usage, and latency | Pending | Not tested |

A private deployment using Workers Paid and the same SDK and compatibility configuration returned VFS statuses 404, 204, and 200 on its first scheduled invocation. The Codemode call returned 200 with the same bytes. The next invocation read those bytes through both paths without rewriting the file. A separate Wrangler remote preview bound to the deployed Durable Object also passed the initial write and both read tests. The private Worker was deleted and its absence confirmed. The earlier deployment attempt returned Cloudflare error `10195` before Workers Paid was active.

The Linux probe used an image pinned to `sha256:3e1ae7dbfbc1c690f5aa00899949be302e41e49218cf56c796ed46a2015673c7` with `FUSE_MOUNT=fuse`, a single `lite` instance, and SDK egress mode `none`. The runtime reported a FUSE mount. One fixed command returned exit 0, pushed two entries, pulled one, and reported complete sync with zero skipped entries. The SDK read back the exact synthetic output. The probe confirmed the Container stopped and verified deletion of the Worker, Container application, and registry tag.

The fixed Linux command ran as UID 0. This configuration fails the non-root requirement in #162. Daemon separation, network denial, guarded updates, cancellation, and recovery after loss remain unverified. Keep the Linux provider disabled until those requirements pass in a new probe.
