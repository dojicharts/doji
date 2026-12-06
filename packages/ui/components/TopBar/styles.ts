import styled, { type DefaultTheme, css } from 'styled-components'
import type { DriveMark } from '../../domain/driveLook'
import { ActionButton } from '../../styles'
import { RADIUS, SPACE, STRONG, font } from '../../theme/tokens'

// A screen too narrow for the whole bar and its menus.
const NARROW = '@media (max-width: 600px)'
// A screen where the account, if shown, would take room the rest of the bar needs: all of it is drawn closer, which
// frees more than the account takes. Wider than this the normal spacing would leave the red notice under about 96 px
// beside the words about Google Drive, and Sign in would squeeze the icons; measured at about 985 px.
const COMPACT = '@media (max-width: 990px)'
// Where there are words about Google Drive, from the width the narrow screen ends at.
const WIDE = '@media (min-width: 601px)'
// Up to here «Sign in» would take room that icons of the bar need: the cloud says it alone.
const UNLABELLED = '@media (max-width: 840px)'
const TIGHT = '@media (max-width: 740px)'

export const Bar = styled.header<{ $account?: boolean }>`
  display: flex;
  align-items: center;
  gap: ${SPACE.xs}px;
  height: 100%;
  padding: 0 ${SPACE.sm}px;
  background: ${(props) => props.theme.ui.panel};

  ${(props) =>
    props.$account &&
    css`
      ${COMPACT} {
        padding: 0 ${SPACE.xs}px;
      }
    `}
`

export const Button = styled.button<{ $active?: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: ${SPACE.xs}px;
  height: 30px;
  min-width: 30px;
  padding: 0 ${SPACE.sm}px;
  justify-content: center;
  border-radius: ${RADIUS.sm}px;
  ${font('label')}
  color: ${(props) => (props.$active ? props.theme.ui.accent : props.theme.ui.text)};

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }
`

export const SymbolButton = styled(Button)`
  font-weight: ${STRONG};
`

export const Divider = styled.div`
  width: 1px;
  height: 20px;
  margin: 0 ${SPACE.xs}px;
  background: ${(props) => props.theme.ui.border};
`

export const Menus = styled.div`
  display: flex;
  align-items: center;
  gap: ${SPACE.xs}px;
`

export const Caret = styled.span`
  display: inline-flex;
  flex: none;
`

// All of the bar but the account. It is never clipped, which would cut its menus too: what does not fit runs under
// the account, which lies over it.
export const Main = styled.div<{ $account?: boolean }>`
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: ${SPACE.xs}px;
  min-width: 0;
  height: 100%;

  ${(props) =>
    props.$account &&
    css`
      ${COMPACT} {
        gap: ${SPACE.half}px;

        & > button,
        & > div > button,
        & > ${Menus} > div > button {
          padding-left: ${SPACE.xs}px;
          padding-right: ${SPACE.xs}px;
        }

        & > ${Menus} {
          gap: ${SPACE.half}px;
        }

        & > ${Divider} {
          margin: 0 1px;
        }
      }

      ${TIGHT} {
        gap: 0;

        ${Caret} {
          display: none;
        }

        & > ${Menus} {
          gap: 0;
        }

        & > ${Divider} {
          margin: 0;
        }
      }
    `}
`

// The account stays at the end of the bar at any width, over whatever does not fit, up to the edge of the screen.
export const Pin = styled.div`
  position: relative;
  display: flex;
  flex: none;
  align-self: stretch;
  align-items: center;
  gap: ${SPACE.xs}px;
  margin: 0 -${SPACE.sm}px 0 -${SPACE.xs}px;
  padding: 0 ${SPACE.sm}px 0 ${SPACE.xs}px;
  background: ${(props) => props.theme.ui.panel};

  ${COMPACT} {
    margin-right: -${SPACE.xs}px;
    padding-right: ${SPACE.xs}px;

    & > ${Divider} {
      margin: 0 1px;
    }
  }
