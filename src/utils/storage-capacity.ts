/** Sizes include the UTF-8 key and the JSON-encoded value, as in storage.sync. */
const encoder = new TextEncoder()

/** Chromium's JSON writer also escapes < and Unicode line/paragraph separators. */
export function payloadBytes(value: unknown, encrypted = false) {
  const json = JSON.stringify(value)
  const serialized = encrypted ? json : json.replace(/[<\u2028\u2029]/g, char =>
    '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'))
  return encoder.encode(serialized).length
}
export const itemBytes = (key: string, value: unknown) => encoder.encode(key).length + payloadBytes(value)
export const ITEM_LIMIT = 8192
export const TOTAL_LIMIT = 102400

export interface CapacityLayout {
  currentKey: string | null
  targetKey: string
  retiredKeys?: string[]
  guard?: { key: string; size: number }
  currentHeader: number
  targetHeader: number
  /** Original JSON bytes, derived from the stored ciphertext length minus the GCM tag. */
  encryptedBytes?: number
}

export class SyncQuotaError extends Error {
  constructor() { super('quota') }
}

function area() { return typeof chrome !== 'undefined' ? chrome.storage?.sync : undefined }
export const canMeasureCapacity = () => !!area()?.getBytesInUse

async function usage(keys: string[]) {
  const sync = area()!
  const unique = [...new Set(keys)]
  const [total, sizes] = await Promise.all([
    sync.getBytesInUse(null), Promise.all(unique.map(key => sync.getBytesInUse(key))),
  ])
  return { total, old: Object.fromEntries(unique.map((key, index) => [key, sizes[index]])) as Record<string, number> }
}

async function exceedsKeyLimit(added: number) {
  const sync = area()!
  if (!added) return false
  // Before Chrome 130 get(null) is the only way to enumerate keys. Discard values immediately.
  const keys = sync.getKeys ? await sync.getKeys() : Object.keys(await sync.get(null))
  return keys.length + added > (sync.MAX_ITEMS ?? 512)
}

export async function checkSyncWrite(values: Record<string, unknown>) {
  if (!canMeasureCapacity()) return
  const entries = Object.entries(values).map(([key, value]) => ({ key, size: itemBytes(key, value) }))
  if (entries.some(entry => entry.size > ITEM_LIMIT)) throw new SyncQuotaError()
  const { total, old } = await usage(entries.map(entry => entry.key))
  if (total + entries.reduce((sum, entry) => sum + entry.size - old[entry.key], 0) > TOTAL_LIMIT ||
    await exceedsKeyLimit(entries.filter(entry => !old[entry.key]).length)) throw new SyncQuotaError()
}

/** A rejected set has committed none of its entries. Other failures retain their recovery path. */
export async function setSyncItems(values: Record<string, unknown>) {
  try { await chrome.storage.sync.set(values) }
  catch (error) {
    if (/quota.?bytes|max.?items/i.test((error as Error).message)) throw new SyncQuotaError()
    throw error
  }
}

export async function readCapacity(layout: CapacityLayout) {
  const { currentKey, targetKey, guard } = layout
  const keys = [targetKey, ...(currentKey ? [currentKey] : []), ...(guard ? [guard.key] : [])]
  const sync = area()!
  const unique = [...new Set(keys)]
  const [total, sizes, retired] = await Promise.all([
    sync.getBytesInUse(null).catch(() => undefined),
    Promise.all(unique.map(key => sync.getBytesInUse(key).catch(() => undefined))),
    layout.retiredKeys?.length ? sync.getBytesInUse(layout.retiredKeys).catch(() => undefined) : 0,
  ])
  const old = new Map(unique.map((key, i) => [key, sizes[i]]))
  const current = currentKey ? old.get(currentKey) || undefined : 0
  const oldTarget = old.get(targetKey)
  const oldGuard = guard ? old.get(guard.key) : 0
  if (current === undefined || total === undefined || oldTarget === undefined || oldGuard === undefined) return { current, total }
  const added = Number(!oldTarget) + Number(!!guard && !oldGuard)
  const blocked = await exceedsKeyLimit(added).catch(() => undefined)
  if (blocked === undefined || retired === undefined) return { current, total }
  const payload = layout.encryptedBytes ?? (currentKey ? current - layout.currentHeader : 2)
  const reading = { current, total, retired, payload, blocked, oldTarget, guardGrowth: guard ? guard.size - oldGuard : 0 }
  return { current, total, reading }
}
export type CapacityResult = Awaited<ReturnType<typeof readCapacity>>
export type CapacityReading = NonNullable<CapacityResult['reading']>

export function projectCapacity(layout: CapacityLayout, reading: CapacityReading, payload: number) {
  const encoded = layout.encryptedBytes === undefined ? payload : 4 * Math.ceil((payload + 16) / 3)
  const size = layout.targetHeader + encoded
  const growth = size - reading.oldTarget + reading.guardGrowth
  const itemFree = ITEM_LIMIT - size
  const syncFree = TOTAL_LIMIT - reading.total - growth
  // Old migration records are removed only after the new record has been verified.
  const free = Math.min(itemFree, syncFree)
  const available = free < 0 ? syncFree : syncFree + reading.retired
  return { growth: growth - reading.retired, free, remaining: Math.min(itemFree, available),
    limiting: itemFree <= available ? 'record' as const : 'sync' as const }
}

export function estimateAccounts(layout: CapacityLayout, reading: CapacityReading, count: number) {
  if (reading.blocked) return 0
  // A reference account (8 ASCII name bytes, 32 Base32 bytes) adds 63 bytes plus a separator.
  const recordBudget = Math.min(ITEM_LIMIT, TOTAL_LIMIT - reading.total + reading.oldTarget - reading.guardGrowth)
  const bodyBudget = recordBudget - layout.targetHeader
  const payloadBudget = layout.encryptedBytes === undefined ? bodyBudget : 3 * Math.floor(bodyBudget / 4) - 16
  return Math.max(0, Math.floor((payloadBudget - reading.payload + Number(count === 0)) / 64))
}
