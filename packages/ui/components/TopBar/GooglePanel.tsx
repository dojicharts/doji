import { type Ref, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { type GoogleApi, type GoogleStatus, type GoogleSummary, isApiError } from '../../api/client'
import { useDoji } from '../../api/DojiContext'
import { type DriveNews, driveLook, initialOf, newsText } from '../../domain/driveLook'
import { summaryText } from '../../domain/driveText'
import { leaveFor } from '../../domain/leaveFor'
import { RevokeAccessDialog } from '../RevokeAccessDialog'
import * as Styles from './styles'

type GooglePanelProps = {
  api?: GoogleApi
  // Takes the page to Google's.
  leave?: (url: string) => void
  // Saves what is pending, before leaving: false when it cannot be saved.
  saveFirst?: () => Promise<boolean>
  // Whether the top bar knows of a question of Google Drive, and where it learns what this panel is told.
  asking?: boolean
  told?: (status: GoogleStatus) => void
  // The menu of the account, or the section of Settings that stands in for it.
  place?: 'account' | 'settings'
  // Whether the account is hidden from the top bar, and what hides it and shows it again.
  hidden?: boolean
  onHide?: () => void
  onShow?: () => void
  // What Drive did to the settings and the person has not seen.
  news?: DriveNews | null
  onSeen?: () => void
  onNewsShown?: (rev: number) => void
}

// How often it asks, for what changes on its own, as the connection or a transfer. doji tells of a transfer only once it
// has lasted a second, so one that goes on for another is seen. The request goes no further than doji.
const LOOK_MS = 1000

// How long a page on its way to Google waits before taking it that it is not going after all.
const LEAVE_WAIT_MS = 10_000

const UNREACHED = 'Could not reach Google Drive. Try again.'

// `action` is one asked of doji; `address` and `unsaved` keep doji from going to Google.
const PROBLEMS = {
  action: UNREACHED,
  address: UNREACHED,
  unsaved: 'Could not save your last changes, so doji did not go to Google. Try again.',
  // Revoking failed for a reason that may come after Google took the access away, so it does not say that it is still there.
  revokeFailed: UNREACHED,
  revoke: 'Could not reach Google, so doji still has access to your Google Drive. Try again.',
}

const OTHER_DOJI = {
  newer: 'Another of your computers has a newer doji. Update this one so it shows everything.',
  older: 'Another of your computers has an older doji. Update it: until then it can drop what it does not know.',
}

const SIGNED_IN: GoogleStatus['sync'][] = ['choose', 'idle', 'syncing', 'offline', 'failed', 'held']
// The views that offer to revoke access.
const REVOKABLE: GoogleStatus['sync'][] = ['idle', 'syncing', 'offline', 'failed', 'held']

// Whether Google was not told, so that the access is still there. Any other failure may come after it was taken away.
const GOOGLE_NOT_TOLD = ['offline', 'unavailable', 'network']

const revokeProblem = (error: unknown): keyof typeof PROBLEMS =>
  isApiError(error) && !GOOGLE_NOT_TOLD.includes(error.code) ? 'revokeFailed' : 'revoke'

// Where the account heads what is shown.
const HEADED: GoogleStatus['sync'][] = ['idle', 'syncing', 'offline', 'failed', 'held', 'expired']

const SENTENCES: Partial<Record<GoogleStatus['sync'], string>> = {
  offline: 'Offline. Your changes stay on this computer and doji will try again.',
  failed: 'Google Drive is not answering. doji will try again.',
  held: 'Not syncing: doji cannot read state.json.',
  expired: 'Your Google sign-in expired. Sign in again to keep syncing.',
}

// What a person does to a menu on moving or using it.
const HANDS = ['wheel', 'touchstart', 'pointerdown', 'mousedown', 'keydown']

const nothingPending = async (): Promise<boolean> => true

// Whether all of an element shows in the box that scrolls it.
const showsWhole = (element: Element, box: Element): boolean => {
  const { top, bottom } = element.getBoundingClientRect()
  const around = box.getBoundingClientRect()
  return top >= around.top && bottom <= around.bottom
}

// How far down an element is in all that a box scrolls, wherever the box is scrolled to.
const placeIn = (element: Element, box: Element): number =>
  element.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop

// Whether an element that showed whole at a place in a box has since been moved out of sight. A scroll of the box does
// not move it there, and positions a screen rounds can differ by less than a pixel.
const pushedOut = (element: Element, box: Element, from: number): boolean =>
  Math.abs(placeIn(element, box) - from) >= 1 && !showsWhole(element, box)

const summaryLine = (name: string, summary: GoogleSummary): string => `${name}: ${summaryText(summary)}`

export const GooglePanel = ({
  api: given,
  leave = leaveFor,
  saveFirst = nothingPending,
  asking,
  told,
  place = 'settings',
  hidden = false,
  onHide,
  onShow,
  news = null,
  onSeen,
  onNewsShown,
}: GooglePanelProps) => {
  const doji = useDoji()
  const onGoogleReturn = doji.desktop?.onGoogleReturn
  const api = given ?? doji.google
  const [status, setStatus] = useState<GoogleStatus | null>(null)
  const [problem, setProblem] = useState<keyof typeof PROBLEMS | null>(null)
  // On its way to Google: `readying` while it saves what is pending and asks for the address, `gone` once told to go.
  const [leaving, setLeaving] = useState<'readying' | 'gone' | null>(null)
  const [busy, setBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [revoking, setRevoking] = useState(false)
  const configured = status?.configured === true
  const choosing = status?.sync === 'choose'
  const moving = status?.sync === 'waiting' || status?.sync === 'syncing'
  const panel = useRef<HTMLDivElement>(null)
  // Where the keyboard goes when what it was on leaves the panel.
  const home = useRef<HTMLElement | null>(null)
  const hadKeyboard = useRef(false)
  // The place in the menu of what the keyboard was on, if all of it showed, and null if not.
  const wholeAt = useRef<number | null>(null)
  const questionShown = useRef<string | null>(null)
  // Moves on as an action starts and ends: an answer asked for before then may tell of how things stood before it.
  const turn = useRef(0)
  // The turn of the look still unanswered.
  const unanswered = useRef<number | null>(null)
  // As `leaving`, for the looks, which must know of it at once. Such a page asks nothing: the sign-in it began would
  // show as one nobody finished, and the request would be cut off as it goes.
  const away = useRef(false)
  const questionId = useId()
  const localId = useId()
  const driveId = useId()

  // How the keyboard stands just before what is shown changes.
  const note = useCallback(() => {
    const focused = document.activeElement
    const menu = panel.current?.parentElement
    hadKeyboard.current = panel.current?.contains(focused) ?? false
    wholeAt.current = hadKeyboard.current && menu && focused && showsWhole(focused, menu) ? placeIn(focused, menu) : null
  }, [])

  const show = useCallback(
    (next: GoogleStatus) => {
      note()
      setStatus(next)
    },
    [note],
  )

  const look = useCallback(() => {
    const asked = turn.current
    // Looks must not pile up on a doji slow to answer. One from an earlier turn no longer counts, and is not waited for.
    if (away.current || unanswered.current === asked) return
    unanswered.current = asked
    api
      .status()
      .then((loaded) => {
        if (asked === turn.current) show(loaded)
      })
      .catch(() => undefined)
      .finally(() => {
        if (unanswered.current === asked) unanswered.current = null
      })
  }, [api, show])

  useEffect(() => {
    look()
    return () => {
      turn.current += 1
    }
  }, [look, asking])

  useEffect(() => {
    // A question stays as the person reads it: doji drops the answer to one it no longer asks, and shows the new one.
    // While an action is under way nothing can be answered, and what doji is doing about an answer is worth showing.
    if (!configured || (choosing && !busy)) return undefined
    const check = setInterval(() => {
      // A sign-in or a transfer under way is followed from a hidden page too, as when it goes on in another tab.
      if (moving || document.visibilityState === 'visible') look()
    }, LOOK_MS)
    return () => clearInterval(check)
  }, [configured, choosing, busy, moving, look])

  // Each view has its own buttons, so a change of view can take away the one the keyboard was on. Another question
  // keeps the buttons of the one before, and the one under the keyboard would answer it unread. The keyboard of someone
  // who was elsewhere is left alone.
  useLayoutEffect(() => {
    const question = status?.choice?.id ?? null
    const another = question !== null && question !== questionShown.current
    questionShown.current = question
    const focused = document.activeElement
    const menu = panel.current?.parentElement
    if (hadKeyboard.current && (another || !panel.current?.contains(focused))) home.current?.focus()
    // A longer line above a button can push it out of the menu, which does not scroll after it by itself. It is brought
    // back only if all of it showed just before and the change is what moved it: the person's own scroll is not undone.
    else if (menu && focused && wholeAt.current !== null && pushedOut(focused, menu, wholeAt.current)) {
      focused.scrollIntoView?.({ block: 'nearest' })
    }
  }, [status, syncing])

  const asHome = (element: HTMLElement | null) => {
    home.current = element
  }

  // Settings ends with this message, which would come up below what the menu shows. Brought into view as it appears.
  const intoView = useCallback((message: HTMLDivElement | null) => message?.scrollIntoView?.({ block: 'nearest' }), [])

  useEffect(() => {
    if (status) told?.(status)
  }, [status, told])

  // Settings scrolls and ends with this panel, so a question can show up out of sight. The sections above fill in on
  // their own and can push it out again: it is brought back until the person does something in the menu.
  const reveal = useCallback((question: HTMLDivElement | null) => {
    // The panel stands between the question and the menu.
    const menu = question?.parentElement?.parentElement
    if (!question || !menu) return undefined
    // The question and not an answer to it: a key pressed twice must not answer.
    home.current = question
    const show = () => question.scrollIntoView?.({ block: 'nearest' })
    const filling = new MutationObserver(show)
    const leave = () => {
      filling.disconnect()
      for (const hand of HANDS) menu.removeEventListener(hand, leave)
    }
    show()
    filling.observe(menu, { childList: true, subtree: true })
    for (const hand of HANDS) menu.addEventListener(hand, leave)
    return leave
  }, [])

  const run = async (work: () => Promise<GoogleStatus>, failure: (error: unknown) => keyof typeof PROBLEMS = () => 'action') => {
    turn.current += 1
    setBusy(true)
    setProblem(null)
    try {
      show(await work())
    } catch (error) {
      setProblem(failure(error))
    } finally {
      turn.current += 1
      setBusy(false)
    }
  }

  const stay = useCallback(() => {
    away.current = false
    setLeaving(null)
  }, [])

  // Goes to Google in this tab. What is pending is saved first, with a save that is waited for: the one made as a page
  // is left may not get through, and the sign-in compares these settings with Drive's.
  const goToGoogle = async (address: () => Promise<string>) => {
    turn.current += 1
    away.current = true
    setLeaving('readying')
    setProblem(null)
    try {
      // Before asking for the address, so that a save that fails leaves no sign-in behind.
      if (!(await saveFirst())) {
        setProblem('unsaved')
        stay()
        return
      }
      leave(await address())
      setLeaving('gone')
    } catch {
      setProblem('address')
      stay()
    }
  }

  // A page shown again, as after "Back", has come back from Google's. One still here after a while never left.
  useEffect(() => {
    if (leaving !== 'gone') return undefined
    const back = () => {
      stay()
      look()
    }
    window.addEventListener('pageshow', back)
    const unlisten = onGoogleReturn?.(back)
    const gaveUp = setTimeout(back, LEAVE_WAIT_MS)
    return () => {
      window.removeEventListener('pageshow', back)
      unlisten?.()
      clearTimeout(gaveUp)
    }
  }, [leaving, stay, look, onGoogleReturn])

  const signIn = () => goToGoogle(async () => (await api.signIn()).url)

  // "Syncing…" takes the place of what the status says, and moves what is under it as a new status does.
  const showSyncing = (on: boolean) => {
    note()
    setSyncing(on)
  }

  const syncNow = async () => {
    showSyncing(true)
    // The account in the bar too: a look of the app's own could be ten seconds or a minute away.
    if (status) told?.({ ...status, sync: 'syncing' })
    await run(() => api.syncNow())
    showSyncing(false)
  }

  const newsShown = news && status && (HEADED.includes(status.sync) || status.sync === 'choose') ? news : null
  const shownRev = newsShown?.rev

  useEffect(() => {
    if (shownRev !== undefined) onNewsShown?.(shownRev)
  }, [shownRev, onNewsShown])

  // The window asks about something the view no longer offers once it changes, as when another computer takes the access away.
  const offersRevoke = status !== null && REVOKABLE.includes(status.sync)
  useEffect(() => {
    if (!offersRevoke) setRevoking(false)
  }, [offersRevoke])

  if (!status?.configured) return null

  const held = busy || leaving !== null
  // As the status will be while the sync asked for here is under way.
  const shown: GoogleStatus = syncing ? { ...status, sync: 'syncing' } : status
  const cannotSync = held || shown.sync === 'syncing'
  const headed = HEADED.includes(shown.sync)
  const signedOut = status.sync === 'signedOut' || status.sync === 'waiting'
  const account = driveLook(shown, newsShown)
  // No button here is ever `disabled`, which would take the keyboard away from the one just pressed.
  const primary = (label: string, go: () => void) => (
    <Styles.NoteActions>
      <Styles.PrimaryWide ref={asHome} type="button" aria-disabled={held} onClick={() => !held && go()}>
        {label}
      </Styles.PrimaryWide>
    </Styles.NoteActions>
  )
  const textButton = (label: string, go: () => void, ref?: Ref<HTMLButtonElement>) => (
    <Styles.TextButton ref={ref} type="button" aria-disabled={held} onClick={() => !held && go()}>
      {label}
    </Styles.TextButton>
  )
  const action = (label: string, go: () => void, kind: { $muted?: boolean; $danger?: boolean } = {}) => (
    <Styles.AccountAction type="button" {...kind} aria-disabled={held} onClick={() => !held && go()}>
      {label}
    </Styles.AccountAction>
  )
  const keepButton = (keep: 'local' | 'drive', copy: string, label: string) => textButton(label, () => run(() => api.choose(keep, copy)))
  const signOut = () => run(() => api.signOut())
  // Taking the access away needs Google, so it waits for a connection.
  const cannotRevoke = held || status.sync === 'offline'
  const revokeButton = (
    <Styles.AccountAction type="button" $danger $small aria-disabled={cannotRevoke} onClick={() => !cannotRevoke && setRevoking(true)}>
      Revoke access…
    </Styles.AccountAction>
  )
  // Settings offers to show a hidden account whatever the state, and to hide one that is signed in.
  const toggle = hidden
    ? place === 'settings' && onShow
    : onHide && (place === 'account' ? status.sync === 'signedOut' : !signedOut)
  const toggleHidden = () => {
    if (!hidden) {
      onHide?.()
      return
    }
    onShow?.()
    // With nobody signed in there is nothing to offer in its place.
    if (signedOut) home.current?.focus()
  }
  const { signInUrl } = status

  return (
    <Styles.PanelPart ref={panel}>
      <Styles.MenuSection $first={place === 'account'}>Google Drive</Styles.MenuSection>
      {status.sync === 'signedOut' && (
        <>
          <Styles.MenuNote>Keep your settings in your own Google Drive and use them on any computer. doji only sees the files it creates.</Styles.MenuNote>
          {primary('Sign in with Google', signIn)}
        </>
      )}
      {status.sync === 'waiting' &&
        (signInUrl ? (
          <>
            <Styles.MenuNote role="status">You didn't finish signing in.</Styles.MenuNote>
            {primary('Continue on Google', () => goToGoogle(async () => signInUrl))}
            {action('Cancel', () => run(() => api.cancelSignIn()), { $muted: true })}
          </>
        ) : (
          // The return from Google is being dealt with: there is nothing to press.
          <Styles.MenuNote ref={asHome} tabIndex={-1} role="status">
            Signing in…
          </Styles.MenuNote>
        ))}
      {headed && status.email && (
        <>
          <Styles.WhoRow>
            <Styles.Avatar $big aria-hidden="true">
              {initialOf(status.email)}
            </Styles.Avatar>
            <Styles.Who>
              <div>{status.email}</div>
              <Styles.StateLine role="status">
                {account.mark && <Styles.Mark $kind={account.mark} $inline aria-hidden="true" data-mark={account.mark} />}
                {account.line}
                {/* The time moves on with the looks doji takes on its own, which are not to be read out. */}
                {account.since && (
                  <>
                    {' · '}
                    <span aria-live="off">{account.since}</span>
                  </>
                )}
              </Styles.StateLine>
            </Styles.Who>
          </Styles.WhoRow>
          {SENTENCES[shown.sync] && <Styles.MenuNote>{SENTENCES[shown.sync]}</Styles.MenuNote>}
        </>
      )}
      {newsShown && (
        <>
          <Styles.MenuNote role="status">{newsText(newsShown)}</Styles.MenuNote>
          <Styles.NoteActions>
            <Styles.Ok
              type="button"
              onClick={() => {
                onSeen?.()
                // This button goes with the news.
                home.current?.focus()
              }}
            >
              OK
            </Styles.Ok>
          </Styles.NoteActions>
        </>
      )}
      {status.sync === 'choose' && status.choice && (
        <Styles.Question ref={reveal} tabIndex={-1} role="group" aria-labelledby={questionId} aria-describedby={`${localId} ${driveId}`}>
          <Styles.MenuNote>{`Signed in as ${status.email}.`}</Styles.MenuNote>
          <Styles.MenuNote id={questionId}>
            Google Drive already has doji settings that are different from this computer's. Which do you want to keep?
          </Styles.MenuNote>
          {/* These two describe the box, so a screen reader that lands on it reads what is compared: Tab goes past them. */}
          <Styles.MenuNote id={localId}>{summaryLine('This computer', status.choice.local)}</Styles.MenuNote>
          <Styles.MenuNote id={driveId}>{summaryLine('Google Drive', status.choice.drive)}</Styles.MenuNote>
          <Styles.WrappingActions>
            {keepButton('local', status.choice.id, "Keep this computer's")}
            {keepButton('drive', status.choice.id, "Use Google Drive's")}
            <Styles.TextButton type="button" aria-disabled={held} onClick={() => !held && signOut()}>
              Sign out of this computer
            </Styles.TextButton>
          </Styles.WrappingActions>
          <Styles.MenuNote>The other copy is kept as a backup.</Styles.MenuNote>
        </Styles.Question>
      )}
      {headed && shown.sync !== 'expired' && (
        <>
          <Styles.AccountAction ref={asHome} type="button" aria-disabled={cannotSync} onClick={() => !cannotSync && syncNow()}>
            {shown.sync === 'offline' || shown.sync === 'failed' ? 'Try now' : 'Sync now'}
          </Styles.AccountAction>
          {place === 'account' && <Styles.MenuSeparator role="separator" />}
          {action('Sign out of this computer', signOut)}
          {revokeButton}
        </>
      )}
      {status.sync === 'expired' && (
        <>
          {primary('Sign in with Google', signIn)}
          {action('Sign out of this computer', signOut)}
        </>
      )}
      {toggle && (
        // One button for both, so that the keyboard stays on it as it changes.
        <Styles.AccountAction type="button" $muted $wideOnly={!hidden} onClick={toggleHidden}>
          {hidden ? 'Show in the bar' : 'Hide from the bar'}
        </Styles.AccountAction>
      )}
      {status.otherDoji && SIGNED_IN.includes(status.sync) && <Styles.MenuNote>{OTHER_DOJI[status.otherDoji]}</Styles.MenuNote>}
      {revoking && offersRevoke && (
        <RevokeAccessDialog
          onCancel={() => setRevoking(false)}
          onConfirm={() => {
            setRevoking(false)
            run(() => api.revokeAccess(), revokeProblem)
          }}
        />
      )}
      {problem && (
        <Styles.MenuNote ref={problem === 'action' ? undefined : intoView} role="alert" $danger>
          {PROBLEMS[problem]}
        </Styles.MenuNote>
      )}
    </Styles.PanelPart>
  )
}