`

export const Spacer = styled.div`
  flex: 1;
`

// The notice and, to its right, how Google Drive stands in words. With words, it takes the room that is left and no
// more, so that no icon moves with the state: the notice gives way down to an ellipsis, and then the words go to a
// second line, out of sight, as the mark of the account still says it. Without them, the notice is a part of the bar
// like any other.
export const Notices = styled.div<{ $words: boolean; $notice: boolean }>`
  display: contents;

  ${(props) =>
    props.$words &&
    css`
      /* Empty, it takes back the gap before it: with the bar full, that alone would move the icons. */
      ${!props.$notice &&
      css`
        margin-left: -${SPACE.xs}px;

        ${COMPACT} {
          margin-left: -${SPACE.half}px;
        }
      `}

      ${WIDE} {
        display: flex;
        flex: 1000 1000 ${props.$notice ? 'auto' : '0px'};
        flex-wrap: wrap;
        align-content: flex-start;
        align-items: center;
        justify-content: flex-end;
        min-width: ${props.$notice ? '16px' : '0'};
        height: 38px;
        overflow: hidden;

        /* Holds the first line, so that words too wide for it leave it even with no notice. */
        &::before {
          content: '';
          height: 38px;
        }

        ${Warning} {
          flex: 1 1 0;
          min-width: min(96px, 100%);
          text-align: right;
        }
      }
    `}
`

// Two lines at most, which is what the bar has room for.
export const Warning = styled.div`
  display: -webkit-box;
  min-width: 0;
  padding: 0 ${SPACE.sm}px;
  overflow: hidden;
  color: ${(props) => props.theme.ui.down};
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
`

export const MenuAnchor = styled.div`
  position: relative;
`

export const Menu = styled.div<{ $right?: boolean; $width?: number }>`
  position: absolute;
  top: 34px;
  ${(props) => (props.$right ? 'right: 0;' : 'left: 0;')}
  z-index: 30;
  display: flex;
  flex-direction: column;
  gap: ${SPACE.half}px;
  ${(props) => (props.$width ? `width: ${props.$width}px; max-width: calc(100vw - ${SPACE.lg}px);` : 'min-width: 210px;')}
  max-height: calc(100vh - 56px);
  overflow-y: auto;
  padding: ${SPACE.sm}px;
  background: ${(props) => props.theme.ui.popup};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.md}px;
  box-shadow: 0 2px 8px ${(props) => props.theme.ui.shadow};
`

export const MenuRow = styled.label<{ $indented?: boolean }>`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: ${SPACE.sm}px;
  height: 30px;
  padding: 0 ${SPACE.sm}px 0 ${(props) => (props.$indented ? SPACE.xl + SPACE.xs : SPACE.sm)}px;
  border-radius: ${RADIUS.sm}px;
  cursor: pointer;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }
`

export const ControlRow = styled.div`
  flex-shrink: 0;
  padding: ${SPACE.xs}px ${SPACE.sm}px;
`

export const RowLabel = styled.div`
  flex: 1;
`

export const NumberInput = styled.input`
  width: 56px;
  height: 24px;
  padding: 0 ${SPACE.xs}px;
  background: ${(props) => props.theme.ui.bg};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.sm}px;
`

export const MenuItem = styled.div<{ $indented?: boolean }>`
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: ${SPACE.sm}px;
  height: 30px;
  padding: 0 ${SPACE.sm}px 0 ${(props) => (props.$indented ? SPACE.xl + SPACE.xs : SPACE.sm)}px;
`

export const ChoiceOption = styled.button`
  display: flex;
  align-items: center;
  gap: ${SPACE.sm}px;
  height: 32px;
  padding: 0 ${SPACE.sm}px;
  border-radius: ${RADIUS.sm}px;
  color: ${(props) => props.theme.ui.text};
  text-align: left;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }

  &[aria-checked='true'] {
    color: ${(props) => props.theme.ui.accent};
  }
