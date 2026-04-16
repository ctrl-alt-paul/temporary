# 09e — Frontend Bell + Toasts

**Scope:** Upgrade the existing `NotificationBell.tsx` dropdown + toast system to use the new persistent notifications. Severity-based toast behaviour per spec 06 §6/§9.

---

## 1. NotificationBell upgrade

Current: polls legacy `/api/notifications` every 30s, 50-item in-memory list, simple type-colored rows.

New:
- Poll `/api/notifications/unread-count` every 5s (fast, tiny payload).
- Badge shows total unread count; red glow if any `critical`.
- Dropdown (360px, max 20 items): newest first, each row has severity icon + title + project chip + relative time + inline action buttons.
- Footer: "Mark all read" + "View all →" (navigates to `/notifications`).
- Click row → navigates to `deep_link` + marks read.
- Snooze per-row (dropdown: 30m, 1h, 4h, tomorrow).

## 2. Toast system upgrade

Current: single `emitNotification` renders a generic toast. No severity differentiation.

New (per spec 06 §9):
| Severity | Behaviour |
|---|---|
| `info` | 6s auto-dismiss, subtle |
| `warn` | 12s auto-dismiss, amber border |
| `error` | Sticky until dismissed, red border, stackable |
| `critical` | Sticky + modal-style overlay centre-screen, requires click-through |

Rules:
- Max 3 non-sticky toasts stacked in bottom-right.
- Sticky (error) toasts collapse into a compact "N unread" chip if > 2.
- Critical overlays block interaction until acknowledged.

Toast component: `src/components/ui/NotificationToast.tsx` — renders from the `notification_created` EventEmitter event (via SSE from new endpoint, or via polling-detected new unread).

## 3. Polling hook

Replace `useNotifications()` hook:

```tsx
function useNotifications() {
  // Fast poll: unread count every 5s
  const { data: counts } = useQuery({
    queryKey: ['notif-count'],
    queryFn: () => fetchJson('/api/notifications/unread-count'),
    refetchInterval: 5000,
  })

  // Full list: refetch when count changes or every 30s
  const { data: list } = useQuery({
    queryKey: ['notif-list', counts?.total],
    queryFn: () => fetchJson('/api/notifications?unread=true&limit=20'),
    refetchInterval: 30000,
  })

  return { counts, notifications: list?.notifications || [] }
}
```

## 4. Page Visibility handling

When the browser tab is backgrounded, stop all notification polling to save resources. Resume + force full refresh on foreground:

```tsx
useEffect(() => {
  const handler = () => {
    if (document.hidden) {
      queryClient.cancelQueries({ queryKey: ['notif-count'] })
      queryClient.cancelQueries({ queryKey: ['notif-list'] })
    } else {
      queryClient.invalidateQueries({ queryKey: ['notif-count'] })
      queryClient.invalidateQueries({ queryKey: ['notif-list'] })
    }
  }
  document.addEventListener('visibilitychange', handler)
  return () => document.removeEventListener('visibilitychange', handler)
}, [queryClient])
```

React Query's `refetchInterval` automatically pauses when queries are cancelled; resumes when invalidated.

## 5. Tokens

Use existing design tokens for severity colours:
- info → `tokens.colors.cyan`
- warn → `tokens.colors.amber`
- error → `tokens.colors.red`
- critical → `tokens.colors.red` with glow pulse animation
