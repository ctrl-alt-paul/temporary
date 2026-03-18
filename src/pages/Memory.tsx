import { useState } from 'react'
import { PageContainer, PageHeader } from '@/components/layout'
import { Card, CardContent, CardHeader, CardTitle, Tabs, TabsList, TabsTrigger, TabsContent, Badge, Input } from '@/components/ui'
import { formatDate } from '@/services'
import { BookOpen, Brain, Database, Search } from 'lucide-react'

const placeholderJournals = [
  { id: '1', date: '2026-03-17', content: 'Working on Mission Control dashboard...' },
  { id: '2', date: '2026-03-16', content: 'Fixed Control UI attachment bug...' },
  { id: '3', date: '2026-03-15', content: 'Set up new agent configuration...' },
]

const placeholderAgentMemory = [
  { id: '1', agentId: 'main', key: 'project_context', content: 'Mission Control is a new dashboard app...' },
  { id: '2', agentId: 'main', key: 'user_preferences', content: 'Prefers dark mode, Linear-style UI...' },
]

const placeholderLongTerm = [
  { id: '1', key: 'architecture', content: 'React + Vite + TypeScript + Tailwind + Framer Motion...' },
  { id: '2', key: 'gateways', content: 'WebSocket connection to OpenClaw gateway...' },
]

function JournalEntry({ entry }: { entry: { id: string; date: string; content: string } }) {
  return (
    <div className="p-4 border-b border-border last:border-0">
      <div className="flex items-center justify-between mb-2">
        <Badge variant="info">{formatDate(entry.date) || entry.date}</Badge>
      </div>
      <p className="text-sm text-text-secondary">{entry.content}</p>
    </div>
  )
}

function MemoryEntry({ entry }: { entry: { id: string; agentId?: string; key: string; content: string } }) {
  return (
    <div className="p-4 border-b border-border last:border-0">
      <div className="flex items-center justify-between mb-2">
        <code className="text-xs text-accent-cyan">{entry.key}</code>
        {entry.agentId && <Badge variant="default">{entry.agentId}</Badge>}
      </div>
      <p className="text-sm text-text-secondary">{entry.content}</p>
    </div>
  )
}

export default function Memory() {
  const [searchQuery, setSearchQuery] = useState('')

  const filteredJournals = placeholderJournals.filter((j) =>
    j.content.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const filteredAgentMemory = placeholderAgentMemory.filter(
    (m) =>
      m.key.toLowerCase().includes(searchQuery.toLowerCase()) ||
      m.content.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const filteredLongTerm = placeholderLongTerm.filter(
    (m) =>
      m.key.toLowerCase().includes(searchQuery.toLowerCase()) ||
      m.content.toLowerCase().includes(searchQuery.toLowerCase())
  )

  return (
    <PageContainer>
      <PageHeader
        title="Memory"
        description="Journals, agent context, and long-term memory"
      />

      <div className="space-y-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search memories..."
            className="pl-10"
          />
        </div>

        <Tabs defaultValue="journals">
          <TabsList>
            <TabsTrigger value="journals">
              <BookOpen className="w-4 h-4 mr-2" />
              Daily Journals
            </TabsTrigger>
            <TabsTrigger value="agent">
              <Brain className="w-4 h-4 mr-2" />
              Agent Memory
            </TabsTrigger>
            <TabsTrigger value="longterm">
              <Database className="w-4 h-4 mr-2" />
              Long-term
            </TabsTrigger>
          </TabsList>

          <TabsContent value="journals">
            <Card>
              <CardHeader>
                <CardTitle>Daily Journals</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {filteredJournals.length === 0 ? (
                  <div className="p-8 text-center text-text-tertiary">No journals found</div>
                ) : (
                  filteredJournals.map((entry) => (
                    <JournalEntry key={entry.id} entry={entry} />
                  ))
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="agent">
            <Card>
              <CardHeader>
                <CardTitle>Agent Memory</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {filteredAgentMemory.length === 0 ? (
                  <div className="p-8 text-center text-text-tertiary">No agent memory found</div>
                ) : (
                  filteredAgentMemory.map((entry) => (
                    <MemoryEntry key={entry.id} entry={entry} />
                  ))
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="longterm">
            <Card>
              <CardHeader>
                <CardTitle>Long-term Memory</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {filteredLongTerm.length === 0 ? (
                  <div className="p-8 text-center text-text-tertiary">No long-term memory found</div>
                ) : (
                  filteredLongTerm.map((entry) => (
                    <MemoryEntry key={entry.id} entry={entry} />
                  ))
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </PageContainer>
  )
}