`

export const ThemeSwatch = styled.span<{ $chart: string; $up: string; $down: string; $accent: string }>`
  display: flex;
  flex-shrink: 0;
  overflow: hidden;
  width: 30px;
  height: 18px;
  border-radius: ${RADIUS.sm}px;
  box-shadow: inset 0 0 0 1px ${(props) => props.theme.ui.border};
  background: linear-gradient(
    90deg,
    ${(props) => props.$chart} 0 40%,
    ${(props) => props.$up} 40% 60%,
    ${(props) => props.$down} 60% 80%,
    ${(props) => props.$accent} 80% 100%
  );
`

export const Brand = styled.span`
  display: inline-flex;
  flex-shrink: 0;
  margin: 0 ${SPACE.xs}px 0 ${SPACE.half}px;
`

export const MenuSection = styled.div<{ $first?: boolean }>`
  margin-top: ${(props) => (props.$first ? 0 : SPACE.xs)}px;
  padding: ${(props) => (props.$first ? SPACE.xs : SPACE.sm)}px ${SPACE.sm}px ${SPACE.xs}px;
  border-top: ${(props) => (props.$first ? 'none' : `1px solid ${props.theme.ui.border}`)};
  color: ${(props) => props.theme.ui.textMuted};
  ${font('caption')}
`

export const ColorDot = styled.button<{ $color: string }>`
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: ${(props) => props.$color};
`

export const SmallButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: ${RADIUS.sm}px;
  color: ${(props) => props.theme.ui.textMuted};
  ${font('label')}
  line-height: 1;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.text};
  }
`

export const AddButton = styled.button`
  height: 30px;
  margin-top: ${SPACE.half}px;
  padding: 0 ${SPACE.sm}px;
  border-radius: ${RADIUS.sm}px;
  color: ${(props) => props.theme.ui.accent};
  text-align: left;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }

  &:disabled {
    color: ${(props) => props.theme.ui.textMuted};
    cursor: default;
  }
`

export const SmaBlock = styled.div`
  display: flex;
  flex-direction: column;
`

export const StylePanel = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${SPACE.sm}px;
  margin: ${SPACE.half}px ${SPACE.sm}px ${SPACE.xs}px;
  padding: ${SPACE.sm}px;
  background: ${(props) => props.theme.ui.bg};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.md}px;
`

export const Widths = styled.div`
  display: flex;
  gap: ${SPACE.xs}px;
`

export const WidthButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 24px;
  border-radius: ${RADIUS.sm}px;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }

  &[aria-pressed='true'] {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.accent};
  }
`

export const WidthSample = styled.div<{ $width: number }>`
  width: 20px;
  height: ${(props) => props.$width}px;
  border-radius: 2px;
  background: currentColor;
`

export const MenuAction = styled.button`
  flex-shrink: 0;
  height: 30px;
  padding: 0 ${SPACE.sm}px;
  border-radius: ${RADIUS.sm}px;
  text-align: left;
  white-space: nowrap;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }
`

export const HiddenInput = styled.input`
  display: none;
`

export const MenuNote = styled.div<{ $danger?: boolean }>`
  max-width: 250px;
  padding: ${SPACE.xs}px ${SPACE.sm}px;
  color: ${(props) => (props.$danger ? props.theme.ui.down : props.theme.ui.text)};
  line-height: 1.4;
  overflow-wrap: anywhere;
`

export const ConfirmBox = styled.div`
  margin-top: ${SPACE.xs}px;
  border-top: 1px solid ${(props) => props.theme.ui.border};
`

// A section of Settings as one element that is no box of its own: the menu still lays out what is in it.
export const PanelPart = styled.div`
  display: contents;
`

// Settings kept together, to be brought into view as one.
export const Question = styled.div`
  display: flex;
  flex-shrink: 0;
  flex-direction: column;
  gap: ${SPACE.half}px;
`

