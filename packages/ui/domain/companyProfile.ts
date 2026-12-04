import type { Language } from '../../shared/i18n/languages'
import type { Translate } from '../../shared/i18n/translate'
import type { CompanyProfile, Earnings } from '../../shared/types'
import { formatPrice } from '../chart/format'
import { dateFormat } from '../i18n/formats'

export type ProfileRow = { label: string; value: string }

const amount = (value: number, currency: string | null): string =>
  new Intl.NumberFormat('en-US', {
    notation: 'compact',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
    ...(currency ? { style: 'currency', currency, currencyDisplay: 'narrowSymbol' } : {}),
  }).format(value)

export const earningsDay = (earnings: Earnings | null, language: Language): string | null =>
  earnings?.next
    ? `${earnings.nextIsEstimate ? '~' : ''}${dateFormat(language, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${earnings.next}T00:00:00Z`))}`
    : null

const twoDecimals = (value: number): string => value.toFixed(2)

const joined = (parts: (string | null)[]): string | null => {
  const present = parts.filter((part): part is string => part !== null)
  return present.length > 0 ? present.join(' · ') : null
}

export const profileRows = (profile: CompanyProfile, symbol: string, nextEarnings: string | null, t: Translate): ProfileRow[] => {
  const { currency } = profile
  const rows: [string, string | null][] = [
    [t('company.marketCap'), profile.marketCap === null ? null : amount(profile.marketCap, currency)],
    [t('company.totalAssets'), profile.totalAssets === null ? null : amount(profile.totalAssets, currency)],
    [
      t('company.pe'),
      joined([
        profile.trailingPE === null ? null : twoDecimals(profile.trailingPE),
        profile.forwardPE === null ? null : t('company.forwardPe', { value: twoDecimals(profile.forwardPE) }),
      ]),
    ],
    [t('company.dividendYield'), profile.dividendYield === null ? null : `${twoDecimals(profile.dividendYield * 100)}%`],
    [
      t('company.range52'),
      profile.low52 === null || profile.high52 === null ? null : `${formatPrice(profile.low52, symbol)} – ${formatPrice(profile.high52, symbol)}`,
    ],
    [t('company.sector'), joined([profile.sector, profile.industry])],
    [t('company.category'), profile.category],
    [t('company.nextEarnings'), nextEarnings],
    [t('company.beta'), profile.beta === null ? null : twoDecimals(profile.beta)],
    [t('company.employees'), profile.employees === null ? null : profile.employees.toLocaleString('en-US')],
    [t('company.country'), profile.country],
  ]
  return rows.flatMap(([label, value]) => (value === null ? [] : [{ label, value }]))
}
