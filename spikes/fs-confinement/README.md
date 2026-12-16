# Spike: a reusable filesystem confinement library? (#169)

Time-boxed research for [#169](https://github.com/juherr/astro-gram/issues/169), recorded as
[ADR-0013](../../docs/adr/0013-internal-confinement-adapter-and-path-guard.md) (accepted). This
folder is evidence, not part of the package: it is outside `files`, the vitest projects, the
`tsconfig.json` program, Semgrep's targets and `bun.lock`, and changes no gate or confinement
rule.

**Outcome** (after the maintainer's reviews of PR #170): astro-gram's Astro, Vite and Gram
rules call an internal confinement adapter whose contract is astro-gram's (no Astro, Vite or Gram
dependency; lexical validation, canonical-path confinement and a verified regular-file read; no
claim of atomic confinement). It is implemented in-house first; astro-gram contributes upstream
to `@osdlc/path-guard` what it lacks (an async API, a stronger verified read and documented
residual guarantees, this corpus as tests, a capability API, cross-platform tests), and switches
the adapter to it once the integration criteria hold, keeping the in-house implementation
otherwise. `..` is refused in image values.

## Run it

```bash
bun install                      # at the repository root: the spike imports src/
cd spikes/fs-confinement
npm ci                           # its own lockfile, exact pins
FS_SAFE_NATIVE_MODE=require node run.ts --race 10000 > results/linux-x64.md   # as recorded
```

Needs Node ≥ 22.23.4 (type stripping), `mkfifo`, and Go ≥ 1.24 for the `os.Root` rows (skipped
without `go`). Everything is built under fresh `os.tmpdir()` directories, removed at the end even
when the run fails, and the swapper child is killed on any exit; nothing is committed as a
fixture, no link, FIFO or hard link. About 30 s on 4 cores. Delete this folder's
`node_modules/` before `uvx reuse lint`, which otherwise lists the installed files.

| File | What it is |
|---|---|
| `corpus.ts` | the 27 synthetic cases, built at runtime, derived from the #111 / #138 regressions |
| `candidates.ts` | one adapter per candidate behind one operation, a confined read; `verifiedRead`, the proposed read |
| `run.ts` | the matrix: confined reads, deterministic swaps, concurrent mutation, discovery, lexical primitives, the URL boundary |
| `swapper.ts` | the hostile concurrent writer of the race scenario (a child process) |
| `go/main.go` | Go's `os.Root`, the reference for atomic confinement |
| `results/linux-x64.md` | the recorded run (Linux 6.18 x64, ext4, Node 22.23.5, Go 1.24.7) |

### Method

- **Strict expectations**: `allow` passes on the inside file only; `deny` on a refusal only (the
  inside file or any other content fails it, not just a leak or a hang); `policy` on the inside
  file or a refusal. A child killed by its timeout (Node's permission model on the FIFO) is a
  hang, not a refusal.
- **astro-gram through its entry points**: `compileGramFile` (the `host.read` of recipes and
  `@use`d modules) and `recipeImage` (ADR 0012's image policy, then a read by path as Vite does
  later), not a re-implementation.
- **Fair races**: the candidates take turns, round-robin with a rotating order, against one
  swapper, so each sees the same phases; leaks are given per read and per file returned, since
  refusal rates differ. Go runs in its own process, after the others.
- **Limits of the corpus for reuse**: the cases are synthetic and Linux-only; for #96 they are a
  starting set of regressions, not a proof of absence.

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
each with `realpath(root).catch(() => root)`, a silent fallback that compares an unresolvable
root as written. Everything else is about how Astro and Vite read a
value, which a filesystem library cannot know.

## Guarantees

| # | Guarantee | Reachable from Node? | Evidence |
|---|---|---|---|
| 1 | lexical validation of a path | yes | C03–C06, the lexical table |
| 2 | confinement of the canonical path, at the time of the check | yes | C08–C13 |
| 3 | verified read of a regular file (`O_NOFOLLOW`, `O_NONBLOCK`, `fstat`, dev/ino) | yes | C20, C21, the first three swaps |
| 4 | atomic confinement of filesystem operations | no, not without native `openat`/`openat2` | the fourth swap leaks; only Go has 0 leaks in the race |

Guarantee 3 proves the handle is the regular file found at a path inside the root when it was
checked again; it does not prove the file lies inside the root. The deterministic scenario that
swaps a parent out after the check, back after the open and out again before the `lstat` passes
every check and returns the outside file. A hard link passes guarantees 1 to 3.

**`O_NOFOLLOW`**, evaluated: it refuses a final-component link at the open (`ELOOP`), so a leaf
swapped for a link after the check is refused before the outside target is opened (no side
effect of opening a FIFO or a device there). It covers no parent directory, and Node does not
define it on Windows (`fs.constants.O_NOFOLLOW` is `undefined`), where the module must say so
rather than drop it silently.

## Results (Linux x64)

Full tables in [`results/linux-x64.md`](results/linux-x64.md). Static cases (27), failures under
the strict expectations:

| Candidate | Failed | Of which leaks | Hangs | Allowed cases refused |
|---|---|---|---|---|
| astro-gram `compileGramFile` | 2 | 1 (hard link ⚠) | 1 (FIFO) | 0 |
| astro-gram `recipeImage` | 3 | 1 (hard link ⚠) | 1 (FIFO) | 1 (`sub/../a.txt`, bare `..`: ADR 0012) |
| proposed verified read | 1 | 1 (hard link ⚠) | 0 | 0 |
| `is-path-inside` 4.0.0 (lexical only) | 6 | 5 | 1 | 0 |
| `@osdlc/path-guard` 0.3.1 | 2 | 1 (hard link ⚠) | 0 | 1 (`sub/../a.txt`) |
| `@openclaw/fs-safe` 0.29.0, `follow-within-root` | 0 | 0 | 0 | 0 |
| `@openclaw/fs-safe` 0.29.0, defaults | 2 | 0 | 0 | 2 (links inside) |
| Node permission model | 6 | 5 | 1 | 0 |
| Go 1.24 `os.Root` | 2 | 1 (hard link ⚠) | 0 | 1 (absolute link inside) |

Concurrent mutation, 10 000 reads each (the recorded run; counts vary between runs):

| Candidate | Leaks | Per file returned |
|---|---|---|
| astro-gram `compileGramFile` | 353 | 38.7 % |
| astro-gram `recipeImage`, then read | 150 | 34.4 % |
| proposed verified read | 6 | 5.8 % |
| `is-path-inside` (lexical only) | 1 854 | 42.9 % |
| `@osdlc/path-guard` | 9 | 7.5 % |
| `@openclaw/fs-safe`, `follow-within-root` / defaults, addon required | 9 / 10 | 6.5 % / 8.1 % |
| Go `os.Root` (alone) | 0 | 0 % |

fs-safe returned outside files with its native addon loaded and required. This is documented
behaviour, not a defect (#171): its README's "Linux `openat2` opens are kernel-atomic" covers
the native `openBeneath()` only; root reads keep a `best-effort` contract (its security model:
"This is not an atomic kernel pathname/open primitive, so the namespace can still change after
the final observation"), and `Root.read()` reports `containment: 'best-effort'` here. A minimal
reproduction outside this harness (one candidate, no other reader) gave 5 to 16 outside reads in
10 000 (2026-12-16).

Discovery: tinyglobby with `followSymbolicLinks: false` (the loader), `node:fs/promises` `glob`
(Node 22.23) and fs-safe's `Root.walk` (`skip`) list only the real file; tinyglobby's defaults
list files outside through `out` and the `up` cycle; Go's `fs.WalkDir` lists the links as
entries without entering them.

The URL boundary table shows why the Astro adapter keeps its own check: every
`%2e%2e`/`?`/`#`/`%2F` recipe path passes any filesystem containment check, and only the round trip
of `astroFindsFilePath` refuses it.

### Findings about astro-gram

1. **A FIFO hangs the build** (C20, `compileGramFile` and `recipeImage`). `readFile` on a FIFO
   blocks a libuv thread until a writer appears, and the process cannot even exit. The recipe
   glob does not list a FIFO, but a `@use`d module or `.gram/config.yaml` can be one. Git cannot
   commit a FIFO: robustness, not an escape. Guarantee 3 fixes it.
2. **Check, then read by path** (race table): a parent swapped between `realpath` and `readFile`
   escapes. Out of the threat model; guarantee 3 narrows the window, nothing in Node closes it.
3. **Silent fallback**: `realpath(root).catch(() => root)` compares an unresolvable root as
   written; the module reports it instead.
4. **Hard links** pass every path check (C22): not committable, documented only.
5. **`link/..`** (C14): `fs.realpath` folds `..` as text before resolving, while the kernel climbs
   from the link's target. Safe because every check and read uses the folded, real path; an
   invariant to keep: never `realpath` one spelling and open another.

## Candidates

| | `is-path-inside` 4.0.0 | `@osdlc/path-guard` 0.3.1 | `@openclaw/fs-safe` 0.29.0 | Node permission model | Go `os.Root` |
|---|---|---|---|---|---|
| License | MIT | MIT OR Apache-2.0 | MIT | (Node) | (Go, BSD-3-Clause) |
| What it is | text containment | lexical check, symlink-aware proof, open-then-verify read | capability root handle: reads, writes, walk, archives, stores | process-wide allow-list | capability root handle |
| Guarantees (above) | 1 | 1, 2, 3 | 1, 2, 3 (4 claimed on Linux, see #171) | none for untrusted names | 1, 2, 3, 4 |
| Size, dependencies | 1 file, none | ~100 kB, none | 4.2 MB, 670 files; 11 optional native addons, a Windows `.exe`, `jszip` | none | stdlib |
| Releases | stable since 2021 | first 2026-10-18, 7 versions in 4 days, one author, breaking minors | first 2026-05-06, 87 versions, breaking migrations | stable flag since Node 22.13 | Go 1.24 (2025-02) |
| Node / platforms | Node ≥ 12 | Node ≥ 22, ESM; Linux, macOS, Windows in its CI | Node ≥ 22, Bun; native per platform, JS fallbacks "best-effort" | — | Linux, macOS, Windows, WASI |
| Async | sync | sync resolver (`realpathSync`), async reads | async | — | — |

ADR-0013 scores the two libraries against its objective criteria. Not shortlisted:
`path-is-inside` (text only, last release 2016), `is-subdir` (text after `better-path-resolve`),
`resolve-path` (text plus NUL, last release 2018), `contains-path` (text, 2017).

## Proposed API (the internal adapter's contract)

No import of Astro, Vite or Gram. Asynchronous, typed, capability-oriented, with structured
errors of its own; validation and reading are separate calls. A sketch, not an implementation:

```ts
type LinkPolicy = 'follow-inside' | 'refuse';

type Refusal =
  | { kind: 'outside-lexical' | 'outside-real' | 'outside-after-open'; path: string }
  | { kind: 'missing'; path: string }
  | { kind: 'not-file' | 'identity-changed' | 'link-refused' | 'loop' | 'invalid'; path: string };

interface ConfinedRoot {
  /** The trusted root as given, and its canonical path, resolved once. */
  readonly root: string;
  readonly realRoot: string;
  /** Guarantees 1 and 2: where an untrusted path leads, without reading it. */
  locate(path: string, links: LinkPolicy): Promise<{ kind: 'inside'; path: string; realPath: string } | Refusal>;
  /** Guarantee 3: the bytes of a regular file, read from a verified handle. */
  readFile(
    path: string,
    links: LinkPolicy,
  ): Promise<{ kind: 'read'; realPath: string; bytes: Uint8Array; noFollow: boolean } | Refusal>;
}

/** Opening a root fails, never falls back: `root-unavailable` when it cannot be resolved. */
declare function openRoot(root: string): Promise<ConfinedRoot>;
```

- **Behind the adapter** (in-house, later `@osdlc/path-guard`): guarantees 1 to 3, the link policy, `missing` as a result, `noFollow`
  reported (false where the platform lacks `O_NOFOLLOW`), its own tests from this corpus.
- **In astro-gram's adapters**: the `image` grammar, `..` and alias refusal, `./` prefixing, the
  `/@` namespace, `publicDir`-then-`root` order, the `astroFindsFilePath` round trip, discovery
  (tinyglobby, `followSymbolicLinks: false`), watcher paths, `ASTRO_GRAM_*` codes and locations.
- **Not promised**: guarantee 4, sandboxing, hard-link refusal, correctness on case-insensitive
  or normalising filesystems, Windows semantics until tested.

## Not tested

- macOS (APFS: NFD/NFC and case-insensitive spellings, `/tmp` → `/private/tmp`), Windows (drive
  letters, UNC, `\`, reparse points, 8.3 names, device names), network and FUSE filesystems,
  Bun as the runtime.
- Concurrent mutation other than one parent-directory swap; any race against Vite's later read.
- A real `astro build` or `astro dev`: the spike calls `compileGramFile` and `recipeImage`, not the
  loader; `test/integration/image-escape-build.test.ts` and #138's probes remain the evidence
  for the loader.
- fs-safe's code paths: #171 only checked its documented contract, not which path a read takes.
