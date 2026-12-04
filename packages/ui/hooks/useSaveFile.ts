import { useCallback } from 'react'
import { useDoji } from '../api/DojiContext'
import { downloadBlob } from '../domain/download'
import { useT } from '../i18n/LanguageContext'

export const useSaveFile = (): {
  saveBlob: (file: Blob, name: string) => void
  saveText: (text: string, name: string, type?: string) => void
} => {
  const saveFile = useDoji().desktop?.saveFile
  const t = useT()
  const saveBlob = useCallback(
    (file: Blob, name: string): void => {
      if (!saveFile) {
        downloadBlob(file, name)
        return
      }
      saveFile(name, file, t('native.couldNotSave')).catch((error: unknown) => console.error('Could not save', name, error))
    },
    [saveFile, t],
  )
  const saveText = useCallback(
    (text: string, name: string, type = 'application/json'): void => saveBlob(new Blob([text], { type }), name),
    [saveBlob],
  )
  return { saveBlob, saveText }
}
