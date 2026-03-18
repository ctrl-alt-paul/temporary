# Phase 5: Memory

Build Memory page for journals and agent memory.

## Goals

- [ ] Memory page at `/memory`
- [ ] Tab navigation: Daily Journals | Agent Memory | Long-term
- [ ] Daily journals list (from session-memory hook)
- [ ] Agent memory viewer (per-agent context)
- [ ] Long-term memory viewer (from memory index)
- [ ] Search within memories

## Tabs

### Daily Journals

- List of daily journal entries
- Date-based navigation
- Entry content display

### Agent Memory

- Per-agent memory context
- Agent selector
- Memory content viewer

### Long-term Memory

- Vector search results
- Topic-based browsing
- Semantic search input

## Components

```
src/components/features/memory/
├── MemoryPage.tsx
├── JournalList.tsx
├── JournalEntry.tsx
├── AgentMemoryViewer.tsx
├── LongTermMemoryViewer.tsx
└── MemorySearch.tsx
```

## Data Sources

- Daily journals: Session hook storage
- Agent memory: Agent context files
- Long-term: Memory index (future)
