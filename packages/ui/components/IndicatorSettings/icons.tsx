import type { ReactNode } from 'react'

const Frame = ({ children }: { children: ReactNode }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true">
    {children}
  </svg>
)

export const GearIcon = () => (
  <Frame>
    <circle cx="7" cy="7" r="2" />
    <path
      d="M7 1.2v1.6M7 11.2v1.6M1.2 7h1.6M11.2 7h1.6M2.9 2.9l1.1 1.1M10 10l1.1 1.1M11.1 2.9L10 4M4 10l-1.1 1.1"
      strokeLinecap="round"
    />
    <circle cx="7" cy="7" r="4.2" />
  </Frame>
)

export const EyeIcon = () => (
  <Frame>
    <path d="M1 7s2.1-4 6-4 6 4 6 4-2.1 4-6 4-6-4-6-4z" strokeLinejoin="round" />
    <circle cx="7" cy="7" r="1.7" />
  </Frame>
)

export const EyeOffIcon = () => (
  <Frame>
    <path d="M1 7s2.1-4 6-4 6 4 6 4-2.1 4-6 4-6-4-6-4z" strokeLinejoin="round" />
    <circle cx="7" cy="7" r="1.7" />
    <path d="M2 12L12 2" strokeLinecap="round" />
  </Frame>
)

export const CloseIcon = () => (
  <Frame>
    <path d="M3 3l8 8M11 3l-8 8" strokeLinecap="round" />
  </Frame>
)

export const BackIcon = () => (
  <Frame>
    <path d="M8.5 2.5L4 7l4.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
  </Frame>
)
