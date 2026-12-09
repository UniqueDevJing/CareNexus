import { create } from 'zustand'

type FamilyState = {
  activePatientId: number | null
  setActivePatientId: (id: number | null) => void
}

const KEY = 'carenexus_active_patient_id'

function readSavedId(): number | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const n = Number(raw)
    return Number.isFinite(n) && n > 0 ? n : null
  } catch {
    return null
  }
}

export const useFamilyStore = create<FamilyState>(set => ({
  activePatientId: readSavedId(),
  setActivePatientId: id => {
    try {
      if (id && id > 0) localStorage.setItem(KEY, String(id))
      else localStorage.removeItem(KEY)
    } catch {
      // Ignore storage quota/privacy mode failures
    }
    set({ activePatientId: id })
  }
}))
