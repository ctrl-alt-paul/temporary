/**
 * BindingForm — controlled form for creating or editing an os_binding.
 * Used inside a FormDialog from BindingsTab. All scope dimensions are
 * optional (null = wildcard per the binding resolver).
 *
 * Phase 4.3 — first frontend mutation surface for bindings.
 */
import { useState, useEffect } from 'react'
import { Input, Select } from '@/components/ui'
import type { OsBinding, OsBindingType, CreateBindingInput, UpdateBindingInput } from '@/services/OsDefinitionService'

interface BindingFormProps {
  initial?: OsBinding | null
  onChange: (value: CreateBindingInput | UpdateBindingInput) => void
}

const BINDING_TYPE_OPTIONS = [
  { value: 'task_execution',    label: 'Task execution' },
  { value: 'project_chat',      label: 'Project chat' },
  { value: 'ideas_lab',         label: 'Ideas lab' },
  { value: 'market_validation', label: 'Market validation' },
  { value: 'gate',              label: 'Gate' },
  { value: 'manual_work',       label: 'Manual work' },
  { value: 'qa',                label: 'QA' },
]

export function BindingForm({ initial, onChange }: BindingFormProps) {
  const [bindingType, setBindingType] = useState<OsBindingType>(initial?.binding_type ?? 'task_execution')
  const [department, setDepartment] = useState(initial?.department_id ?? '')
  const [stage, setStage] = useState(initial?.stage ?? '')
  const [taskType, setTaskType] = useState(initial?.task_type ?? '')
  const [runtimeType, setRuntimeType] = useState(initial?.runtime_type ?? '')
  const [engineType, setEngineType] = useState(initial?.engine_type ?? '')
  const [projectId, setProjectId] = useState(initial?.project_id ?? '')
  const [priority, setPriority] = useState<number>(initial?.priority ?? 0)

  useEffect(() => {
    onChange({
      binding_type: bindingType,
      department_id: department || null,
      stage: stage || null,
      task_type: taskType || null,
      runtime_type: runtimeType || null,
      engine_type: engineType || null,
      project_id: projectId || null,
      priority,
    })
  }, [bindingType, department, stage, taskType, runtimeType, engineType, projectId, priority, onChange])

  return (
    <div className="space-y-3" data-testid="binding-form">
      <div>
        <label className="block text-xs text-text-tertiary uppercase tracking-wide mb-1">Binding type</label>
        <Select
          value={bindingType}
          options={BINDING_TYPE_OPTIONS}
          onChange={(v) => setBindingType(v as OsBindingType)}
        />
      </div>

      <p className="text-xs text-text-tertiary">
        Leave a scope dimension empty to make it a wildcard (matches anything).
        More specific bindings beat more generic ones at resolve time.
      </p>

      <div className="grid grid-cols-2 gap-3">
        <Input label="Department" value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="engineering" />
        <Input label="Stage" value={stage} onChange={(e) => setStage(e.target.value)} placeholder="build" />
        <Input label="Task type" value={taskType} onChange={(e) => setTaskType(e.target.value)} placeholder="feature" />
        <Input label="Runtime" value={runtimeType} onChange={(e) => setRuntimeType(e.target.value)} placeholder="static" />
        <Input label="Engine" value={engineType} onChange={(e) => setEngineType(e.target.value)} placeholder="claude-cli" />
        <Input label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)} placeholder="proj-1" />
      </div>

      <Input
        label="Priority"
        type="number"
        value={String(priority)}
        onChange={(e) => setPriority(Number(e.target.value) || 0)}
      />
    </div>
  )
}
