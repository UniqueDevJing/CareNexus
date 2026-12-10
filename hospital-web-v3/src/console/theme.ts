import { useCallback, useEffect, useState } from 'react'
import type { Role } from '../lib/types'

export type Theme = 'dark' | 'light'

const THEME_KEY = 'carenexus_theme'
const CARE_KEY = 'carenexus_care_size'

/**
 * 院内系统的默认是浅色，不是暗色。
 * 真实一流医院（Epic Hyperspace / Cerner / 国内三甲 HIS）全部以浅色为主界面：
 * 白底工作表 + 低对比灰底外壳，长时间阅读病历与检验报告时对比度更稳。
 * 暗色仅作为值班室弱光环境的可选项，由用户主动切换并记住。
 */
const defaultTheme = (_role: Role | undefined): Theme => 'light'

function read(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // 隐私模式下静默失败，不影响渲染
  }
}

export function useTheme(role: Role | undefined) {
  const [theme, setTheme] = useState<Theme>(() => {
    const stored = read(THEME_KEY)
    if (stored === 'dark' || stored === 'light') return stored
    return defaultTheme(role)
  })

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  const toggle = useCallback(() => {
    setTheme(current => {
      const next: Theme = current === 'dark' ? 'light' : 'dark'
      write(THEME_KEY, next)
      return next
    })
  }, [])

  return { theme, setTheme, toggle }
}

/** 关怀大字：只对患者开放，变量级生效，不需要任何组件配合。 */
export function useCareSize(enabled: boolean) {
  const [on, setOn] = useState<boolean>(() => read(CARE_KEY) === 'large')

  useEffect(() => {
    if (enabled && on) document.documentElement.setAttribute('data-care', 'large')
    else document.documentElement.removeAttribute('data-care')
  }, [enabled, on])

  const toggle = useCallback(() => {
    setOn(prev => {
      const next = !prev
      write(CARE_KEY, next ? 'large' : null)
      return next
    })
  }, [])

  return { on: enabled && on, toggle }
}

/** 统一键盘层：只在没有聚焦输入框时生效，避免抢用户正在打的字。 */
export function useHotkeys(map: Record<string, () => void>, enabled = true) {
  useEffect(() => {
    if (!enabled) return
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      if (typing) return

      const combo = event.metaKey || event.ctrlKey ? `mod+${event.key.toLowerCase()}` : event.key
      const run = map[combo]
      if (run) {
        event.preventDefault()
        run()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [map, enabled])
}

/** 大纲滚动联动：只用一次 IntersectionObserver，不监听 scroll。 */
export function useOutlineSpy(ids: string[], rootSelector = '.cx-main') {
  const [active, setActive] = useState<string | undefined>(ids[0])

  useEffect(() => {
    if (!ids.length) return
    const root = document.querySelector(rootSelector)
    const elements = ids
      .map(id => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el))
    if (!elements.length) return

    const observer = new IntersectionObserver(
      entries => {
        const visible = entries
          .filter(entry => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]?.target.id) setActive(visible[0].target.id)
      },
      { root, rootMargin: '-12% 0px -70% 0px', threshold: 0 }
    )
    elements.forEach(el => observer.observe(el))
    return () => observer.disconnect()
  }, [ids, rootSelector])

  return active
}

/** 跟随系统滚动的「现在」，用于相对时间显示；30 秒一跳，不做动画。 */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}
