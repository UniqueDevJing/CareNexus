import { describe, expect, it } from 'vitest'
import { cn } from './cn'
import { isBalance, isBill, isRegistration } from './dto'

describe('dto guards', () => {
  it('接受合法行、拒绝缺字段/非对象', () => {
    expect(isRegistration({ id: 1, status: 'PENDING', work_date: '2026-12-14', period: 'AM' })).toBe(true)
    expect(isRegistration({ id: {} })).toBe(false)
    expect(isBill(null)).toBe(false)
    expect(isBill({ bill_id: 2, status: 'UNPAID' })).toBe(true)
    expect(isBalance({ balance: 10 })).toBe(true)
    expect(isBalance({ balance: 'x' })).toBe(false)
  })
  it('cn 合并冲突类', () => {
    expect(cn('px-2', false && 'hidden', 'px-4')).toBe('px-4')
  })
})
