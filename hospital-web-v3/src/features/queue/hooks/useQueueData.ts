import { useQuery } from '@tanstack/react-query'
import { api } from '../../../lib/api'
import { asRows, type Row } from '../../../lib/types'
import { useState } from 'react'

export type QueueMode = 'frontdesk' | 'triage'

export function useQueueData(mode: QueueMode) {
  const requests = useQuery({
    queryKey: [mode, 'queue', 'v3'],
    queryFn: () => mode === 'frontdesk'
      ? api.get<Row[]>('/frontdesk/requests')
      : api.get<Row[]>('/triage/inbox'),
    refetchInterval: 20_000,
    refetchIntervalInBackground: false
  })
  return { requests, rows: asRows(requests.data) }
}

export function useQueueSelection(rows: Row[]) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = rows.find(r => String(r.id ?? r.registration_id ?? r.request_id) === selectedId) ?? null
  return { selectedId, setSelectedId, selected }
}
