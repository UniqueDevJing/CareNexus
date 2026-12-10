import { useState } from 'react'
import { PageHeader } from '../../components/Primitives'
import { useQueueData, useQueueSelection, type QueueMode } from './hooks/useQueueData'
import { QueueList } from './components/QueueList'
import { DetailPane } from './components/DetailPane'
import { ActionBar } from './components/ActionBar'

export function QueueV3({ mode }: { mode: QueueMode }) {
  const { requests, rows } = useQueueData(mode)
  const { selectedId, setSelectedId, selected } = useQueueSelection(rows)
  const [search, setSearch] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(false)

  const title = mode === 'frontdesk' ? '服务台请求' : '分流候诊'

  const handleSelect = (id: string) => {
    setSelectedId(id)
    setDrawerOpen(true)
  }

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="门诊协同 · v3"
        title={title}
        description="列表、详情与操作分块呈现；窄屏详情以抽屉打开，焦点可回归触发项。"
      />
      <div className="v3-grid-workspace">
        <QueueList
          query={requests}
          rows={rows}
          selectedId={selectedId}
          onSelect={handleSelect}
          search={search}
          onSearch={setSearch}
        />
        <DetailPane selected={selected} open={drawerOpen} onOpenChange={setDrawerOpen} />
        <ActionBar selected={selected} onRefresh={() => void requests.refetch()} />
      </div>
    </div>
  )
}
