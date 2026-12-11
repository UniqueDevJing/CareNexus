import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

/**
 * 工作台内的标签页绑定到路由。
 *
 * 顶栏导航项本身就是路由地址，因此「标签页状态」必须以 URL 为唯一事实来源：
 * 刷新页面、直接粘贴深链、浏览器前进后退都落到同一个视图，
 * 顶栏高亮与页面内容也不会出现「点了没反应」的错位。
 */
export function useRouteTab(basePath: string, fallback: string) {
  const location = useLocation()
  const navigate = useNavigate()

  const rest = location.pathname.startsWith(`${basePath}/`)
    ? location.pathname.slice(basePath.length + 1)
    : ''
  const segment = rest.split('/')[0]
  const tab = segment || fallback

  const setTab = useCallback(
    (next: string) => navigate(`${basePath}/${next}`),
    [basePath, navigate]
  )

  return { tab, setTab }
}
