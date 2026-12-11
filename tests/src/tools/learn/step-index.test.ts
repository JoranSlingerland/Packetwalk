import { describe, expect, it } from 'vitest'
import { stepIndex } from '@/tools/learn/step-index'

describe('stepIndex', () => {
  it('turns the 1-based step in the URL into an index', () => {
    expect(stepIndex('1', 5)).toBe(0)
    expect(stepIndex('5', 5)).toBe(4)
  })

  it('keeps a step out of range or garbled within the walkthrough', () => {
    expect(stepIndex('9', 5)).toBe(4)
    expect(stepIndex('0', 5)).toBe(0)
    expect(stepIndex('x', 5)).toBe(0)
    expect(stepIndex('', 5)).toBe(0)
  })
})
