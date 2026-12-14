import { describe, expect, it } from 'vitest'
import { cn } from './cn'
import { isBalance, isBill, isRegistration, parsePage } from './dto'

describe('dto guards', () => {
  it('接受合法行、拒绝缺字段/非对象', () => {
    expect(isRegistration({ id: 1, status: 'PENDING', work_date: '2026-12-14', period: 'AM' })).toBe(true)
    expect(isRegistration({ id: {} })).toBe(false)
    expect(isBill(null)).toBe(false)
    expect(isBill({ bill_id: 2, status: 'UNPAID' })).toBe(true)
    expect(isBalance({ balance: 10 })).toBe(true)
    expect(isBalance({ balance: 'x' })).toBe(false)
  })
  it('parsePage 解析分页信封并兼容旧数组', () => {
    const row = { id: 1, status: 'PAID', work_date: '2026-12-14', period: 'AM' }
    expect(parsePage({ rows: [row], total: 51, page: 1, size: 50 }, isRegistration, '挂号单').total).toBe(51)
    expect(parsePage([row], isRegistration, '挂号单')).toMatchObject({ total: 1, page: 1 })
    expect(() => parsePage({ rows: 'x' }, isRegistration, '挂号单')).toThrow()
  })
  it('cn 合并冲突类', () => {
    expect(cn('px-2', false && 'hidden', 'px-4')).toBe('px-4')
  })
})
