import { expect, test } from 'bun:test'
import { estimateAccounts, itemBytes, payloadBytes, projectCapacity, type CapacityLayout, type CapacityReading } from '../src/utils/storage-capacity'

const layout: CapacityLayout = { currentKey: 'accounts', targetKey: 'accounts', currentHeader: 8, targetHeader: 8 }
const reading: CapacityReading = { current: 408, total: 102336, payload: 400, oldTarget: 408, guardGrowth: 0, retired: 0, blocked: false }

test('quotas are inclusive and the tighter quota controls the estimate', () => {
  expect(estimateAccounts(layout, reading, 4)).toBe(1)
  expect(projectCapacity(layout, reading, 464)).toMatchObject({ free: 0, limiting: 'sync' })
  expect(projectCapacity(layout, reading, 465).free).toBe(-1)
  expect(projectCapacity(layout, { ...reading, total: 408 }, 8184).free).toBe(0)
  expect(projectCapacity(layout, { ...reading, total: 408 }, 8185).free).toBe(-1)
  expect(estimateAccounts(layout, { ...reading, blocked: true }, 4)).toBe(0)
})

test('plaintext storage uses Chromium string escaping and encryption uses UTF-8 JSON', () => {
  const value = '测<\u2028\u2029'
  expect(payloadBytes(value)).toBe(23)
  expect(payloadBytes(value, true)).toBe(12)
  expect(itemBytes('例', value)).toBe(26)
})

test('the first reference account has no preceding separator and encryption rounds groups', () => {
  const plain = { ...reading, payload: 2, total: 102327, current: 0, oldTarget: 0 }
  expect(estimateAccounts(layout, plain, 0)).toBe(1)
  expect(estimateAccounts(layout, { ...plain, total: plain.total + 1 }, 0)).toBe(0)
  const encrypted = { ...layout, encryptedBytes: 2 }
  for (let length = 64; length <= 66; length++) {
    const storedSize = (n: number) => 8 + 4 * Math.ceil((n + 16) / 3)
    const sample = { ...reading, total: 1000, payload: length, oldTarget: storedSize(length) }
    expect(projectCapacity(encrypted, sample, length + 64).growth).toBe(storedSize(length + 64) - storedSize(length))
  }
})

test('a retired candidate cannot fund its own replacement until the new key fits', () => {
  const migration = { ...reading, oldTarget: 0, retired: 408, guardGrowth: 0, total: 102000 }
  expect(projectCapacity(layout, migration, 400)).toMatchObject({ free: -8, limiting: 'sync' })
  expect(projectCapacity(layout, { ...migration, total: 101992 }, 400)).toMatchObject({ free: 0, remaining: 408, growth: 0 })
})
