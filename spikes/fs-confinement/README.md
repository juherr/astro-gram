# Spike: a reusable filesystem confinement library? (#169)

Time-boxed research for [#169](https://github.com/juherr/astro-gram/issues/169), recorded as
[ADR-0013](../../docs/adr/0013-path-guard-and-an-external-astro-confinement-module.md) (proposed). This
folder is evidence, not part of the package: it is outside `files`, the vitest projects, the
`tsconfig.json` program and `bun.lock`, and changes no gate or confinement rule.

**The spike's own recommendation** was no extraction and no new dependency: the generic part of
astro-gram's confinement is a four-line function and one pattern repeated four times, and what is
large and hard is Astro- and Vite-specific.

**The maintainer's decision** (2026-12-15), recorded in ADR-0013: a library that works is
preferred whatever its age, so `@osdlc/path-guard` provides the generic part; `..` is refused in
image values (the known corpus has none); and the Astro and Vite rules move to an optional,
external package, to be proposed upstream to Astro.

## Run it

```bash
bun install                      # at the repository root: the spike imports src/paths.ts
cd spikes/fs-confinement
npm ci                           # its own lockfile, exact pins
node run.ts --race 10000         # prints the Markdown of results/linux-x64.md
FS_SAFE_NATIVE_MODE=require node run.ts --race 10000   # as recorded: fs-safe's native addon required
```

Needs Node ≥ 22.23.4 (type stripping), `mkfifo`, and Go ≥ 1.24 for the `os.Root` column (skipped
without `go`). Everything is built under a fresh `os.tmpdir()` directory and removed afterwards;
nothing is committed as a fixture, no link, FIFO or hard link. About 20 s on 4 cores. Delete this
folder's `node_modules/` before `uvx reuse lint`, which otherwise lists the installed files.

| File | What it is |
|---|---|
| `corpus.ts` | the 27 synthetic cases, built at runtime, derived from the #111 / #138 regressions; reusable by #96 |
| `candidates.ts` | one adapter per candidate behind a single operation: a confined read of an untrusted path |
| `run.ts` | the matrix: confined reads, concurrent mutation, discovery, lexical primitives, the URL boundary |
| `swapper.ts` | the hostile concurrent writer of the race scenario (a child process) |
| `go/main.go` | Go's `os.Root`, as the API reference |
| `results/linux-x64.md` | the recorded run (Linux 6.18 x64, ext4, Node 22.23.5, Go 1.24.7) |

## Threat model

- **Untrusted**: the content of the site's repository below `base`, as a pull request can change
  it: recipe text and frontmatter (`image`), `@use` specifiers, `.gram/config.yaml`, file and
  folder names, and committed symbolic links (Git stores them; it does not store hard links,
  FIFOs, devices or sockets).
- **Trusted**: the loader options and `base`, `astro.config.*`, the Astro project root and
  `publicDir`, `node_modules`, the build machine and the user running the build.
- **In scope**: a stable filesystem during the build, i.e. the content above checked out once.
- **Out of scope**: a concurrent hostile process mutating the tree during the build (it already
  runs code as the build user), process isolation, and resource exhaustion beyond the disk walk
  that ADR 0012 closed.
- **What no path check can guarantee**: a consumer that reopens a validated path later (Vite,
  `astro:assets`, `sharp`) sees whatever is there then; a hard link is the outside file itself;
  bind mounts and other mount tricks; case-insensitive and normalising filesystems (APFS, NTFS)
  where two spellings name one file; Windows reparse points, 8.3 names and device names.

## Inventory of astro-gram's checks

| Where | Check | Generic or specific |
|---|---|---|
| `src/paths.ts` `isInside` | lexical containment of two real paths (`path.relative`) | generic |
| `src/compile.ts` `host.read` | `realpath(uri)` inside `realpath(base)`, then `readFile(real)`; Gram confines `@use` lexically first | generic pattern, Gram-specific diagnostics (`ASTRO_GRAM_PATH_OUTSIDE_ROOT` at the `@use`) |
| `src/config.ts` `readGramConfig` | same pattern for `.gram/config.yaml` | generic pattern |
| `src/image.ts` `recipeImage` (relative and bare) | character grammar, no `..` in bare values, lexical check before any probe, existence, real path inside the real base, `./` prefix | lexical + real path generic; grammar, `./` and alias refusal Vite-specific |
| `src/image.ts` `projectImage` (`/…`) | `/@` refused, `publicDir` first without fallback, then `root`, then existing absolute paths refused | Vite resolution order: specific |
| `src/paths.ts` `astroFindsFilePath`, `src/loader.ts` `syncFile` / `keptEntry` | the recipe path survives Astro's `new URL(filePath, root)` round trip | Astro-specific |
| `src/loader.ts` `listRecipes` | tinyglobby `followSymbolicLinks: false` | generic (discovery) |
| `src/loader.ts` watcher, `keptEntry` | only paths inside `base` are watched; a kept entry is dropped when its image is now refused | Astro dev-specific |

The real-path pattern is written four times (`compile.ts`, `config.ts`, twice in `image.ts`),
each with `realpath(root).catch(() => root)`. Everything else is about how Astro and Vite read a
value, which a filesystem library cannot know.

## Results (Linux x64)

Full tables in [`results/linux-x64.md`](results/linux-x64.md). Static cases (27):

| Candidate | Leaks | Hangs | Allowed cases refused | Notes |
|---|---|---|---|---|
| astro-gram (`isInside` + `realpath`) | 1 (hard link ⚠) | 1 (FIFO) | 0 | passes every link, prefix, `..` and absolute case |
| `is-path-inside` 4.0.0 (lexical only) | 5 | 1 | 0 | same text check as `isInside` (but `false` for the root itself); no link resolution, by design |
| `@osdlc/path-guard` 0.3.1 | 1 (hard link ⚠) | 0 | 1 (`sub/../a.txt`) | refuses every `..` segment and absolute input; non-blocking open, `isFile` check |
| `@openclaw/fs-safe` 0.29.0, `follow-within-root` | 0 | 0 | 0 | refuses hard links (link count); defaults refuse every symlink |
| Node permission model (`--allow-fs-read`) | 5 | 0 | 0 | follows links out of the granted tree; process-wide |
| Go 1.24 `os.Root` | 1 (hard link ⚠) | 0 | 1 (absolute link inside) | refuses absolute link targets |

Concurrent mutation (a child process flips `sub` between a directory and a link outside; 10 000
reads each, Linux 6.18, 4 cores; the recorded run, counts vary between runs):

| Candidate | Outside file returned |
|---|---|
| astro-gram | 433 (and deterministically when the swap falls between check and read) |
| `is-path-inside` (lexical only) | 1 792 |
| `@osdlc/path-guard` `readContainedFile` | 9 (its TSDoc documents this window) |
| `@openclaw/fs-safe`, native addon loaded, `FS_SAFE_NATIVE_MODE=require` | 5 (`follow-within-root`), 4 (defaults); 16 and 6 in an earlier run |
| Go `os.Root` | 0 |

The fs-safe result contradicts its README's "Linux `openat2` opens are kernel-atomic" for
`Root.readText` on this machine (`openat2` itself works here); the cause was not investigated
within the time box. It is not reported upstream: per #169, any report waits for the disclosure
decision of #149, through fs-safe's private channel (its `SECURITY.md`).

Discovery: tinyglobby with `followSymbolicLinks: false` (the loader), `node:fs/promises` `glob`
(Node 22.23) and fs-safe's `Root.walk` (`skip`) list only the real file; tinyglobby's defaults
list files outside through `out` and the `up` cycle; Go's `fs.WalkDir` lists the links as entries
without entering them.

The URL boundary table shows why the Astro adapter must keep its own check: every
`%2e%2e`/`?`/`#`/`%2F` recipe path passes any filesystem containment check, and only the round trip
of `astroFindsFilePath` refuses it.

### Findings about astro-gram

1. **A FIFO hangs the build** (C20). `readFile` on a FIFO blocks a libuv thread until a writer
   appears, and the process cannot even exit (shutdown joins the thread). The recipe glob does
   not list a FIFO, but a `@use`d module or `.gram/config.yaml` can be one, so can a directory
   named `x.gram` (refused with `EISDIR`, not a hang). Git cannot commit a FIFO, so a contributed
   recipe cannot plant one: robustness, not an escape.
2. **Check, then read by path** (race table). Out of scope by the threat model, and the read
   uses the real path, not the original spelling, so `link/..` (C14) and a link swapped at the
   leaf are not exploitable; but a parent directory swapped between `realpath` and `readFile` is.
   Reading through a handle opened non-blocking and verified (`fstat` `dev`/`ino` against the
   real path, `isFile()`) would close the leaf case and shrink the window, as path-guard does.
3. **Hard links** pass every path check (C22), as expected: not committable, documented only.
4. **`link/..`** (C14): `fs.realpath` folds `..` as text before resolving, while the kernel climbs
   from the link's target. Safe today because every check and read uses the folded, real path;
   an invariant to keep: never `realpath` one spelling and open another.

## Candidates

| | `is-path-inside` 4.0.0 | `@osdlc/path-guard` 0.3.1 | `@openclaw/fs-safe` 0.29.0 | Node permission model | Go `os.Root` |
|---|---|---|---|---|---|
| License | MIT | MIT OR Apache-2.0 | MIT | (Node) | (Go, BSD-3-Clause) |
| What it is | text containment | lexical check, symlink-aware proof, open-then-verify read | capability root handle: reads, writes, walk, archives, stores | process-wide allow-list | capability root handle |
| Size, dependencies | 1 file, none | ~100 kB, none | 4.2 MB, 670 files; 11 optional native addons, a Windows `.exe`, `jszip` | none | stdlib |
| Maturity | stable since 2021 | first release 2026-10-18, 7 versions in 4 days, one author, breaking minors | first release 2026-05-06, 87 versions, breaking migrations | stable flag since Node 22.13 | Go 1.24 (2025-02) |
| Node / platforms | Node ≥ 12 | Node ≥ 22, ESM; Linux, macOS, Windows in its CI | Node ≥ 22, Bun; native per platform, JS fallbacks "best-effort" | — | Linux, macOS, Windows, WASI |
| Async | sync | sync resolver (`realpathSync`), async reads | async | — | — |
| Fits ADR 0012 | yes (= `isInside`) | refuses `..` segments and absolute inputs the image rules accept: needs pre-normalising | `follow-within-root` fits; read-only use of a write-heavy library | no: follows links | no Node binding |

Not shortlisted: `path-is-inside` (text only, unmaintained since 2016), `is-subdir` (text after
`better-path-resolve`), `resolve-path` (text plus NUL, no links), `contains-path` (text, 2017).

## Proposed API (for the internal refactor, and for any later extraction)

A capability-style root, read-only, async, results instead of exceptions for the expected
refusals. A sketch, not an implementation:

```ts
interface ConfinedRoot {
  /** The trusted root: given absolute, resolved once with `realpath`. */
  readonly root: string;
  readonly realRoot: string;
  /**
   * Where an untrusted path leads, without reading it. `lexical` refusals touch no filesystem;
   * `missing` is a result, not an error, so a caller can watch the path.
   */
  locate(path: string, options?: { links?: 'follow-inside' | 'refuse' }): Promise<
    | { kind: 'inside'; path: string; realPath: string; type: 'file' | 'directory' | 'other' }
    | { kind: 'missing'; path: string }
    | { kind: 'outside'; path: string; reason: 'lexical' | 'link' | 'absolute' }
    | { kind: 'unresolvable'; path: string; reason: 'loop' | 'invalid' }
  >;
  /** Reads a regular file through a handle opened non-blocking and verified (dev, ino) against `realPath`. */
  readFile(path: string): Promise<{ kind: 'read'; realPath: string; bytes: Uint8Array } | Refusal>;
  /** Lists matches without entering any symbolic link (directory or file). */
  glob(patterns: string[]): Promise<string[]>;
}
```

- **Generic, in this layer**: lexical containment, real-path containment, the symlink policy, the
  regular-file check, the verified read, discovery that enters no link, `missing` as a result.
- **Adapter, in astro-gram**: the `image` grammar, `./` prefixing, alias and package refusal, the
  `/@` namespace, `publicDir`-then-`root` order, the `astroFindsFilePath` round trip, watcher
  paths, `ASTRO_GRAM_*` codes and their locations, the dev-mode kept-entry rules.
- **Not promised**: race freedom (Node has no `openat`/`O_NOFOLLOW`-per-component API; only a
  native addon or Node core could give Go's guarantee), sandboxing, hard-link refusal by default,
  correctness on case-insensitive or normalising filesystems, Windows semantics until tested.

## Not tested

- macOS (APFS: NFD/NFC and case-insensitive spellings, `/tmp` → `/private/tmp`), Windows (drive
  letters, UNC, `\`, reparse points, 8.3 names, device names), network and FUSE filesystems,
  Bun as the runtime.
- Concurrent mutation other than one parent-directory swap; any race against Vite's later read.
- A real `astro build` or `astro dev`: the spike tests the primitives, not the loader; #138's
  build probes remain the evidence for the loader.
- fs-safe's `openat2` path: why `readText` leaked with the addon loaded.
