import type React from 'react';
import type { IconName } from './ui-icon-name';
export type { IconName } from './ui-icon-name';
const playIcon = <path d="m7 4 13 8-13 8Z" />;
const folderIcon = <path d="M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v11H3Z" />;
const externalFolderIcon = (
  <>
    <path d="M13 7h-1l-2-3H4a1 1 0 0 0-1 1v14h18v-7" />
    <path d="M16 2h6v6m0-6-7 7" />
  </>
);
const folderPlusIcon = <path d="M12 10v6m-3-3h6" />;
const paths: Record<IconName, React.ReactNode> = {
  'book-user': (
    <>
      <path d="M5 4h14v16H6a2 2 0 0 1 0-4h13M5 4v14" />
      <circle cx="12" cy="8" r="2" />
      <path d="M8.5 14a3.5 3.5 0 0 1 7 0" />
    </>
  ),
  books: <path d="M3 4h4v16H3zM9 4h4v16H9zm6 1 3.7-1 3.8 15-3.7 1z" />,
  markdown: <path d="M2 18V6l5 6 5-6v12m6-12v12m-4-4 4 4 4-4" />,
  'wrap-text': <path d="M3 5h18M3 11h14a3.5 3.5 0 0 1 0 7h-5m3-3-3 3 3 3M3 18h4" />,
  // Nunito Black lettering, outlined so it renders independently of installed fonts.
  'ai-rounded': (
    <path
      fill="currentColor"
      stroke="none"
      d="M2.22 17.69 Q1.57 17.69 1.13 17.38 Q0.69 17.08 0.59 16.54 Q0.48 16.01 0.78 15.34
         L6 4.08 Q6.38 3.26 6.94 2.88 Q7.5 2.51 8.21 2.51 Q8.92 2.51 9.46 2.88 Q9.99 3.26 10.39 4.08
         L15.62 15.34 Q15.96 16.01 15.86 16.56 Q15.77 17.1 15.34 17.4 Q14.91 17.69 14.28 17.69
         Q13.44 17.69 12.99 17.31 Q12.54 16.93 12.18 16.09 L11.04 13.43 12.51 14.5 3.86 14.5 5.35 13.43 4.22 16.09
         Q3.84 16.93 3.44 17.31 Q3.04 17.69 2.22 17.69 Z
         M8.17 6.73 L5.73 12.54 5.14 11.54 11.25 11.54 10.67 12.54 8.21 6.73 Z
         M20.01 17.69 Q19.09 17.69 18.58 17.17 Q18.08 16.66 18.08 15.72 V4.48
         Q18.08 3.51 18.58 3.01 Q19.09 2.51 20.01 2.51 Q20.96 2.51 21.45 3.01 Q21.94 3.51 21.94 4.48
         V15.72 Q21.94 16.66 21.46 17.17 Q20.98 17.69 20.01 17.69 Z"
    />
  ),
  braces: (
    <path d="M9 3H8a2 2 0 0 0-2 2v4a3 3 0 0 1-3 3 3 3 0 0 1 3 3v4a2 2 0 0 0 2 2h1m6-18h1a2 2 0 0 1 2 2v4a3 3 0 0 0 3 3 3 3 0 0 0-3 3v4a2 2 0 0 1-2 2h-1" />
  ),
  cut: (
    <>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="m8 8 12 12M8 16 20 4" />
    </>
  ),
  undo: <path d="M4 4v6h6M4 10l4-4a7 7 0 1 1 0 12" />,
  save: <path d="M4 3h13l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 1-2Zm3 0v6h10V3M7 21v-8h10v8" />,
  shield: <path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6Z" />,
  files: (
    <>
      <path d="M8 3h8l4 4v12H8Z M16 3v5h4" />
      <path d="M5 6H3v15h12" />
    </>
  ),
  'ribbon-fold': (
    <>
      <path d="M4 4h12c5 0 6.5 4.5 2.5 7L8 16h12v4H8c-5 0-6.5-4.5-2.5-7L16 8H4Z" />
      <path d="M16 8c1.4 0 2.8.6 3.5 1.4M8 16l-4.35 2.07" />
    </>
  ),
  'ribbon-bow': (
    <>
      <rect width="4" height="4" x="10" y="7" />
      <path d="M8 9h2M10 7C8.8 5.5 6.6 4 4 4 2.9 4 2 6.2 2 9s.9 5 2 5c2.6 0 4.8-1.5 6-3M14 9h2M14 11c1.2 1.5 3.4 3 6 3 1.1 0 2-2.2 2-5s-.9-5-2-5c-2.6 0-4.8 1.5-6 3M5.5 13.83 4 20l3-1 2 2 2.5-10M18.5 13.83 20 20l-3-1-2 2-2.5-10" />
    </>
  ),
  'panel-left': (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18" />
    </>
  ),
  'panel-right': (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M15 3v18" />
    </>
  ),
  'split-vertical': (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M12 3v18" />
    </>
  ),
  'split-horizontal': (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 12h18" />
    </>
  ),
  'grip-horizontal': <path d="M5 9h2m4 0h2m4 0h2M5 15h2m4 0h2m4 0h2" />,
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </>
  ),
  windows: <path fill="currentColor" stroke="none" d="M2 2h9v9H2zM13 2h9v9h-9zM2 13h9v9H2zM13 13h9v9h-9z" />,
  list: (
    <>
      <path d="M8 5h13M8 12h13M8 19h13M3 5h.01M3 12h.01M3 19h.01" />
    </>
  ),
  table: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M3 14h18M10 4v16M16 4v16" />
    </>
  ),
  filter: <path d="M3 4h18l-7 8v6l-4 2v-8L3 4Z" />,
  'sort-ascending': <path d="M6 20V4m-4 4 4-4 4 4M13 5h3m-3 7h5m-5 7h8" />,
  'sort-descending': <path d="M6 4v16m-4-4 4 4 4-4M13 5h8m-8 7h5m-5 7h3" />,
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="13" height="13" rx="2" />
      <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
    </>
  ),
  'select-all': <path d="m3 6 2 2 4-4m-6 12 2 2 4-4M13 6h8m-8 10h8" />,
  'clear-selection': (
    <path d="M8 3H5a2 2 0 0 0-2 2v3m0 8v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3m0-8V5a2 2 0 0 0-2-2h-3M11 3h2M3 11v2m8 8h2m8-10v2" />
  ),
  'list-plus': <path d="M3 5h18M3 11h10M3 17h10m5-5v10m-5-5h10" />,
  'list-append': <path d="M4 4h16M4 10h16M4 14v3a2 2 0 0 0 2 2h5m-3-3 3 3-3 3M15 19h5" />,
  'list-minus': <path d="M3 5h18M3 11h10M3 17h6m4 0h10" />,
  'folder-move': (
    <>
      <path d="M21 10V7a2 2 0 0 0-2-2h-7l-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3M7 13h10m-4-4 4 4-4 4" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.4-3.4 1.5 1.5 0 0 1 1.1-2.6H18a3 3 0 0 0 3-3 9 9 0 0 0-9-9Z" />
      <circle cx="7.5" cy="10" r=".8" />
      <circle cx="10.5" cy="6.5" r=".8" />
      <circle cx="15" cy="7.5" r=".8" />
      <circle cx="17.5" cy="11" r=".8" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M7 3v4m10-4v4M3 11h18M7 15h2m3 0h2m3 0h1M7 18h2m3 0h2" />
    </>
  ),
  sparkles: (
    <>
      <path d="M9 5c1.1 4.7 2.3 5.9 7 7-4.7 1.1-5.9 2.3-7 7-1.1-4.7-2.3-5.9-7-7 4.7-1.1 5.9-2.3 7-7Z" />
      <path d="m18 2 .9 3.1L22 6l-3.1.9L18 10l-.9-3.1L14 6l3.1-.9Z" />
      <path d="M18 16v5m-2.5-2.5h5" />
    </>
  ),
  star: <path d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z" />,
  heart: (
    <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />
  ),
  'file-input': (
    <path d="M8 8V3h9l4 4v14H8v-3M16 3v5h5M3 13h12M7 9l-4 4 4 4" />
  ),
  file: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M7.5 8h9m-9 4h9m-9 4h6" />
    </>
  ),
  link: (
    <path d="M9 7H6a3 3 0 0 0-3 3v4a3 3 0 0 0 3 3h3M15 7h3a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3h-3M8 12h8" />
  ),
  'external-link': <path d="M14 3h7v7m0-7L10 14M10 3H3v18h18v-7" />,
  'download-all': <path d="M12 2v10m-4-4 4 4 4-4M4 12v5h16v-5M4 20v1h16v-1" />,
  download: <path d="M12 3v12m-5-5 5 5 5-5M4 15v6h16v-6" />,
  upload: <path d="M12 15V3m-5 5 5-5 5 5M4 15v6h16v-6" />,
  music: (
    <>
      <path d="M9 18V5l12-3v13M9 9l12-3" />
      <ellipse cx="6" cy="18" rx="3" ry="3" />
      <ellipse cx="18" cy="15" rx="3" ry="3" />
    </>
  ),
  volume: (
    <>
      <path d="m11 3-6 5H2v8h3l6 5Zm4 5a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" />
    </>
  ),
  'volume-off': (
    <>
      <path d="M16 9a5 5 0 0 1 .95 2.293M19.364 5.636a9 9 0 0 1 1.889 9.96M2 2l20 20m-15-15-.587.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298V11M9.828 4.172A.686.686 0 0 1 11 4.657v.686" />
    </>
  ),
  video: (
    <>
      <rect x="2" y="5" width="14" height="14" rx="2" />
      <path d="m16 10 6-4v12l-6-4" />
    </>
  ),
  edit: (
    <>
      <path d="m16 3 5 5-12 12-6 1 1-6ZM13 6l5 5" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6m0-10v.1" />
    </>
  ),
  warning: (
    <>
      <path d="m12 3 10 18H2Z" />
      <path d="M12 9v5m0 3v.1" />
    </>
  ),
  error: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m9 9 6 6m0-6-6 6" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 8a3 3 0 0 1 6 0c0 3-3 2-3 5m0 4v.1" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 22v-3a8 8 0 0 1 16 0v3" />
    </>
  ),
  home: (
    <>
      <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z" />
    </>
  ),
  puzzle: (
    <path d="M4 6.5h5.3c.1-.5-.5-1.1-.5-2.4 0-1.7 1.35-2.8 3.1-2.8S15 2.4 15 4.1c0 1.3-.6 1.9-.5 2.4h5.6q1.2 0 1.2 1.2v4.2c-.6.25-1.2-.7-2.6-.7-1.8 0-3 1.3-3 3s1.2 3 3 3c1.4 0 2-.95 2.6-.7v4.2q0 1.2-1.2 1.2H4q-1.2 0-1.2-1.2v-13Q2.8 6.5 4 6.5Z" />
  ),
  layers: <path d="m2 8 10-5 10 5-10 5ZM2 12l10 5 10-5M2 16l10 5 10-5" />,
  extensions: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
      <path d="m17 2 5 5-5 5-5-5Z" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h16M4 17h16" />
      <circle cx="9" cy="7" r="3" />
      <circle cx="16" cy="17" r="3" />
    </>
  ),
  'settings-gear': (
    <>
      <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  'system-management': (
    <>
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M3 9h18M9 21V9" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z" />
      <path d="M10 21h4" />
    </>
  ),
  'gesture-assignments': (
    <>
      <circle cx="5" cy="18" r="2" />
      <path d="M5 16V7h14m-4-4 4 4-4 4" />
    </>
  ),
  'command-center': (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="m7 9 3 3-3 3m6 0h4" />
    </>
  ),
  // Lucide scroll-text v1.17.0; license: ../renderer/public/third-party-notices.txt.
  logs: (
    <>
      <path d="M15 12h-5M15 8h-5M19 17V5a2 2 0 0 0-2-2H4" />
      <path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 5 5" />
    </>
  ),
  arrow: (
    <>
      <path d="M5 12h14m-5-5 5 5-5 5" />
    </>
  ),
  play: playIcon,
  refresh: (
    <>
      <path d="M20 8a8 8 0 1 0 .3 7M20 3v5h-5" />
    </>
  ),
  eraser: (
    <>
      <path d="m15 3 6 6-11 12H6l-4-4L15 3Z" />
      <path d="m8 10 7 7m-5 4h12" />
    </>
  ),
  power: <path d="M12 2v10M6.3 5.7a9 9 0 1 0 11.4 0" />,
  check: <path d="m5 12 4 4L19 6" />,
  folder: folderIcon,
  'folder-tree': (
    <>
      <path d="M3 7V3h5l2 2h5v6H3Z" />
      <path d="M6 11v7h6m0-2v-2h4l2 2h4v6H12Z" />
    </>
  ),
  'folder-plus': (
    <>
      {folderIcon}
      {folderPlusIcon}
    </>
  ),
  'folder-external': externalFolderIcon,
  'folder-external-plus': (
    <>
      {externalFolderIcon}
      {folderPlusIcon}
    </>
  ),
  chevron: <path d="m9 5 7 7-7 7" />,
  'chevron-left': <path d="m15 5-7 7 7 7" />,
  'arrow-left': <path d="M20 12H4m7-7-7 7 7 7" />,
  'arrow-right': <path d="M4 12h16m-7-7 7 7-7 7" />,
  'arrow-up': <path d="M12 20V4m-7 7 7-7 7 7" />,
  'chevron-down': <path d="m5 9 7 7 7-7" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  minus: <path d="M5 12h14" />,
  square: <rect x="6" y="6" width="12" height="12" rx="1" />,
  command: playIcon,
  touchpad: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 14h18M12 14v5" />
    </>
  ),
  keyboard: (
    <>
      <rect x="2" y="5" width="20" height="14" rx="3" />
      <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M7 16h10" />
    </>
  ),
  mouse: (
    <>
      <rect x="6" y="2" width="12" height="20" rx="6" />
      <path d="M12 6v4" />
    </>
  ),
  terminal: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M3 8h18m-14 4 3 2-3 2m6 0h4" />
    </>
  ),
  bolt: <path d="m14 2-10 12h7l-1 8L20 10h-7l1-8Z" />,
  key: (
    <>
      <path d="M14 3a6 6 0 0 0-6 8l-6 6v4h4v-3h3v-3l2-2a6 6 0 1 0 3-10Z" />
      <circle cx="15.5" cy="7.5" r="1" />
    </>
  ),
  pin: <path d="M6 3h12M8 3v6l-3 4v2h14v-2l-3-4V3m-4 12v7" />,
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V6a4 4 0 0 1 8 0v4" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3 12h18" />
    </>
  ),
  'speech-bubble': (
    <path d="M6.4 3.8h11.2c2.6 0 4.1 1.6 4.1 4.1v6c0 2.5-1.5 4.1-4.1 4.1h-6.2l-4.7 3.1V18h-.3c-2.6 0-4.1-1.6-4.1-4.1v-6c0-2.5 1.5-4.1 4.1-4.1Z" />
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m4 7 8 6 8-6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v6l4 2" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <circle cx="8" cy="8" r="1" />
      <path d="m3 17 5-5 4 4 4-6 5 7" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1" />
    </>
  ),
  moon: <path d="M20 15A9 9 0 0 1 9 4 9 9 0 1 0 20 15Z" />,
};
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