export const ConfirmActions = styled.div`
  display: flex;
  gap: ${SPACE.xs}px;
  padding: 0 0 ${SPACE.half}px;
`

export const WrappingActions = styled(ConfirmActions)`
  flex-wrap: wrap;
`

export const TextButton = styled.button<{ $danger?: boolean }>`
  min-height: 26px;
  padding: ${SPACE.xs}px ${SPACE.sm}px;
  border-radius: ${RADIUS.sm}px;
  color: ${(props) => (props.$danger ? props.theme.ui.down : props.theme.ui.textMuted)};

  &:hover {
    background: ${(props) => props.theme.ui.hover};
  }

  &[aria-disabled='true'] {
    opacity: 0.5;
    cursor: default;
  }
`

// A button on a line of its own under a note: it lines up with its text and keeps its name on one line.
export const LineButton = styled(TextButton)`
  align-self: flex-start;
  white-space: nowrap;
`

export const TypeButton = styled.button`
  flex: 1;
  height: 24px;
  padding: 0 ${SPACE.xs}px;
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.sm}px;
  color: ${(props) => props.theme.ui.textMuted};
  ${font('caption')}
  text-align: center;

  &:hover {
    background: ${(props) => props.theme.ui.hover};
    color: ${(props) => props.theme.ui.text};
  }
`

export const TelegramForm = styled.form`
  display: flex;
  flex-direction: column;
  gap: ${SPACE.xs}px;
  padding: 0 ${SPACE.md}px ${SPACE.sm}px;

  & > button {
    align-self: flex-start;
  }
`

export const TokenInput = styled.input`
  height: 28px;
  padding: 0 ${SPACE.sm}px;
  ${font('small')}
  color: ${(props) => props.theme.ui.text};
  background: ${(props) => props.theme.ui.panel};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.sm}px;

  &:focus {
    outline: none;
    border-color: ${(props) => props.theme.ui.accent};
  }
`

// The text to paste in an AI app: as it is written, in the width of the menu, and meant to be selected.
export const CodeBox = styled.pre`
  max-width: 250px;
  margin: 0 ${SPACE.sm}px ${SPACE.xs}px;
  padding: ${SPACE.xs}px ${SPACE.sm}px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  ${font('small')}
  line-height: 1.4;
  color: ${(props) => props.theme.ui.text};
  background: ${(props) => props.theme.ui.panel};
  border: 1px solid ${(props) => props.theme.ui.border};
  border-radius: ${RADIUS.sm}px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
`

export const Count = styled.span`
  min-width: 16px;
  height: 16px;
  margin-left: -${SPACE.xs}px;
  margin-top: -${SPACE.sm}px;
  padding: 0 ${SPACE.xs}px;
  border-radius: ${RADIUS.pill}px;
  background: ${(props) => props.theme.ui.accent};
  color: ${(props) => props.theme.ui.onAccent};
  ${font('caption')}
  line-height: 16px;
  text-align: center;
`

// What Google Drive is doing, in words, where it needs saying. In the colour of text: the mark has the colour.
export const StatusWord = styled(Button)`
  flex: none;
  ${font('body')}
  white-space: nowrap;

  ${NARROW} {
    display: none;
  }
`

export const AccountButton = styled(Button)<{ $signIn: boolean }>`
  white-space: nowrap;

  ${(props) =>
    props.$signIn &&
    css`
      color: ${props.theme.ui.textMuted};

      &:hover {
        color: ${props.theme.ui.text};
      }

      ${UNLABELLED} {
        padding: 0 ${SPACE.xs}px;
      }
    `}
`

export const SignInLabel = styled.span`
  ${font('body')}

  ${UNLABELLED} {
    display: none;
  }
`

