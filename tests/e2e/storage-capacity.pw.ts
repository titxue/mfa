import { test, expect, accounts } from './extension'
import type { Page } from '@playwright/test'

const samples = (count: number) => Array.from({ length: count }, (_, i) => ({
  name: 'Demo ' + String(i + 1).padStart(3, '0'), secret: 'A'.repeat(32),
}))

async function upload(page: Page, data: typeof accounts) {
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '导入', exact: true }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 'demo.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ accounts: data })) })
}

for (const encrypted of [false, true]) {
  test(`storage details and import at the ${encrypted ? 'encrypted' : 'plaintext'} boundary`, async ({ popup, worker }) => {
    const count = encrypted ? 90 : 123
    await worker.evaluate(async () => {
      await chrome.storage.sync.clear()
      await chrome.storage.local.clear()
      await chrome.storage.sync.set({ language: 'zh-CN' })
    })
    await popup.evaluate(async ({ encrypted, seed }) => {
      const action = async (name: string, args = {}) => {
        const response = await chrome.runtime.sendMessage({ type: 'MFA_VAULT', action: name, ...args })
        if (!response.ok) throw Error(response.error)
        return response.value.revision
      }
      let revision = await action('save', { accounts: seed.slice(0, 1), revision: 'empty' })
      if (encrypted) revision = await action('enable', { revision, nextPassword: crypto.randomUUID() })
      await action('save', { revision, accounts: seed })
    }, { encrypted, seed: samples(count) })
    await popup.reload()
    await popup.getByRole('button', { name: '设置', exact: true }).click()
    const entry = popup.getByRole('button', { name: /存储空间.*预计还能存 1 个账户/ })
    await entry.click()
    const details = popup.getByRole('dialog', { name: '存储空间', exact: true })
    await expect(details.getByRole('meter', { name: '账户库' })).toHaveAttribute('value', encrypted ? '8069' : '8084')
    await details.getByText('这个数量是怎样估算的？').click()
    await expect(details.getByText(/32 个字符的密钥/)).toBeVisible()
    await popup.keyboard.press('Escape')
    await expect(entry).toBeFocused()
    await popup.getByRole('button', { name: '导入', exact: true }).click()
    await popup.locator('input[type=file]').setInputFiles({ name: 'demo.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ accounts: samples(count + 2).slice(count) })) })
    await expect(popup.getByRole('status').filter({ hasText: '账户库空间还差' })).toContainText(encrypted ? '49 B' : '20 B')
    await expect(popup.getByRole('button', { name: '导入 (2)' })).toBeDisabled()
    await popup.getByRole('checkbox').last().uncheck()
    await expect(popup.getByText('账户库预计剩余 ' + (encrypted ? '39' : '44') + ' B')).toBeVisible()
    await popup.getByRole('button', { name: '导入 (1)' }).click()
    await expect(popup.getByRole('dialog')).toHaveCount(0)
    await popup.reload()
    await expect(popup.locator('.sortable-account')).toHaveCount(count + 1)
    await popup.getByRole('button', { name: '设置', exact: true }).click()
    await expect(popup.getByRole('button', { name: /存储空间.*不足 1/ })).toBeVisible()
  })
}

test('a native quota rejection after preflight keeps the vault ready and the checked import retryable', async ({ popup, worker }) => {
  await worker.evaluate(() => {
    const set = chrome.storage.sync.set.bind(chrome.storage.sync)
    let once = true
    chrome.storage.sync.set = async values => {
      if (once && values[(globalThis as any).testVaultKey]) {
        once = false
        throw Error('QUOTA_BYTES quota exceeded')
      }
      return set(values)
    }
  })
  await upload(popup, [{ ...accounts[0], name: 'Capacity retry' }])
  const confirm = popup.getByRole('button', { name: '导入 (1)' })
  await confirm.click()
  await expect(popup.getByRole('dialog').getByRole('alert')).toBeVisible()
  await expect(popup.getByRole('checkbox')).toBeChecked()
  expect(await popup.evaluate(async () => {
    const { value } = await chrome.runtime.sendMessage({ type: 'MFA_VAULT', action: 'snapshot' })
    return [value.accounts.length, value.locked, !!value.syncState]
  })).toEqual([3, false, false])
  await confirm.click()
  await expect(popup.getByRole('dialog')).toHaveCount(0)
  await popup.reload()
  await expect(popup.locator('.sortable-account')).toHaveCount(4)
})

test('the 512th slot can be used but another required key cannot', async ({ popup, worker }) => {
  await worker.evaluate(async () => {
    const count = (await chrome.storage.sync.getKeys()).length
    await chrome.storage.sync.set(Object.fromEntries(Array.from({ length: 512 - count }, (_, i) => ['pad' + i, 0])))
  })
  await upload(popup, [{ ...accounts[0], name: 'Another demo' }])
  const confirm = popup.getByRole('button', { name: '导入 (1)' })
  await expect(popup.getByText(/同步条目已满/)).toBeVisible()
  await expect(confirm).toBeDisabled()
  await worker.evaluate(() => chrome.storage.sync.remove('pad0'))
  await expect(confirm).toBeEnabled()
  await confirm.click()
  await expect(popup.getByRole('dialog')).toHaveCount(0)
  expect(await worker.evaluate(async () => (await chrome.storage.sync.getKeys()).length)).toBe(512)
})

test('confirm rechecks total space and preserves the selection when it is one byte short', async ({ popup, worker }) => {
  await popup.evaluate(async seed => {
    const { value } = await chrome.runtime.sendMessage({ type: 'MFA_VAULT', action: 'snapshot' })
    const result = await chrome.runtime.sendMessage({ type: 'MFA_VAULT', action: 'save', revision: value.revision, accounts: seed })
    if (!result.ok) throw Error(result.error)
  }, samples(1))
  await worker.evaluate(async () => {
    let bytes = 102400 - 128 - await chrome.storage.sync.getBytesInUse(null)
    const pads: Record<string, string> = {}
    for (let i = 0; bytes > 0; i++) {
      const name = 'pad' + i, size = Math.min(8192, bytes)
      pads[name] = 'x'.repeat(size - name.length - 2)
      bytes -= size
    }
    await chrome.storage.sync.set(pads)
  })
  await popup.reload()
  await upload(popup, samples(3).slice(1))
  await expect(popup.getByText('同步区刚好用满')).toBeVisible()
  // Increase an existing filler by one byte between preview and the confirm-time read.
  await popup.evaluate(() => {
    const sync = chrome.storage.sync
    const read = sync.getBytesInUse.bind(sync)
    sync.getBytesInUse = (async keys => {
      if (keys === null) {
        sync.getBytesInUse = read
        const key = 'pad12'
        const value = (await sync.get(key))[key]
        if (typeof value !== 'string') throw Error('missing test filler')
        await sync.set({ [key]: value + 'x' })
      }
      return read(keys)
    }) as typeof sync.getBytesInUse
  })
  await popup.getByRole('button', { name: '导入 (2)' }).click()
  await expect(popup.getByText('同步区空间还差 1 B')).toBeVisible()
  await expect(popup.getByRole('button', { name: '导入 (2)' })).toBeDisabled()
  await expect(popup.getByRole('checkbox', { checked: true })).toHaveCount(2)
  await popup.getByRole('checkbox').last().uncheck()
  await expect(popup.getByText('同步区预计剩余 63 B')).toBeVisible()
  await popup.getByRole('button', { name: '导入 (1)' }).click()
  await expect(popup.getByRole('dialog')).toHaveCount(0)
  expect(await worker.evaluate(() => chrome.storage.sync.getBytesInUse(null))).toBe(102400 - 63)
})

test('a failed total read keeps the legacy account usage visible and offers retry', async ({ popup, worker }) => {
  await worker.evaluate(async seed => {
    await chrome.storage.sync.clear()
    await chrome.storage.local.clear()
    await chrome.storage.sync.set({ accounts: seed, language: 'zh-CN' })
  }, samples(1))
  await popup.reload()
  await popup.evaluate(() => {
    const sync = chrome.storage.sync
    const original = sync.getBytesInUse.bind(sync)
    sync.getBytesInUse = (async keys => {
      if (keys !== null) return original(keys)
      sync.getBytesInUse = original
      throw Error('temporary read error')
    }) as typeof sync.getBytesInUse
  })
  await popup.getByRole('button', { name: '设置', exact: true }).click()
  await popup.getByRole('button', { name: /存储空间.*暂时无法核对容量/ }).click()
  const dialog = popup.getByRole('dialog')
  await expect(dialog.getByRole('meter', { name: '账户库' })).toHaveAttribute('value', '73')
  await expect(dialog.getByRole('meter', { name: '同步区' })).toHaveCount(0)
  await dialog.getByRole('button').filter({ hasNotText: '关闭' }).click()
  await expect(dialog.getByRole('meter', { name: '同步区' })).toBeVisible()
})
