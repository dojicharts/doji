import { GOOGLE_CALLBACK_PATH } from '../../../packages/core/googleClient'
import type { Language } from '../../../packages/shared/i18n/languages'
import { type SignInResult, googleReturnPage } from '../../../packages/core/googleReturnPage'
import type { GoogleReturn } from '../../../packages/core/ports'
import { type Invoke, orFail } from './failure'

type Return = { id: number; query: string }

export type ListenReturns = (event: string, handler: (event: { payload: Return }) => void) => Promise<() => void>

export type AnswerReturn = (query: URLSearchParams) => Promise<{ result: SignInResult; page: string }>

export const createTauriGoogleReturn = (invoke: Invoke): GoogleReturn => ({
  open: async () => `http://127.0.0.1:${await orFail(invoke<number>('google_return_open'))}${GOOGLE_CALLBACK_PATH}`,
  close: () => {
    void invoke('google_return_close').catch(() => undefined)
  },
})

const unavailable = (language: Language): { result: SignInResult; page: string } => ({
  result: 'unavailable',
  page: googleReturnPage({ result: 'unavailable', theme: null, email: null, language, linkBack: false }),
})

export const answerGoogleReturns = (
  listen: ListenReturns,
  invoke: Invoke,
  answer: AnswerReturn,
  language: Language,
): Promise<() => void> =>
  listen('doji:google-return', ({ payload }) => {
    answer(new URLSearchParams(payload.query))
      .catch(() => unavailable(language))
      .then(({ result, page }) => invoke('google_return_answer', { id: payload.id, result, page }))
      .catch(() => undefined)
  })
