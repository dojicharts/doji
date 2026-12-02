import { todayIso, weeksBetween } from '../packages/shared/dates'

export const weeksBackTo = (date: string): number => weeksBetween(date, todayIso())
