import { describe, expect, it } from 'vitest'
import { bool, calendarDate, clockTime, isEmpty, isOn, jsonHint, msLabel, num, prettyJson, relTime, shortDate, text, toDate } from './format'

describe('format helpers', () => {
  it('isEmpty/text/num', () => {
    expect(isEmpty('  ')).toBe(true)
    expect(isEmpty(0)).toBe(false)
    expect(text(' a ')).toBe('a')
    expect(text(null)).toBeUndefined()
    expect(text({ a: 1 })).toBe('{"a":1}')
    expect(num('3.5')).toBe(3.5)
    expect(num('x')).toBeUndefined()
  })
  it('bool/isOn 不把 "0" 当真', () => {
    expect(bool(1)).toBe(true)
    expect(bool('0')).toBe(false)
    expect(bool('yes')).toBeUndefined()
    expect(isOn(0)).toBe(false)
    expect(isOn('true')).toBe(true)
  })
  it('日期解析与展示', () => {
    expect(toDate('2026-12-12')?.getDate()).toBe(12)
    expect(toDate('bad')).toBeUndefined()
    expect(clockTime('2026-12-12 08:05:00')).toBe('08:05')
    expect(shortDate('2026-12-12')).toBe('12-12')
    expect(calendarDate('2026-12-12')).toBe('2026-12-12')
  })
  it('relTime/msLabel', () => {
    const now = new Date('2026-12-14T12:00:00').getTime()
    expect(relTime(now - 30_000, now)).toBe('刚刚')
    expect(relTime(now - 5 * 60_000, now)).toBe('5 分钟前')
    expect(relTime(now - 2 * 3600_000, now)).toBe('2 小时前')
    expect(msLabel(500)).toBe('500 ms')
    expect(msLabel(2500)).toBe('2.5 s')
    expect(msLabel(undefined)).toBeUndefined()
  })
  it('prettyJson/jsonHint', () => {
    expect(prettyJson('{"a":1}')).toContain('"a": 1')
    expect(prettyJson('not json')).toBe('not json')
    expect(jsonHint('{"name":"内科"}')).toBe('内科')
    expect(jsonHint('[1,2]')).toBe('2 项')
    expect(jsonHint('bad')).toBeUndefined()
  })
})
