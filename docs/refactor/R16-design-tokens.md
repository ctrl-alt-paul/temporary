# R16: Design Tokens Expansion & Hardcoded Value Cleanup

**Phase:** 2
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** None

## Current State
- File(s): `src/theme/tokens.ts` (86 lines)
- Violations: 37 hardcoded styling violations across 8 files. The token file exports `colors` (bg, text, accent, border), `glow` (cyan, green, red, amber, blue), `spacing` (xs through 3xl), `borderRadius` (sm, md, lg, xl, full) -- but is missing `shadow`, `fontSize`, bright accent colour variants, and text-shadow glow presets. See frontend audit Section 2 for the full violation table.

Highest density: `TerminalPanel.tsx` has 21 violations (xterm theme config, lines 12-53). Other affected files: `Card.tsx` (lines 61, 63), `StatusBar.tsx` (lines 30, 93, 135), `OrgChart.tsx` (lines 130, 160, 204, 476, 477, 503, 504), `Analytics.tsx` (line 139), `Credits.tsx` (line 26), `Memory.tsx` (line 427).

## What To Do

1. **Add `tokens.shadow` to `src/theme/tokens.ts`:**
   ```ts
   shadow: {
     card: '0 4px 24px rgba(0, 0, 0, 0.2)',        // Card.tsx:61
     cardHover: '0 8px 32px rgba(0, 0, 0, 0.3)',    // Card.tsx:63
     elevated: '0 8px 40px rgba(0, 0, 0, 0.3)',     // OrgChart.tsx:160
   },
   ```

2. **Add `tokens.fontSize` to `src/theme/tokens.ts`:**
   ```ts
   fontSize: {
     mono: 14,  // TerminalPanel.tsx:53 — xterm font size
   },
   ```

3. **Add `tokens.colors.accent.*.bright` variants to `src/theme/tokens.ts`:**
   Add a `bright` sub-key under each accent colour for terminal bright variants:
   ```ts
   accent: {
     red: '#ff3355',
     green: '#00ff88',
     amber: '#ffaa00',
     blue: '#4488ff',
     cyan: '#00f0ff',
     magenta: '#ff00e5',
     // NEW: bright terminal variants
     redBright: '#ff5577',        // TerminalPanel.tsx:26
     greenBright: '#33ffaa',      // TerminalPanel.tsx:27
     amberBright: '#ffcc33',      // TerminalPanel.tsx:28 (brightYellow)
     blueBright: '#66aaff',       // TerminalPanel.tsx:29
     magentaBright: '#ff33ee',    // TerminalPanel.tsx:30
     cyanBright: '#33f5ff',       // TerminalPanel.tsx:31
     whiteBright: '#ffffff',      // TerminalPanel.tsx:32
   },
   ```
   Note: Keep the existing accent keys as-is. Add the bright variants alongside them (flat keys, not nested, to match the existing pattern).

4. **Add `tokens.glow.textCyan` and `tokens.glow.textGreen` to `src/theme/tokens.ts`:**
   ```ts
   glow: {
     cyan: '...existing...',
     green: '...existing...',
     red: '...existing...',
     amber: '...existing...',
     blue: '...existing...',
     // NEW: text-shadow presets
     textCyan: '0 0 12px rgba(0, 240, 255, 0.4)',   // StatusBar.tsx:93,135
     textGreen: '0 0 10px rgba(0, 255, 136, 0.6)',   // StatusBar.tsx:30
   },
   ```

5. **Replace 21 hardcoded values in `src/components/cli/TerminalPanel.tsx` (lines 12-53):**
   - Add `import { tokens } from '@/theme/tokens'` at the top.
   - Replace the xterm theme object (lines 12-32) with token references:
     - `background: tokens.colors.bg.primary` (line 12, was `'#0a0a0f'`)
     - `foreground: tokens.colors.text.primary` (line 13, was `'#e8e8f0'`)
     - `cursor: tokens.colors.accent.cyan` (line 14, was `'#00f0ff'`)
     - `cursorAccent: tokens.colors.bg.primary` (line 15, was `'#0a0a0f'`)
     - `selectionBackground: 'rgba(0, 240, 255, 0.2)'` -- derive from `tokens.colors.accent.cyan` with alpha, or leave as-is with a comment (line 16)
     - `black: tokens.colors.bg.primary` (line 17)
     - `red: tokens.colors.accent.red` (line 18)
     - `green: tokens.colors.accent.green` (line 19)
     - `yellow: tokens.colors.accent.amber` (line 20)
     - `blue: tokens.colors.accent.blue` (line 21)
     - `magenta: tokens.colors.accent.magenta` (line 22)
     - `cyan: tokens.colors.accent.cyan` (line 23)
     - `white: tokens.colors.text.primary` (line 24)
     - `brightBlack: tokens.colors.text.tertiary` (line 25)
     - `brightRed: tokens.colors.accent.redBright` (line 26)
     - `brightGreen: tokens.colors.accent.greenBright` (line 27)
     - `brightYellow: tokens.colors.accent.amberBright` (line 28)
     - `brightBlue: tokens.colors.accent.blueBright` (line 29)
     - `brightMagenta: tokens.colors.accent.magentaBright` (line 30)
     - `brightCyan: tokens.colors.accent.cyanBright` (line 31)
     - `brightWhite: tokens.colors.accent.whiteBright` (line 32)
   - Replace `fontSize: 14` (line 53) with `fontSize: tokens.fontSize.mono`.

