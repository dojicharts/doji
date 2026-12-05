import type { ReactNode } from 'react'

const Frame = ({ children }: { children: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    {children}
  </svg>
)

export const CandlesIcon = () => (
  <Frame>
    <path d="M5.5 2.5v13M12.5 2.5v13" strokeLinecap="round" />
    <path d="M3.5 5.5h4v6h-4zM10.5 4.5h4v7h-4z" fill="currentColor" strokeLinejoin="round" />
  </Frame>
)

export const BarsIcon = () => (
  <Frame>
    <path d="M5.5 2.5v13M3 6h2.5M12.5 2.5v13M12.5 11.5H15" strokeLinecap="round" strokeLinejoin="round" />
  </Frame>
)

export const LineIcon = () => (
  <Frame>
    <path d="M2.5 13l4-5 3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
  </Frame>
)

export const AreaIcon = () => (
  <Frame>
    <path d="M2.5 13l4-5 3 3 6-7v9.5h-13z" strokeLinecap="round" strokeLinejoin="round" fill="currentColor" fillOpacity="0.25" />
  </Frame>
)

export const BaselineIcon = () => (
  <Frame>
    <path d="M2.5 9h13" strokeOpacity="0.55" />
    <path d="M2.5 9v5l4-3.5 3 2.5 2-4z" fill="currentColor" fillOpacity="0.3" stroke="none" />
    <path d="M11.5 9l1-2 3 2z" fill="currentColor" fillOpacity="0.3" stroke="none" />
    <path d="M2.5 14l4-3.5 3 2.5 3-6 3 2" strokeLinecap="round" strokeLinejoin="round" />
  </Frame>
)

export const CrosshairIcon = () => (
  <Frame>
    <path d="M9 2.5v4.5M9 11v4.5M2.5 9H7M11 9h4.5" strokeLinecap="round" />
  </Frame>
)

export const MagnetIcon = () => (
  <Frame>
    <path d="M4 3v6.2a5 5 0 0 0 10 0V3h-3v6.2a2 2 0 0 1-4 0V3z" strokeLinejoin="round" />
    <path d="M4 5.5h3M11 5.5h3" />
  </Frame>
)

export const MagnetOhlcIcon = () => (
  <Frame>
    <path d="M2.5 2.5v5.7a3.8 3.8 0 0 0 7.6 0V2.5H7.9v5.7a1.6 1.6 0 0 1-3.2 0V2.5z" strokeLinejoin="round" />
    <path d="M14.5 6v10M12.5 8.5h2M14.5 13h2" strokeLinecap="round" />
  </Frame>
)

export const CaretIcon = () => (
  <svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <path d="M1.5 3l2.5 2.5L6.5 3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)
