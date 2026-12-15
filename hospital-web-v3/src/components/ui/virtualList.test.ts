import { describe, expect, it } from 'vitest'
import { shouldVirtualize, VIRTUALIZE_THRESHOLD } from './VirtualList'

describe('shouldVirtualize', () => {
  it('短列表普通渲染、长列表虚拟化', () => {
    expect(shouldVirtualize(0)).toBe(false)
    expect(shouldVirtualize(VIRTUALIZE_THRESHOLD)).toBe(false)
    expect(shouldVirtualize(VIRTUALIZE_THRESHOLD + 1)).toBe(true)
    expect(shouldVirtualize(500)).toBe(true)
  })
})
