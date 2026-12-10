import { useMemo, useState } from 'react'
import { asRows, asNumber, registrationStatus } from '../../lib/types'
import { PageHeader } from '../../components/Primitives'
import { useDoctorRegistrations, useDoctorTasks } from './hooks/useDoctorData'
import { QueueRail } from './components/QueueRail'
import { EvidenceRail } from './components/EvidenceRail'
import { RecordForm } from './components/RecordForm'
import { useDemoMode } from '../../domain/evidence'

export function DoctorWorkbenchV3() {
  const registrations = useDoctorRegistrations()
  const tasks = useDoctorTasks()
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [notice, setNotice] = useState('')
  const demo = useDemoMode()

  const rows = asRows(registrations.data)
  const selected = useMemo(
    () => rows.find(r => asNumber(r.registration_id) === selectedId) ?? rows[0] ?? null,
    [rows, selectedId]
  )
  const isLocked = selected
    ? registrationStatus(selected) === 'DONE' || String(selected.record_status ?? '') === 'SUBMITTED'
    : false

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="临床工作台 · v3"
        title="接诊队列"
        description="左侧选定待诊患者，中间核对真实证据链与过敏红标，右侧完成病历与医嘱。所有置信度来自服务端，不在前端拼装。"
        actions={
          <div className="flex items-center gap-2 text-xs text-subtle">
            <span>临床接管任务 {asRows(tasks.data).length}</span>
            {demo && <span className="v3-pill v3-pill--warning"><i aria-hidden />演示模式</span>}
          </div>
        }
      />
      {notice && (
        <div role="status" className="rounded-sm bg-success-soft text-success text-xs px-3 py-2">
          {notice}
        </div>
      )}
      <div className="v3-grid-workspace">
        <QueueRail
          query={registrations}
          rows={rows}
          selectedId={asNumber(selected?.registration_id, 0) || null}
          onSelect={setSelectedId}
          search={search}
          onSearch={setSearch}
        />
        <EvidenceRail selected={selected} role="doctor" demo={demo} />
        <RecordForm selected={selected} isLocked={isLocked} onNotice={setNotice} />
      </div>
    </div>
  )
}
