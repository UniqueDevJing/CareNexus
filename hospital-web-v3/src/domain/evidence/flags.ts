import { useSyncExternalStore } from 'react'

const KEY = 'carenexus_ui_v3'

function subscribe(cb: () => void) {
  window.addEventListener('carenexus:ui-v3', cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener('carenexus:ui-v3', cb)
    window.removeEventListener('storage', cb)
  }
}

function getSnapshot() {
  try {
    return localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

/** 灰度开关：值为路由名（doctor/ops/patient/queue/all）时启用对应新页。 */
export function useV3Mode() {
  const fromStorage = useSyncExternalStore(subscribe, getSnapshot, () => '')
  const fromUrl = new URLSearchParams(window.location.search).get('ui-v3')
  return fromUrl ?? fromStorage
}

export function setV3Mode(value: string) {
  try {
    localStorage.setItem(KEY, value)
  } catch {
    // 隐私模式下忽略
  }
  window.dispatchEvent(new Event('carenexus:ui-v3'))
}

export function useDemoMode() {
  return new URLSearchParams(window.location.search).get('demo') === '1'
}
