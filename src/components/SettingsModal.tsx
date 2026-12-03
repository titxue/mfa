import React, { useRef, useEffect } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Card } from '@/components/ui/card'
import { Github, Star, ArrowUpRight, ChevronRight, HardDrive, ChevronDown, Sun, Moon, Monitor } from 'lucide-react'
import { useTheme } from '@/contexts/ThemeContext'
import { useI18n } from '@/contexts/I18nContext'
import { ImportExportManager } from '@/utils/import-export'
import { StorageManager } from '@/utils/storage'
import { VERSION } from '@/version'
import type { Account, Language } from '@/types'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { LANGUAGE_CONFIGS } from '@/locales'
import { useSettings } from '@/hooks/useSettings'
import { SiteAccessSettings } from './SiteAccessSettings'
import { PasswordProtection } from './PasswordProtection'
import { Input } from './ui/input'
import { securityStrings, securityError } from '@/locales/security'
import { vaultRequest } from '@/utils/vault-client'
import { importStrings } from '@/locales/import'
import { bindingStrings } from '@/steam-link/strings'

import { useStorageCapacity } from '@/hooks/useStorageCapacity'
import type { CapacityLayout } from '@/utils/storage-capacity'
import { StorageDetails, useEstimate } from './StorageCapacity'

function ReviewConfirmation() {
  const { t, locale } = useI18n()
  const [confirmed, setConfirmed] = React.useState<boolean | null>(null)
  const [saving, setSaving] = React.useState(false)

  useEffect(() => {
    let mounted = true
    void StorageManager.getReviewConfirmation().then(value => {
      if (mounted) setConfirmed(value)
    })
    return () => { mounted = false }
  }, [])

  async function changeConfirmation(next: boolean) {
    const previous = confirmed
    setConfirmed(next)
    setSaving(true)
    try {
      await StorageManager.saveReviewConfirmation(next)
    } catch (error) {
      setConfirmed(previous)
      toast.error(securityError(locale, error))
    } finally {
      setSaving(false)
    }
  }

  return (
    <label className="relative -ms-3.5 grid size-11 shrink-0 place-items-center">
      <input
        type="checkbox"
        className="peer absolute inset-0 m-0 size-full cursor-pointer opacity-0 disabled:cursor-wait"
        aria-label={t('settings.reviewConfirmed')}
        title={t('settings.reviewConfirmed')}
        checked={confirmed === true}
        disabled={confirmed === null || saving}
        onChange={event => void changeConfirmation(event.currentTarget.checked)}
      />
      <Star size={18} aria-hidden="true" className="review-star pointer-events-none" />
    </label>
  )
}

interface SettingsModalProps {
  capacityLayout?: CapacityLayout
  open: boolean
  onOpenChange: (open: boolean) => void
  accounts: Account[]
  onOpenImport: () => void
  protected: boolean
  revision: string
  reload: () => Promise<void>
}

/**
 * 设置模态框
 */
