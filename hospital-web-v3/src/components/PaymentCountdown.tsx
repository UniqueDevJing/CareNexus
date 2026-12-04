import { Clock3 } from 'lucide-react'
import { parseServerTime, remainingText } from '../lib/types'
import { useNow } from '../lib/useNow'

/** 挂号支付倒计时：时长与截止时间都来自服务端，前端只负责按秒刷新。 */
export function PaymentCountdown({ deadline }: { deadline: unknown }) {
  const now = useNow(1000)
  if (Number.isNaN(parseServerTime(deadline))) {
    return <span className="payment-countdown">支付时限以账单详情为准</span>
  }
  const remaining = remainingText(deadline, now)
  if (!remaining) {
    return <span className="payment-countdown payment-countdown--expired">支付时限已过，号源会自动释放</span>
  }
  return <span className="payment-countdown"><Clock3 size={14} />支付剩余 {remaining}</span>
}