6. **Replace 2 hardcoded shadows in `src/components/ui/Card.tsx`:**
   - Add `import { tokens } from '@/theme/tokens'`.
   - Line 61: replace `'0 4px 24px rgba(0, 0, 0, 0.2)'` with `tokens.shadow.card`.
   - Line 63: replace `'0 8px 32px rgba(0, 0, 0, 0.3)'` with `tokens.shadow.cardHover`.

7. **Replace 3 hardcoded values in `src/components/StatusBar/StatusBar.tsx`:**
   - Add `import { tokens } from '@/theme/tokens'`.
   - Line 30: replace `'0 0 10px rgba(0, 255, 136, 0.6)'` with `tokens.glow.textGreen`.
   - Line 93: replace `'0 0 12px rgba(0, 240, 255, 0.4)'` with `tokens.glow.textCyan`.
   - Line 135: replace `'0 0 12px rgba(0, 240, 255, 0.4)'` with `tokens.glow.textCyan`.

8. **Replace 5 hardcoded values in `src/pages/OrgChart.tsx`:**
   - Add `import { tokens } from '@/theme/tokens'`.
   - Line 160: replace `'0 8px 40px rgba(0,0,0,0.3)'` with `tokens.shadow.elevated`.
   - Lines 130, 204, 477, 504: the `'2px dashed rgba(0, 229, 255, 0.2)'` border values are layout-specific. Create a derived helper or leave with a `// TODO: derive from tokens.colors.accent.cyan` comment.

9. **Replace 1 hardcoded value in `src/pages/Analytics.tsx`:**
   - Line 139: replace `height: 48` with `height: tokens.spacing['2xl']` (if `2xl` maps to 48, otherwise add a `tokens.spacing['3xl']` or use the numeric value with a token reference).

10. **Low-priority remaining violations** (can be deferred):
    - `Credits.tsx:26` -- Tailwind shadow class `shadow-[0_0_18px_rgba(0,229,255,0.18)]`. Would need a custom Tailwind plugin or inline style to tokenize. Leave with a comment.
    - `Memory.tsx:427` -- `minHeight: '400px'`. Layout-specific, not a design token concern. Leave as-is.
    - `OrgChart.tsx:476,503` -- `maxWidth: '1100px'`. Layout-specific. Leave as-is or add `tokens.layout.maxWidth` if a broader pattern emerges.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| (none) | | |

## Files Modified
| File | Change |
|------|--------|
| `src/theme/tokens.ts` | Add `shadow` (card, cardHover, elevated), `fontSize` (mono), `accent.*Bright` (7 colours), `glow.textCyan`, `glow.textGreen` |
| `src/components/cli/TerminalPanel.tsx` | Replace 21 hardcoded hex/rgba values and fontSize with `tokens.*` references |
| `src/components/ui/Card.tsx` | Replace 2 hardcoded box-shadow values with `tokens.shadow.*` |
| `src/components/StatusBar/StatusBar.tsx` | Replace 3 hardcoded glow/text-shadow values with `tokens.glow.*` |
| `src/pages/OrgChart.tsx` | Replace 1 hardcoded box-shadow with `tokens.shadow.elevated`; annotate 4 border values |
| `src/pages/Analytics.tsx` | Replace 1 hardcoded height with `tokens.spacing` reference |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Terminal colours render identically in the CLI terminal page (compare xterm output before/after)
- [ ] Card hover shadow effect unchanged
- [ ] StatusBar glow effects unchanged
- [ ] OrgChart node shadows unchanged
- [ ] No visual regression in any affected component

## Notes
- The `tokens.ts` file currently uses a flat object structure. Keep the new additions consistent with the existing pattern (e.g. `tokens.glow.cyan` is a string, so `tokens.glow.textCyan` should also be a string).
- The bright accent colours use a flat naming scheme (`redBright`, `greenBright`) rather than nesting (`red.bright`) to stay consistent with the existing `tokens.colors.accent.red` pattern which is a direct string value, not an object.
- The `selectionBackground` in TerminalPanel (line 16) uses an rgba derived from cyan with 0.2 alpha. Consider adding a `tokens.colors.accent.cyanAlpha20` token or a utility function `withAlpha(token, alpha)`, but this is optional for this ticket.
- Verify that `tokens.spacing['2xl']` equals `48` (or `3rem` / whatever the scale uses) before replacing `Analytics.tsx:139`. If the spacing scale uses `rem`, the numeric `48` may need to stay as a pixel value with a comment.
