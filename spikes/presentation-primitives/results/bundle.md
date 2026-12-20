# Client bundle sizes: recorded run

- Node v22.23.5, Vite 8.4.1, Gram 1.7.0 (lockfile)
- Each row is a separate library-mode build of its imports alone: rows are not additive, and none is the increment of a real Astro page over a static one.

| Client need | Import | Minified | Gzip |
|---|---|---|---|
| scaling (#15) | `{ resolveScaleFactor, applyScale } from '@gram-lang/kitchen'` | 208.2 KiB | 51.5 KiB |
| scaled amounts as text (#15) | `{ formatUsageQuantity } from '@gram-lang/renderer'` | 221.1 KiB | 57.2 KiB |
| timer text (#17) | `{ formatTimerDuration } from '@gram-lang/renderer'` | 207.7 KiB | 53.1 KiB |
| scaling, amounts and timers together (shared code counted once) | `{ resolveScaleFactor, applyScale } from '@gram-lang/kitchen'`, `{ formatUsageQuantity, formatTimerDuration } from '@gram-lang/renderer'` | 263.3 KiB | 69.2 KiB |
| renderer's tooltip script (default view) | `{ TOOLTIP_SCRIPT } from '@gram-lang/renderer'` | 21.3 KiB | 6.2 KiB |
| timeline interactivity (#20) | `{ attachGanttInteractivity } from '@gram-lang/renderer'` | 13.5 KiB | 4.7 KiB |
| UI strings, one call (all languages) | `{ getDictionary } from '@gram-lang/i18n'` | 44.8 KiB | 14.6 KiB |
