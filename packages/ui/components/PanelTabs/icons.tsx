import type { ReactNode } from 'react'
import type { PanelTab } from '../../domain/panelTabs'

const Icon = ({ children }: { children: ReactNode }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

const BriefcaseIcon = () => (
  <Icon>
    <rect x="2" y="5" width="12" height="8" rx="1.5" />
    <path d="M6 5V3.5A.5.5 0 0 1 6.5 3h3a.5.5 0 0 1 .5.5V5M2 9h12" />
  </Icon>
)

const BuildingIcon = () => (
  <Icon>
    <path d="M3.5 14V2.5h6V14M9.5 6.5h3V14M1.5 14h13M5.5 5h2M5.5 8h2M5.5 11h2" />
  </Icon>
)

const NewspaperIcon = () => (
  <Icon>
    <path d="M3 3h8v10H3.5A1.5 1.5 0 0 1 2 11.5V4a1 1 0 0 1 1-1ZM11 6h2v5.5a1.5 1.5 0 0 1-1.5 1.5M4.5 6h4M4.5 8.5h4M4.5 11h2" />
  </Icon>
)

const PencilIcon = () => (
  <Icon>
    <path d="M10.5 3.5l2 2L5.5 12.5 2.5 13.5l1-3 7-7ZM9 5l2 2" />
  </Icon>
)

export const TAB_ICONS: Record<PanelTab, () => ReactNode> = {
  position: BriefcaseIcon,
  company: BuildingIcon,
  news: NewspaperIcon,
  notes: PencilIcon,
}
