# Client bundle sizes: recorded run

- Node v22.23.5, Vite 8.4.1, Gram 1.7.0 (lockfile)

| Client need | Import | Minified | Gzip |
|---|---|---|---|
| scaling (#15) | `{ resolveScaleFactor, applyScale } from '@gram-lang/kitchen'` | 208.2 KiB | 51.5 KiB |
| scaled amounts as text (#15) | `{ formatUsageQuantity } from '@gram-lang/renderer'` | 221.1 KiB | 57.2 KiB |
| timer text (#17) | `{ formatTimerDuration } from '@gram-lang/renderer'` | 207.7 KiB | 53.1 KiB |
| renderer's tooltip script (default view) | `{ TOOLTIP_SCRIPT } from '@gram-lang/renderer'` | 21.3 KiB | 6.2 KiB |
| timeline interactivity (#20) | `{ attachGanttInteractivity } from '@gram-lang/renderer'` | 13.5 KiB | 4.7 KiB |
| UI strings, one call (all languages) | `{ getDictionary } from '@gram-lang/i18n'` | 44.8 KiB | 14.6 KiB |