export function SettingsModal({
  open,
  onOpenChange,
  accounts,
  onOpenImport,
  protected: protectedMode,
  capacityLayout,
  revision,
  reload
}: SettingsModalProps) {
  const { t, locale, setLocale, resetLanguage } = useI18n()
  const { theme, saving: themeSaving, setTheme } = useTheme()
  const { settings, loading: settingsLoading, saving: settingsSaving, updateSettings } = useSettings()
  const [details, setDetails] = React.useState(false)
  const entry = useRef<HTMLButtonElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const { result, refresh } = useStorageCapacity(open ? capacityLayout : undefined)
  const estimate = useEstimate(capacityLayout, result, accounts.length)
  const returnToSettings = () => {
    setDetails(false)
    requestAnimationFrame(() => entry.current?.focus({ preventScroll: true }))
  }
  useEffect(() => {
    if (!open) setDetails(false)
    else if (details) title.current?.focus({ preventScroll: true })
  }, [open, details])
  const [languageSaving, setLanguageSaving] = React.useState(false)
  const s = securityStrings(locale)
  const [plainExport, setPlainExport] = React.useState(false)
  const [backupPassword, setBackupPassword] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => { if (!open) { setBackupPassword(''); setExportDialog(false) } }, [open])
  const clickCountRef = useRef(0)
  const lastClickTimeRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [exportDialog, setExportDialog] = React.useState(false)

  // 导出账户
  const handleExport = () => {
    if (accounts.length === 0) {
      toast.error(t('toast.no_accounts_to_export'))
      return
    }
    setPlainExport(false)
    setBackupPassword('')
    setExportDialog(true)
  }

  const confirmExport = async () => {
    if (busy) return
    setBusy(true)
    try {
      const data = await vaultRequest<string>('backup', { plain: plainExport, password: backupPassword })
      if (!alive.current) return
      ImportExportManager.downloadJSON(data)
      toast.success(t('toast.export_success'))
      setExportDialog(false)
    } catch (e) { if (alive.current) toast.error(securityError(locale, e)) }
    finally { setBusy(false); setBackupPassword('') }
  }

  // 切换语言
  const handleLanguageChange = async (newLocale: Language) => {
    if (languageSaving) return
    setLanguageSaving(true)
    try {
      await setLocale(newLocale)
      toast.success(t('toast.language_changed'))
    } catch { toast.error(securityError(locale, new Error('storageError'))) }
    finally { setLanguageSaving(false) }
  }

  // 连续点击重置语言（隐藏功能）
  const handleLanguageTitleClick = () => {
    if (languageSaving) return
    const now = Date.now()
    const timeSinceLastClick = now - lastClickTimeRef.current

    if (timeSinceLastClick > 500) {
      clickCountRef.current = 1
    } else {
      clickCountRef.current++
    }

    lastClickTimeRef.current = now

    if (clickCountRef.current === 3) {
      setLanguageSaving(true)
      void resetLanguage()
        .then(() => toast.success(t('toast.language_reset')))
        .catch(() => toast.error(securityError(locale, new Error('storageError'))))
        .finally(() => setLanguageSaving(false))
      clickCountRef.current = 0
      lastClickTimeRef.current = 0
    }

    if (timerRef.current) {
      clearTimeout(timerRef.current)
    }

    timerRef.current = setTimeout(() => {
      clickCountRef.current = 0
      lastClickTimeRef.current = 0
    }, 500)
  }

  // 清理定时器
  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
      }
    }
  }, [])

  return (
    <>
      <Dialog open={open} onOpenChange={value => { if (!value && details) returnToSettings(); else onOpenChange(value) }}>
        <DialogContent closeLabel={details ? t('button.close') : undefined} className="flex max-h-[calc(100vh-2rem)] flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b px-6 py-5">
            <DialogTitle ref={title} tabIndex={-1} className="outline-none">{t(details ? 'storage.title' : 'settings.title')}</DialogTitle>
            <DialogDescription className="sr-only">
              {details ? estimate.summary : t('settings.language')}
            </DialogDescription>
          </DialogHeader>

          {details && <StorageDetails result={result} estimate={estimate} count={accounts.length} encrypted={protectedMode} retry={refresh} />}
          <div hidden={details} className="min-h-0 space-y-6 overflow-y-auto overscroll-contain px-6 py-5">
            <fieldset disabled={themeSaving} className="space-y-2">
              <legend className="text-sm font-semibold">{t('settings.appearance')}</legend>
              <div className="grid grid-cols-3 gap-2">
                {([
                  ['light', Sun], ['dark', Moon], ['system', Monitor],
                ] as const).map(([value, Icon]) => (
                  <label key={value} className="min-w-0 cursor-pointer">
                    <input
                      type="radio"
                      name="theme"
                      value={value}
                      checked={theme === value}
                      onChange={() => void setTheme(value).catch(() => toast.error(securityError(locale, new Error('storageError'))))}
                      className="peer sr-only"
                    />
                    <span className="flex h-full flex-col items-center gap-2 rounded-lg border bg-background px-2 py-3 text-center text-xs text-muted-foreground peer-checked:border-primary peer-checked:bg-muted peer-checked:text-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2 peer-disabled:opacity-60">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {t(`settings.theme.${value}`)}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            {/* 语言设置 */}
            <div className="space-y-2">
              <h3
                className="text-sm font-semibold cursor-pointer select-none hover:text-primary transition-colors"
                onClick={handleLanguageTitleClick}
              >
                {t('settings.language')}
              </h3>
              <div className="space-y-2">
                <Label htmlFor="language">{t('settings.languageTitle')}</Label>
                <div className="relative">
                  <select
                    disabled={languageSaving}
                    id="language"
                    value={locale}
                    onChange={(event) => {
                      void handleLanguageChange(event.target.value as Language)
                    }}
                    className="block h-9 w-full appearance-none rounded-md border border-solid border-input bg-background px-3 py-2 pr-10 text-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-inset focus:ring-ring"
                  >
                    {LANGUAGE_CONFIGS.map((config) => (
                      <option key={config.code} value={config.code}>
                        {config.nativeName}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('settings.languageDesc')}
                </p>
              </div>
            </div>

            <PasswordProtection protected={protectedMode} revision={revision} reload={reload} />

            {/* 自动填充设置 */}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">{t('settings.autofill')}</h3>
              <SiteAccessSettings />
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-medium">{t('settings.inlineMenu')}</p>
                    <p className="text-xs text-muted-foreground">
                      {t('settings.inlineMenuDesc')}
                    </p>
                  </div>
                  <Switch
                    className="flex-shrink-0"
                    disabled={settingsLoading || settingsSaving}
                    checked={settings.autofillInlineMenu}
                    onCheckedChange={(value) =>
                      void updateSettings({ autofillInlineMenu: value }).catch(error => toast.error(securityError(locale, error)))
                    }
                  />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <p className="text-sm font-medium">{t('settings.clipboardFallback')}</p>
                    <p className="text-xs text-muted-foreground">
                      {t('settings.clipboardFallbackDesc')}
                    </p>
                  </div>
                  <Switch
                    className="flex-shrink-0"
                    disabled={settingsLoading || settingsSaving}
                    checked={settings.clipboardFallback}
                    onCheckedChange={(value) =>
                      void updateSettings({ clipboardFallback: value }).catch(error => toast.error(securityError(locale, error)))
                    }
                  />
                </div>
              </div>
            </div>

            {/* 账户管理 */}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">{t('settings.accountManagement')}</h3>
              <div className="space-y-2">
                {capacityLayout && <Button ref={entry} variant="outline" dir={locale === 'ar-SA' ? 'rtl' : 'ltr'}
                  className="h-auto w-full justify-start gap-3 whitespace-normal px-3 py-2.5 text-start" onClick={() => setDetails(true)}>
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"><HardDrive size={16} aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{t('storage.title')}</span>
                    <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{estimate.summary}</span>
                  </span>
                  <ChevronRight size={15} aria-hidden className="shrink-0 text-muted-foreground rtl:rotate-180" />
                </Button>}
                <Button variant="outline" className="w-full" onClick={handleExport}>
                  {t('settings.export')}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {t('settings.exportDesc')}
                </p>

                <Button variant="outline" className="w-full" onClick={onOpenImport}>
                  {t('settings.import')}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {importStrings(locale).description}
                </p>
                <Button variant="outline" className="w-full" disabled={typeof chrome === 'undefined' || !chrome.runtime?.id} onClick={() => {
                  const url = chrome.runtime.getURL('steam-link.html')
                  void chrome.tabs.query({ url }).then(tabs => {
                    if (tabs[0]?.id !== undefined) return chrome.tabs.update(tabs[0].id, { active: true })
                    return chrome.tabs.create({ url })
                  }).catch(() => toast.error(t('toast.fill_failed')))
                }}>{bindingStrings(locale).title}</Button>
              </div>
            </div>

            {/* 关于 */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">{t('settings.about')}</h3>
              <Card className="bg-muted/20 px-3.5 shadow-none">
                <div className="flex items-center gap-2.5 border-b py-3.5">
                  <img src="icons/icon48.png" alt="" width="36" height="36" className="shrink-0 rounded-lg" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <p className="text-sm font-semibold">{t('settings.appName')}</p>
                      <span className="text-xs tabular-nums text-muted-foreground">v{VERSION}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">{t('settings.appDescription')}</p>
                  </div>
                </div>
                <a className="about-link" href={t('settings.appGithubUrl')} target="_blank" rel="noopener noreferrer">
                  <Github size={16} className="me-2" aria-hidden="true" />
                  {t('settings.appGithub')}
                  <ArrowUpRight size={13} aria-hidden="true" />
                </a>
                <div className="flex items-center border-t py-0.5">
                  <ReviewConfirmation />
                  <a className="about-link" href="https://chromewebstore.google.com/detail/dhipejmoajhjflafhbibojfoeogbmjgf/reviews/my-review" target="_blank" rel="noopener noreferrer">
                    {t('settings.rateExtension')}
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </a>
                </div>
              </Card>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 导出确认对话框 */}
      <AlertDialog open={exportDialog} onOpenChange={value => { if (!busy) { setExportDialog(value); setBackupPassword('') } }}>
        <AlertDialogContent className="export-confirm-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('dialog.export_title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('dialog.export_message', { count: accounts.length })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {protectedMode && <div className="space-y-3">
            <Label htmlFor="backup-format">{s.encrypted} / {s.plain}</Label>
            <select id="backup-format" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={plainExport ? 'plain' : 'encrypted'} disabled={busy} onChange={e => setPlainExport(e.target.value === 'plain')}>
              <option value="encrypted">{s.encrypted}</option><option value="plain">{s.plain}</option>
            </select>
            {plainExport && <><p className="text-xs text-muted-foreground">{s.plainWarning}</p><Label htmlFor="export-password">{s.password}</Label><Input id="export-password" type="password" autoComplete="current-password" value={backupPassword} disabled={busy} onChange={e => setBackupPassword(e.target.value)} /></>}
          </div>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t('button.cancel')}</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={e => { e.preventDefault(); void confirmExport() }}>
              {t('button.export')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </>
  )
}
