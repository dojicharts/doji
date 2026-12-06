import { displaySymbol } from '../../../shared/symbols'
import type { CompanyProfile } from '../../../shared/types'
import { profileRows } from '../../domain/companyProfile'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type CompanyPanelProps = {
  symbol: string
  profile: CompanyProfile | null | undefined
  nextEarnings: string | null
}

const hostOf = (website: string): string => {
  try {
    return new URL(website).hostname.replace(/^www\./, '')
  } catch {
    return website
  }
}

const Details = ({ symbol, profile, nextEarnings }: CompanyPanelProps) => {
  const t = useT()
  if (profile === undefined) return <Styles.Note>{t('company.loading')}</Styles.Note>
  if (profile === null) return <Styles.Note>{t('company.none', { symbol: displaySymbol(symbol) })}</Styles.Note>
  return (
    <>
      {profile.name && <Styles.Name>{profile.name}</Styles.Name>}
      <Styles.Rows>
        {profileRows(profile, symbol, nextEarnings, t).map((row) => (
          <Styles.Row key={row.label}>
            <Styles.Term>{row.label}</Styles.Term>
            <Styles.Value>{row.value}</Styles.Value>
          </Styles.Row>
        ))}
      </Styles.Rows>
      {profile.summary && <Styles.Summary title={profile.summary}>{profile.summary}</Styles.Summary>}
      {profile.website && (
        <Styles.Site href={profile.website} target="_blank" rel="noreferrer">
          {hostOf(profile.website)}
        </Styles.Site>
      )}
    </>
  )
}

export const CompanyPanel = (props: CompanyPanelProps) => (
  <Styles.Body>
    <Details {...props} />
  </Styles.Body>
)
