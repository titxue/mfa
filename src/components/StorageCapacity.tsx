import { useI18n } from '@/contexts/I18nContext'
import { securityStrings } from '@/locales/security'
import { AlertTriangle, Cloud, Database, ChevronDown, Check } from 'lucide-react'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { ITEM_LIMIT, TOTAL_LIMIT, estimateAccounts, projectCapacity, type CapacityLayout, type CapacityResult } from '@/utils/storage-capacity'

/** Use integer bytes for exact usage and deficits. 1 KiB = 1,024 B. */
function bytes(value: number, locale: string, compact = false) {
  const kb = compact && value >= 1024
  return new Intl.NumberFormat(locale, { maximumFractionDigits: kb ? 1 : 0 }).format(kb ? value / 1024 : value) + (kb ? ' KiB' : ' B')
}

export function useEstimate(layout: CapacityLayout | undefined, result: CapacityResult | undefined, count: number) {
  const { t, locale } = useI18n()
  const reading = result?.reading
  if (!layout || !reading) return { summary: result ? t('storage.unknown') : securityStrings(locale).loading }
  const estimate = estimateAccounts(layout, reading, count)
  const budget = projectCapacity(layout, reading, reading.payload).free
  const full = reading.blocked || (budget <= 0 && (reading.current >= ITEM_LIMIT || reading.total >= TOTAL_LIMIT))
  const number = estimate === 0 && !full ? t('storage.subOne') : estimate.toLocaleString(locale)
  return { number, summary: t('storage.entry', { n: number }), status: reading.blocked ? t('storage.keys') :
    full ? t('storage.full') : budget <= 1024 ? t('storage.low') : undefined, full }
}

function QuotaRow({ kind, used, loading }: { kind: 'record' | 'sync'; used?: number; loading: boolean }) {
  const { t, locale } = useI18n()
  const limit = kind === 'record' ? ITEM_LIMIT : TOTAL_LIMIT
  const Icon = kind === 'record' ? Database : Cloud
  const label = t(`storage.${kind}`)
  const free = used === undefined ? undefined : Math.max(0, limit - used)
  return <section className="space-y-1.5 text-xs tabular-nums">
    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Icon size={15} aria-hidden className={free === 0 ? 'text-destructive' : free !== undefined && free <= 1024 ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'} />{label}
      </h3>
      {free !== undefined && <span>{t('storage.free', { n: bytes(free, locale, true) })}</span>}
    </div>
    {used === undefined ? <p className="text-muted-foreground">{loading ? securityStrings(locale).loading : t('storage.unknown')}</p> : <>
      <meter className="storage-meter" min={0} max={limit} value={used} aria-label={label}
        aria-valuetext={t('storage.used', { n: bytes(used, locale) }) + ' / ' + bytes(limit, locale)} />
      <div className="flex flex-wrap justify-between gap-x-2 text-muted-foreground">
        <span>{t('storage.used', { n: bytes(used, locale) })}</span>
        <span>{t('storage.total', { n: bytes(limit, locale, true) })}</span>
      </div>
    </>}
  </section>
}

type Estimate = ReturnType<typeof useEstimate>
export function StorageDetails({ result, estimate, count, encrypted, retry }: {
  result?: CapacityResult; estimate: Estimate; count: number; encrypted: boolean; retry: () => void
}) {
  const { t, locale } = useI18n()
  return <div dir={locale === 'ar-SA' ? 'rtl' : 'ltr'} className="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-6 py-5">
    <Card className="space-y-2 bg-muted/20 p-4 shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">{t('storage.estimate')}</h3>
        {estimate.status && <span className="flex items-start gap-1 text-xs">
          <AlertTriangle size={13} aria-hidden className={estimate.full ? 'shrink-0 text-destructive' : 'shrink-0 text-amber-700 dark:text-amber-300'} />{estimate.status}
        </span>}
      </div>
      {estimate.number !== undefined ? <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <strong className="text-4xl font-semibold leading-tight tracking-tight tabular-nums">{estimate.number}</strong>{t('storage.accounts')}
      </p> : <p role="status" className="text-sm">{estimate.summary}</p>}
      <p className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span>{t('storage.existing', { n: count.toLocaleString(locale) })}</span><span aria-hidden>·</span>
        <span>{t(encrypted ? 'storage.protected' : 'storage.plain')}</span>
      </p>
    </Card>
    <QuotaRow kind="record" used={result?.current} loading={!result} />
    <QuotaRow kind="sync" used={result?.total} loading={!result} />
    {result && !result.reading && <Button variant="outline" size="sm" onClick={retry}>{securityStrings(locale).retry}</Button>}
    <details className="group border-t pt-3">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-sm py-1 text-xs font-medium">
        {t('storage.method')}<ChevronDown size={14} aria-hidden className="shrink-0 group-open:rotate-180" />
      </summary>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {t('storage.sample')} {t(encrypted ? 'storage.encryptedSize' : 'storage.normalSize')}
      </p>
    </details>
  </div>
}

export function ImportCapacity({ result, projection, removingOneFits, retry }: {
  result?: CapacityResult; projection?: ReturnType<typeof projectCapacity>; removingOneFits: boolean; retry: () => void
}) {
  const { t, locale } = useI18n()
  const blocked = result?.reading?.blocked
  const short = projection && projection.free < 0
  const area = projection && t(`storage.${projection.limiting}`)
  const message = blocked ? t('storage.keys') : projection && area ?
    t(short ? 'storage.short' : projection.remaining === 0 ? 'storage.exact' : 'storage.fits', { area, n: bytes(Math.abs(projection.remaining), locale) }) :
    result ? t('storage.unknown') : securityStrings(locale).loading
  const Icon = short || blocked ? AlertTriangle : Check
  return <div dir={locale === 'ar-SA' ? 'rtl' : 'ltr'} className={`rounded-md border px-3 py-2 text-xs ${short || blocked ? 'border-destructive/40' : 'bg-muted/20'}`}>
    <div role="status" aria-atomic="true" className="space-y-1">
      <p className="flex items-start gap-1.5 font-medium">
        {projection && <Icon size={14} aria-hidden className={short || blocked ? 'shrink-0 text-destructive' : 'shrink-0'} />}{message}
      </p>
      {removingOneFits && <p>{t('storage.removeOne')}</p>}
      {projection && !blocked && <p className="text-muted-foreground">{t('storage.growth', { n: bytes(projection.growth, locale) })}</p>}
    </div>
    {result && !result.reading && <Button variant="link" size="sm" className="h-auto px-0 py-1" onClick={retry}>{securityStrings(locale).retry}</Button>}
  </div>
}
