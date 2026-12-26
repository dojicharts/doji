import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import packageJson from '../../package.json' with { type: 'json' }
import { DojiProvider } from '../../packages/ui/api/DojiContext'
import { isApiError } from '../../packages/ui/api/client'
import { pickLanguage } from '../../packages/shared/i18n/languages'
import { translator } from '../../packages/shared/i18n/translate'
import { systemLanguages } from '../../packages/ui/i18n/formats'
import { leaveFor } from '../../packages/ui/domain/leaveFor'
import { App } from '../../packages/ui/App'
import { aiToolsFor, createAiHost } from './aiApps'
import { closeWhenSaved } from './closing'
import { type Launch, dataFolderOf, dojiOptionsFor, openDoji } from './openDoji'
import { createPendingWork } from './pendingWork'
import { answerAiApps } from './tauri/aiConnection'
import { createTauriDesktop } from './tauri/desktop'
import { asError } from './tauri/failure'
import { answerGoogleReturns } from './tauri/googleReturn'
import { createTauriPorts } from './tauri/ports'
import { createTauriUpdates } from './tauri/updates'
import { pressButton } from './testClick'

const root = document.getElementById('root') as HTMLElement

const problemOf = (error: unknown): string => (isApiError(error) ? error.code : asError(error).message)

const rendered = async (): Promise<void> => {
  while (root.childElementCount === 0) await new Promise((wake) => setTimeout(wake, 50))
}

const boot = async (): Promise<void> => {
  const work = createPendingWork()
  await listen(
    'doji:closing',
    closeWhenSaved({
      leave: () => window.dispatchEvent(new Event('pagehide')),
      settled: work.settled,
      done: () => invoke('close_now'),
    }),
  )
  await listen('doji:hidden', () => window.dispatchEvent(new Event('pagehide')))
  const launch = await invoke<Launch>('launch')
  await invoke('use_data_folder', { folder: dataFolderOf(launch) })
  const { client, answerGoogle, askDoji } = openDoji(
    createTauriPorts(work),
    dojiOptionsFor(launch, packageJson.version),
    work,
    { ...createTauriDesktop(invoke, launch.system), updates: createTauriUpdates(invoke, listen) },
  )
  await answerGoogleReturns(listen, invoke, answerGoogle, pickLanguage(systemLanguages()))
  await answerAiApps(listen, invoke, createAiHost({ makeServer: aiToolsFor(askDoji, packageJson.version) }))
  if (launch.testHooks) {
    await listen('doji:test-sign-in', () => {
      client.google.signIn().then(
        ({ url }) => leaveFor(url),
        (error: unknown) => console.error('Could not start the sign-in:', error),
      )
    })
    await listen<string>('doji:test-click', ({ payload }) => {
      void pressButton(payload).then((pressed) => {
        if (!pressed) console.error('No button called', payload)
      })
    })
  }
  createRoot(root).render(
    <StrictMode>
      <DojiProvider value={client}>
        <App />
      </DojiProvider>
    </StrictMode>,
  )
  await rendered()
  try {
    const state = await client.getState()
    await invoke('page_ready', { lists: state.watchlists.length })
  } catch (error) {
    await invoke('page_ready', { problem: problemOf(error) })
  }
}

boot().catch(async (error: unknown) => {
  const message = problemOf(error)
  Object.assign(root.style, { padding: '24px', font: '14px system-ui, sans-serif', color: '#e8e6e3', background: '#151412', minHeight: '100vh' })
  document.body.style.margin = '0'
  document.body.style.background = '#151412'
  root.textContent = translator(pickLanguage(systemLanguages()))('native.couldNotOpen', { message })
  await invoke('page_ready', { problem: message }).catch(() => undefined)
})
