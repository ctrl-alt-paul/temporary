# R05: Shared AssistantMarkdown Component

**Phase:** 1
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R21, R22, R23

## Current State
- File(s): 7+ locations duplicate a massive Tailwind class string and `renderAssistantMarkdown()` call for rendering AI-generated markdown (audit Section 5.3)
- Violations: The following files all copy-paste the same `className` string and markdown rendering logic:

| File | Line |
|------|------|
| `src/pages/Chat.tsx` | 70 |
| `src/pages/IdeasLab.tsx` | 552 |
| `src/pages/ProjectChat.tsx` | 303, 882, 1203, 1290 |
| `src/components/project/SessionViewerDialog.tsx` | 88 |
| `src/components/project/CliSessionDialog.tsx` | 196 (variant) |

The duplicated class string looks like:
```tsx
className="chat-assistant-content text-sm leading-[1.35] whitespace-normal break-words
  [&_strong]:font-bold [&_em]:italic
  [&_p+ul]:mt-3 [&_p+ol]:mt-3 [&_ul+p]:mt-3 [&_ol+p]:mt-3 [&_p+p]:mt-3
  [&_ul]:list-disc [&_ul]:ml-5 [&_ol]:list-decimal [&_ol]:ml-5
  [&_code]:font-mono [&_code]:text-[0.78rem] ..."
```

The rendering uses `renderAssistantMarkdown()` from `@/ui/markdown` (or `@/shared/text/...`) to convert markdown text to HTML, then renders via `dangerouslySetInnerHTML`.

## What To Do

1. Create `src/components/chat/AssistantMarkdown.tsx`:
   ```tsx
   import { renderAssistantMarkdown } from '@/ui/markdown'

   const ASSISTANT_MARKDOWN_CLASS =
     'chat-assistant-content text-sm leading-[1.35] whitespace-normal break-words ' +
     '[&_strong]:font-bold [&_em]:italic ' +
     '[&_p+ul]:mt-3 [&_p+ol]:mt-3 [&_ul+p]:mt-3 [&_ol+p]:mt-3 [&_p+p]:mt-3 ' +
     '[&_ul]:list-disc [&_ul]:ml-5 [&_ol]:list-decimal [&_ol]:ml-5 ' +
     '[&_code]:font-mono [&_code]:text-[0.78rem] ...'
     // Copy the FULL class string from Chat.tsx:70

   interface AssistantMarkdownProps {
     text: string
     className?: string   // optional additional classes
   }

   export function AssistantMarkdown({ text, className }: AssistantMarkdownProps) {
     const html = renderAssistantMarkdown(text)
     return (
       <div
         className={`${ASSISTANT_MARKDOWN_CLASS}${className ? ' ' + className : ''}`}
         dangerouslySetInnerHTML={{ __html: html }}
       />
     )
   }
   ```
2. Also export the `ASSISTANT_MARKDOWN_CLASS` constant in case any consumer needs just the class string without the rendering wrapper.

3. In `src/pages/Chat.tsx` (line 70):
   - Delete the local class string constant/usage.
   - Add `import { AssistantMarkdown } from '@/components/chat/AssistantMarkdown'`.
   - Replace the `<div className="chat-assistant-content ..." dangerouslySetInnerHTML={{ __html: renderAssistantMarkdown(text) }} />` pattern with `<AssistantMarkdown text={text} />`.

4. In `src/pages/IdeasLab.tsx` (line 552):
   - Replace the markdown rendering div with `<AssistantMarkdown text={text} />`.
   - Add the import.

5. In `src/pages/ProjectChat.tsx` (lines 303, 882, 1203, 1290):
   - Replace all 4 occurrences of the markdown rendering pattern with `<AssistantMarkdown text={text} />`.
   - Add the import.
   - Note: some occurrences may pass the text through different variables (e.g. `msg.text`, `block.text`, `message.content`). Match the variable name from each call site.

6. In `src/components/project/SessionViewerDialog.tsx` (line 88):
   - Replace the markdown rendering div with `<AssistantMarkdown text={text} />`.
   - Add the import.

7. In `src/components/project/CliSessionDialog.tsx` (line 196):
   - This is noted as a "variant" -- check if the class string or rendering differs. If it only adds/removes a few Tailwind classes, use `<AssistantMarkdown text={text} className="additional-class" />`. If the rendering function differs, document the difference and either:
     (a) Add a prop to handle the variant, or
     (b) Leave this one for now with a `// TODO: migrate to AssistantMarkdown` comment.
   - Add the import.

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `src/components/chat/AssistantMarkdown.tsx` | Shared component wrapping the assistant markdown class string + `renderAssistantMarkdown()` | ~30 |

## Files Modified
| File | Change |
|------|--------|
| `src/pages/Chat.tsx` | Replace markdown rendering at line 70 with `<AssistantMarkdown>`; add import |
| `src/pages/IdeasLab.tsx` | Replace markdown rendering at line 552 with `<AssistantMarkdown>`; add import |
| `src/pages/ProjectChat.tsx` | Replace 4 markdown renderings at lines 303, 882, 1203, 1290 with `<AssistantMarkdown>`; add import |
| `src/components/project/SessionViewerDialog.tsx` | Replace markdown rendering at line 88 with `<AssistantMarkdown>`; add import |
| `src/components/project/CliSessionDialog.tsx` | Replace markdown rendering at line 196 with `<AssistantMarkdown>` (or leave with TODO if variant is too different); add import |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] `grep -rn "chat-assistant-content" src/` returns only `src/components/chat/AssistantMarkdown.tsx`
- [ ] Chat page: assistant messages render markdown correctly (bold, italic, lists, code blocks, links)
- [ ] Ideas Lab: AI responses render markdown correctly
- [ ] Project Chat: all 4 message rendering locations display markdown correctly
- [ ] Session Viewer dialog: session transcript renders markdown correctly
- [ ] CLI Session dialog: session transcript renders markdown correctly (if migrated)

## Notes
- The full class string is very long (5+ Tailwind lines). Copy it exactly from `Chat.tsx:70` -- it is the most complete version. Do NOT try to retype it from memory.
- The `CliSessionDialog.tsx:196` variant may use a slightly different class string. Diff it against the canonical version. Common differences: different `text-sm` sizing, different spacing on code blocks. If the difference is just 1-2 extra classes, handle via the `className` prop. If structurally different, add a `variant` prop.
- The `renderAssistantMarkdown()` function may be imported from `@/ui/markdown` or `@/shared/text/assistant-visible-text`. Check each file's existing imports to identify the correct import path, then use a consistent one in the shared component.
- Some call sites may wrap the markdown div in additional containers (e.g. a message bubble with padding). The `<AssistantMarkdown>` component should only wrap the inner content div, not the outer bubble.
