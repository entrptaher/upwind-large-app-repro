# Upwind large-route reproduction

A synthetic Next.js App Router project for investigating two independent limits. One build has too much shared startup code. Another fits its shared code but has several large groups of routes with overlapping imports. The dependencies are public npm releases. All routes and payloads are generated locally.

## Run

Use a standalone directory outside any existing project. Use Linux x64, Node 24.22.1 and npm with the included lockfile for the closest match. Allow about 12 GiB free on disk, 16 GiB of available memory and a few minutes. No credentials, database, Cloudflare account, server or deploy command required.

```sh
npm ci --no-audit --no-fund
node check.mjs
node check.mjs full full-single heavy cluster-single
```

The first command after installation checks a passing control, the failing shared build and the passing variant with a lighter startup hook. The second checks the larger profiles. Each runs the real `upwind build --report` with Next 16.5.3, React 19.3.1 and Upwind 0.11.0. The checker returns zero when it observes the expected results, including expected audit refusals. An unrelated build error fails the check.

To see the raw error or use a locally modified adapter, generate just one case and run the CLI directly. A nonzero exit is expected for the two cases below.

```sh
node generate.mjs shared
npm run build
node generate.mjs full
npm run build
```

The generator replaces its own `app/`, `payload/`, `public/`, `instrumentation.js` and `upwind.json` on the next invocation. Keep edits elsewhere. Use a separate extracted copy for each parallel build. The adapter, its audits and its limits are unmodified.

## What to look for

| Case | Expected behavior on the pinned release |
| --- | --- |
| small | Build succeeds. Eight tiny GET + POST handlers exercise the same wiring. |
| shared | Automatic splitting refuses. The estimate is 100.5 MiB in every Worker, including 78.3 MiB attributed to instrumentation. |
| isolated | Removing the extra startup import yields a successful automatic split into three Functions. |
| full | Automatic splitting refuses. 230 of 749 route units are too large. The shared estimate is 51.8 MiB. The three heaviest generated chunks are 112.5, 109.2 and 101.2 MiB. |
| full-single | The same full app with splitting disabled. The adapter measures a 419.6 MiB server bundle. |
| heavy | A dynamic page and 104 GET + POST handlers import the same lookup. Upwind reports a 112.5 MiB chunk shared by 104 routes. |
| cluster-single | 104 build entries including a dynamic page, generated to measure a 285.4 MiB server bundle in isolation. |

For either single-Function measurement use `node generate.mjs full --single` or `node generate.mjs cluster --single` before `npm run build`. These are diagnostic controls with `functions.split=false`. The default runs leave splitting to Upwind.

## How to interpret it

- These are independent profiles calibrated to rounded aggregate measurements from different builds. No single build had all the listed measurements. MiB refers to uncompressed bytes divided by 1,048,576.
- The generator emits deterministic 256 KiB JS modules, smaller final blocks, a server startup hook with a transitive dynamic import, a not-found page and, for the large profiles, 691 synthetic public files totaling 11.9 MiB. Each handler exports both HTTP methods from one dependency graph. The full graph uses seven artificial groups of handlers. Imports overlap within each group. Payload content is inert. No original source, package inventory, trace, filenames, route names, source maps or application data are needed.
- The full case targets the earlier total size and count of heavy units. The original count came from a route-weight threshold. The count here is the adapter's over-limit diagnostic. The shared case targets a separate, later instrumentation failure. The isolated control deliberately removes only that pressure. In the original workload, further heavy routes remained after the hook was removed.
- The 285.4 MiB case measures a constructed group. It does **not** establish that Upwind automatically chooses the same partition, estimates a private dependency graph identically or offloads the same page bodies. The two presentations of the lookup in the page and handler chunks are useful when investigating duplication. An oversized indivisible route can be a valid refusal.
- Useful investigations include identifying the import chain that makes a dependency shared, distinguishing shared code from route-only code, and accounting for duplicate bytes across App Router page and route-handler bundles. Try changing one import at a time and comparing the reports. The checker is a baseline for the pinned release. An improved adapter can legitimately change the outcome.

## Separate native-target examples

`node upwind-native-repro.mjs` demonstrates the spread argument limit with 132,672 paths and the difference between executable imports and import-like text. It is a dependency-free illustration of two packaging patterns. It does not invoke the adapter. The other cases above all invoke Upwind.
