import { useEffect, useState } from 'react'

/** 倒计时与等待时长必须按真实时间推进，不能只在首次渲染时计算一次。 */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [intervalMs])
  return now
}
