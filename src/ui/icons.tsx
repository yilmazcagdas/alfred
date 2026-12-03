import { h, JSX } from 'preact'

// Geçici çizgi ikonlar. sistem ikonlarının SVG'leri dışa aktarılınca bunlarla değiştirilecek.
type IconName =
  | 'bag'
  | 'eye'
  | 'calendar'
  | 'tag'
  | 'pen'
  | 'sort'
  | 'ruler'
  | 'bell'
  | 'refresh'
  | 'chevron-right'
  | 'chevron-left'
  | 'info'
  | 'check'
  | 'arrow-right'
  | 'warning'
  | 'check-circle'
  | 'search'
  | 'image'
  | 'key'
  | 'folder'
  | 'clock'
  | 'stack'
  | 'download'
  | 'close'
  | 'hash'
  | 'scan'
  | 'broom'
  | 'scissors'
  | 'stretch'
  | 'comment'
  | 'link'
  | 'unlink'
  | 'user'
  | 'chart'
  | 'megaphone'
  | 'inbox'
  | 'bulb'
  | 'shield'

const PATHS: Record<IconName, JSX.Element> = {
  check: <path d="m5 12 5 5 9-10" />,
  user: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0M18 5h3m-1.5-1.5v3" />,
  'arrow-right': <path d="M5 12h14m-5-5 5 5-5 5" />,
  warning: <path d="M12 4 2.5 20h19L12 4Zm0 6v4m0 3h.01" />,
  'check-circle': <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-4-9 3 3 5-6" />,
  bag: <path d="M5 8h14l-1 12H6L5 8Zm4 0V6a3 3 0 0 1 6 0v2" />,
  calendar: <path d="M4 6h16v14H4V6Zm0 4h16M8 3v4m8-4v4" />,
  tag: <path d="M3 12V4h8l10 10-8 8L3 12Zm5-5h.01" />,
  pen: <path d="M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4" />,
  sort: <path d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3" />,
  ruler: <path d="M3 16 16 3l5 5L8 21l-5-5Zm4-1 2 2m1-5 2 2m1-5 2 2" />,
  scan: <path d="M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3m0 8v3a1 1 0 0 1-1 1h-3m-8 0H5a1 1 0 0 1-1-1v-3m4-6h8m-8 4h5" />,
  stretch: <path d="M5 5V4h10v1M10 4v10M3 19h18M3 19l3-3m-3 3 3 3m15-3-3-3m3 3-3 3" />,
  scissors: <path d="M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.12 8.12 12 12m8-8L8.12 15.88M14.8 14.8 20 20" />,
  broom: <path d="M13 2v8M9 10h8v3H9v-3Zm0 3-3.5 8h15L17 13m-5.5 3.5L11 21m4.5-4.5.5 4.5M5 3v3M3.5 4.5h3M19.5 5v2m-1-1h2" />,
  hash: <path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  bell: <path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4l2-2Zm4 4h4" />,
  refresh: <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" />,
  'chevron-right': <path d="m9 6 6 6-6 6" />,
  'chevron-left': <path d="m15 6-6 6 6 6" />,
  info: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v5m0-8h.01" />,
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />,
  clock: <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4l3 2" />,
  download: <path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" />,
  stack: <path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" />,
  key: <path d="M8 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm4-4h9m-3 0v3m-3-3v2" />,
  image: <path d="M4 5h16v14H4V5Zm0 11 4.5-4.5L13 16m-1-1 2.5-2.5L20 18M15.5 9h.01" />,
  search: <path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4 4" />,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  unlink: <path d="m18.8 12.3 1.7-1.7a5 5 0 0 0-7.1-7.1l-1.7 1.7M5.2 11.7l-1.7 1.7a5 5 0 0 0 7.1 7.1l1.7-1.7M8 2v3M2 8h3m11 11v3m3-6h3" />,
  comment: <path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H6a2 2 0 0 1-2-2V6Z" />,
  chart: <path d="M4 20h16M7 16v-5m5 5V6m5 10v-8" />,
  megaphone: <path d="M4 10v4a1 1 0 0 0 1 1h2l6 4V5L7 9H5a1 1 0 0 0-1 1Zm3 5 1 5m9-11a3.5 3.5 0 0 1 0 6m2.5-8.5a7 7 0 0 1 0 11" />,
  eye: <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Zm9.5 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />,
  bulb: <path d="M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.1v.1h5v-.1c0-.8.4-1.6 1.1-2.1A6 6 0 0 0 12 3Z" />,
  shield: <path d="M12 3 4.5 6v5.5c0 4.4 3.2 8.3 7.5 9.5 4.3-1.2 7.5-5.1 7.5-9.5V6L12 3Zm-2.5 6.5 5 5m0-5-5 5" />,
  inbox: <path d="M4 13h4l1.5 2.5h5L16 13h4M6.5 5h11L20 13v6H4v-6l2.5-8Z" />
}

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  )
}

export type { IconName }