export const Avatar = styled.span<{ $big?: boolean }>`
  position: relative;
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: ${(props) => (props.$big ? 28 : 22)}px;
  height: ${(props) => (props.$big ? 28 : 22)}px;
  border-radius: 50%;
  background: ${(props) => props.theme.ui.active};
  color: ${(props) => props.theme.ui.accent};
  ${(props) => font(props.$big ? 'body' : 'small')}
  font-weight: ${STRONG};
  line-height: 1;
`

type MarkProps = { $kind: DriveMark; $inline?: boolean }

// Each state has a shape of its own besides a colour, for who cannot tell the colours apart. What a hollow one shows
// inside is what it lies on: the bar, or the menu.
const markShape = ({ $kind, $inline, theme }: MarkProps & { theme: DefaultTheme }) => {
  const { up, down, accent, textMuted, preMarket, panel, popup } = theme.ui
  const inside = $inline ? popup : panel
  if ($kind === 'synced') return css`background: ${up};`
  if ($kind === 'syncing') return css`background: ${inside}; border: 2px solid ${accent}; border-top-color: transparent;`
  if ($kind === 'offline') return css`background: ${inside}; border: 1.5px solid ${textMuted};`
  if ($kind === 'replaced') return css`border-radius: 2px; background: ${preMarket};`
  return css`width: 7px; height: 7px; margin: 0.5px; border-radius: 1px; background: ${down}; transform: rotate(45deg);`
}

export const Mark = styled.span<MarkProps>`
  box-sizing: border-box;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  ${(props) =>
    props.$inline
      ? css`display: inline-block; flex: none;`
      : css`position: absolute; right: -3px; bottom: -3px; box-shadow: 0 0 0 2px ${props.theme.ui.panel};`}
  ${markShape}
  /* After the shape, which sets margins of its own. The diamond, turned, reaches past its box. */
  ${(props) => props.$inline && css`margin-right: ${props.$kind === 'error' ? 5.5 : 4}px;`}
`

// Drawn still: nothing to stop for who asks for less motion.
export const Ring = styled.span`
  box-sizing: border-box;
  width: 12px;
  height: 12px;
  border: 2px solid ${(props) => props.theme.ui.textMuted};
  border-top-color: ${(props) => props.theme.ui.accent};
  border-radius: 50%;
`

export const AccountMenu = styled(Menu)`
  width: 300px;

  ${MenuNote} {
    max-width: none;
  }

  /* Placed against the screen, under the bar: what holds its button is not as wide as it. */
  ${NARROW} {
    position: fixed;
    top: 38px;
    right: 8px;
    left: 8px;
    width: auto;
    min-width: 0;
  }
`

export const WhoRow = styled.div`
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: ${SPACE.sm}px;
  padding: ${SPACE.xs}px ${SPACE.sm}px;
`

export const Who = styled.div`
  min-width: 0;
  max-width: 210px;
  overflow-wrap: anywhere;
`

export const StateLine = styled.div`
  color: ${(props) => props.theme.ui.textMuted};
  ${font('small')}
`

export const MenuSeparator = styled.div`
  flex-shrink: 0;
  height: 1px;
  margin: ${SPACE.xs}px 0;
  background: ${(props) => props.theme.ui.border};
`

export const NoteActions = styled.div`
  display: flex;
  flex-shrink: 0;
  padding: ${SPACE.xs}px ${SPACE.sm}px;
`

export const PrimaryWide = styled(ActionButton)`
  width: 100%;
  height: 30px;
`

export const Ok = styled(ActionButton).attrs({ $compact: true })``

export const AccountAction = styled(MenuAction)<{ $muted?: boolean; $danger?: boolean; $wideOnly?: boolean; $small?: boolean }>`
  ${(props) => props.$small && font('small')}
  color: ${(props) => (props.$danger ? props.theme.ui.down : props.$muted ? props.theme.ui.textMuted : props.theme.ui.text)};

  &[aria-disabled='true'] {
    opacity: 0.5;
    cursor: default;
  }

  ${(props) =>
    props.$wideOnly &&
    css`
      ${NARROW} {
        display: none;
      }
    `}
`
