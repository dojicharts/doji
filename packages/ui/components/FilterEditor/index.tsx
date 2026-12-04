import { type KeyboardEvent, type MouseEvent, useEffect, useRef, useState } from 'react'
import { FILTER_FIELDS } from '../../../shared/filters'
import { MAX_FILTER_CONDITIONS } from '../../../shared/limits'
import type { FilterCondition, FilterField, SavedFilter } from '../../../shared/types'
import { focusedBefore, keepTabInside } from '../../domain/dialogFocus'
import { filterFieldName, filterOpName } from '../../domain/filters'
import { useT } from '../../i18n/LanguageContext'
import * as Styles from './styles'

type FilterEditorProps = {
  filter: SavedFilter
  editing: boolean
  onSave: (filter: SavedFilter) => void
  onDelete: (id: string) => void
  onClose: () => void
}

type Draft = { field: FilterField; op: FilterCondition['op']; value: string }

const NEW_CONDITION: Draft = { field: 'rsi', op: 'below', value: '30' }

const toDraft = (condition: FilterCondition): Draft => ({ ...condition, value: String(condition.value) })

const toCondition = (draft: Draft): FilterCondition | null => {
  const value = draft.value.trim() === '' ? Number.NaN : Number(draft.value)
  return Number.isFinite(value) ? { field: draft.field, op: draft.op, value } : null
}

export const FilterEditor = ({ filter, editing, onSave, onDelete, onClose }: FilterEditorProps) => {
  const t = useT()
  const [name, setName] = useState(filter.name)
  const [scope, setScope] = useState(filter.scope)
  const [drafts, setDrafts] = useState<Draft[]>(() => filter.conditions.map(toDraft))
  const dialogRef = useRef<HTMLDivElement>(null)
  const [opener] = useState(focusedBefore)
  const conditions = drafts.map(toCondition)
  const complete = conditions.filter((condition): condition is FilterCondition => condition !== null)
  const ready = name.trim().length > 0 && drafts.length > 0 && complete.length === drafts.length
  const title = editing ? t('filter.editTitle') : t('filter.newTitle')

  const change = (index: number, patch: Partial<Draft>) =>
    setDrafts((current) => current.map((draft, at) => (at === index ? { ...draft, ...patch } : draft)))

  useEffect(() => () => opener?.focus(), [opener])

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') onClose()
    keepTabInside(event, dialogRef.current)
  }

  const handleBackdrop = (event: MouseEvent) => {
    if (event.target === event.currentTarget) onClose()
  }

  const save = () => {
    if (ready) onSave({ id: filter.id, name: name.trim(), scope, conditions: complete })
  }

  return (
    <Styles.Backdrop onClick={handleBackdrop}>
      <Styles.Dialog ref={dialogRef} role="dialog" aria-modal="true" aria-label={title} onKeyDown={handleKeyDown}>
        <Styles.Title>{title}</Styles.Title>
        <Styles.Field>
          {t('filter.name')}
          <Styles.Input aria-label={t('filter.nameLabel')} value={name} maxLength={40} autoFocus onChange={(event) => setName(event.target.value)} />
        </Styles.Field>
        <Styles.Scope role="radiogroup" aria-label={t('filter.applyTo')}>
          <Styles.Radio>
            <input type="radio" name="scope" checked={scope === 'list'} onChange={() => setScope('list')} />
            {t('filter.thisList')}
          </Styles.Radio>
          <Styles.Radio>
            <input type="radio" name="scope" checked={scope === 'all'} onChange={() => setScope('all')} />
            {t('filter.allListsOption')}
          </Styles.Radio>
        </Styles.Scope>
        <Styles.Conditions>
          {drafts.map((draft, index) => (
            <Styles.Condition key={index} role="group" aria-label={t('filter.condition', { number: index + 1 })}>
              <Styles.Select aria-label={t('filter.field')} value={draft.field} onChange={(event) => change(index, { field: event.target.value as FilterField })}>
                {FILTER_FIELDS.map((field) => (
                  <option key={field} value={field}>
                    {filterFieldName(field, t)}
                  </option>
                ))}
              </Styles.Select>
              <Styles.Select
                aria-label={t('filter.comparison')}
                value={draft.op}
                onChange={(event) => change(index, { op: event.target.value as FilterCondition['op'] })}
              >
                <option value="below">{filterOpName('below', t)}</option>
                <option value="above">{filterOpName('above', t)}</option>
              </Styles.Select>
              <Styles.Input aria-label={t('filter.value')} type="number" step="any" value={draft.value} onChange={(event) => change(index, { value: event.target.value })} />
              <Styles.IconButton
                type="button"
                aria-label={t('filter.removeCondition', { number: index + 1 })}
                title={t('filter.removeConditionTitle')}
                onClick={() => setDrafts((current) => current.filter((_, at) => at !== index))}
              >
                ×
              </Styles.IconButton>
            </Styles.Condition>
          ))}
        </Styles.Conditions>
        {drafts.length < MAX_FILTER_CONDITIONS && (
          <Styles.Link type="button" onClick={() => setDrafts((current) => [...current, NEW_CONDITION])}>
            {t('filter.addCondition')}
          </Styles.Link>
        )}
        <Styles.Footer>
          {editing && (
            <Styles.Button type="button" $danger onClick={() => onDelete(filter.id)}>
              {t('filter.delete')}
            </Styles.Button>
          )}
          <Styles.Spacer />
          <Styles.Button type="button" onClick={onClose}>
            {t('filter.cancel')}
          </Styles.Button>
          <Styles.Button type="button" $primary disabled={!ready} onClick={save}>
            {t('filter.save')}
          </Styles.Button>
        </Styles.Footer>
      </Styles.Dialog>
    </Styles.Backdrop>
  )
}
