export type BackupSourceId = 'twelveData' | 'alphaVantage' | 'finnhub'

export type BackupSource = { id: BackupSourceId; name: string }

export type YahooStatus = { answering: boolean; backup: boolean }

export type BackupStatus = { sources: (BackupSource & { configured: boolean })[] }

export const BACKUP_NAMES: Record<BackupSourceId, string> = {
  twelveData: 'Twelve Data',
  alphaVantage: 'Alpha Vantage',
  finnhub: 'Finnhub',
}

// In the order Settings shows them, which for the histories is also the order they are asked in.
export const BACKUP_SOURCES: readonly BackupSource[] = (['twelveData', 'alphaVantage', 'finnhub'] as const).map((id) => ({
  id,
  name: BACKUP_NAMES[id],
}))

export const isBackupSourceId = (value: unknown): value is BackupSourceId => BACKUP_SOURCES.some((source) => source.id === value)
