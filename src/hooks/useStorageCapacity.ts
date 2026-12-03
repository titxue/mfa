import { useCallback, useEffect, useRef, useState } from 'react'
import { readCapacity, type CapacityLayout, type CapacityResult } from '@/utils/storage-capacity'

export function useStorageCapacity(layout?: CapacityLayout) {
  const [sample, setSample] = useState<{ layout: CapacityLayout; result: CapacityResult }>()
  const generation = useRef(0)
  const refresh = useCallback(async () => {
    if (!layout) return
    const request = ++generation.current
    const result = await readCapacity(layout).catch(() => ({} as CapacityResult))
    if (request !== generation.current) return
    setSample({ layout, result })
    return result.reading
  }, [layout])

  useEffect(() => {
    if (!layout) { setSample(undefined); return }
    void refresh()
    const changed = (_: unknown, area: string) => { if (area === 'sync') void refresh() }
    chrome.storage.onChanged.addListener(changed)
    return () => { generation.current++; chrome.storage.onChanged.removeListener(changed) }
  }, [layout, refresh])

  return { result: sample?.layout === layout ? sample?.result : undefined, refresh }
}
