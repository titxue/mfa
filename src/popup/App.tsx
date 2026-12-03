import React, { useState, useEffect } from 'react'
import { Header } from '@/components/Header'
import { AccountList } from '@/components/AccountList'
import { AddAccountModal } from '@/components/AddAccountModal'
import { SettingsModal } from '@/components/SettingsModal'
import { ImportAccountsDialog } from '@/components/ImportAccountsDialog'
import type { ImportChunk } from '@/utils/otp-import'
import { useAccounts } from '@/hooks/useAccounts'
import { useTOTP } from '@/hooks/useTOTP'
import type { Account } from '@/types'
import { UnlockScreen } from '@/components/PasswordProtection'
import { vaultRequest } from '@/utils/vault-client'
import { useI18n } from '@/contexts/I18nContext'
import { securityError } from '@/locales/security'
import { legacyStrings } from '@/locales/legacy-vault'
import { toast } from 'sonner'
import { SyncRecovery } from '@/components/SyncRecovery'

/**
 * 主应用组件
 */
export function App() {
  const state = useAccounts()
  if (!state.loading && state.syncState) return <SyncRecovery key={state.revision} reload={state.reload} />
  if (state.loading || state.locked) return <UnlockScreen loading={state.loading} error={state.error} reload={state.reload} />
  return <UnlockedApp state={state} />
}

function UnlockedApp({ state }: { state: ReturnType<typeof useAccounts> }) {
  const { accounts, addAccount, deleteAccount, updateAccounts, updateAccount } = state
  const { locale } = useI18n()
  const { codes, remaining, remainings } = useTOTP(accounts)
  const [showAddModal, setShowAddModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [importChunks, setImportChunks] = useState<ImportChunk[] | null>(null)
  const [editingAccount, setEditingAccount] = useState<Account | null>(null)
  useEffect(() => {
    setShowEditModal(false)
    setEditingAccount(null)
  }, [state.revision])

  const handleEditAccount = (accountName: string) => {
    const account = accounts.find(a => a.name === accountName)
    if (account) {
      setEditingAccount(account)
      setShowEditModal(true)
    }
  }

  return (
    <div className="flex flex-col h-[600px] w-[380px] bg-background">
      <Header
        saving={state.isSaving}
        onAddAccount={() => setShowAddModal(true)}
        onOpenSettings={() => setShowSettings(true)}
        onLock={state.protected ? async () => {
          try { await vaultRequest('lock'); await state.reload() }
          catch (e) { toast.error(securityError(locale, e)) }
        } : undefined}
      />

      {state.storageMode === 'legacy' && <p className="px-4 py-2 text-xs text-muted-foreground">{legacyStrings(locale).notice}</p>}

      {state.error && <p role="alert" className="px-4 text-xs text-destructive">{securityError(locale, state.error)}</p>}

      <div className="flex-1">
        <AccountList
          saving={state.isSaving}
          accounts={accounts}
          codes={codes}
          remaining={remaining}
          remainings={remainings}
          onDeleteAccount={deleteAccount}
          onEditAccount={handleEditAccount}
          onReorder={updateAccounts}
        />
      </div>

      <AddAccountModal
        open={showAddModal}
        onOpenChange={setShowAddModal}
        mode="add"
        onAdd={addAccount}
        onImportData={chunks => { setShowAddModal(false); setImportChunks(chunks) }}
      />

      <AddAccountModal
        open={showEditModal}
        onOpenChange={setShowEditModal}
        mode="edit"
        initialData={editingAccount || undefined}
        onEdit={updateAccount}
      />

      <SettingsModal
        capacityLayout={state.capacityLayout}
        protected={state.protected}
        revision={state.revision}
        reload={state.reload}
        open={showSettings}
        onOpenChange={setShowSettings}
        accounts={accounts}
        onOpenImport={() => { setShowSettings(false); setImportChunks([]) }}
      />
      {importChunks !== null && <ImportAccountsDialog initialChunks={importChunks} accounts={accounts} capacityLayout={state.capacityLayout}
        saveError={state.error} onImport={updateAccounts} onClose={() => setImportChunks(null)} />}
    </div>
  )
}
