// Lucide pointer / square-arrow-down (ISC); see ../public/third-party-notices.txt.
export type GestureAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'tap'
  | 'click'
  | 'click-left'
  | 'click-middle'
  | 'move'
  | 'wheel'
  | 'key';

/** Font-independent marks shared by gesture selection and Windows connection controls. */
export function GestureActionIcon({ action }: { action: GestureAction }) {
  const rotation = { up: 0, right: 90, down: 180, left: 270 };
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {action === 'tap' ? (
        <>
          <path d="M22 14a8 8 0 0 1-8 8" />
          <path d="M18 11v-1a2 2 0 0 0-2-2a2 2 0 0 0-2 2" />
          <path d="M14 10V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v1" />
          <path d="M10 9.5V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v10" />
          <path d="M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
        </>
      ) : action === 'click' ? (
        <>
          <rect width="18" height="18" x="3" y="3" rx="2" />
          <path d="M12 8v8m-4-4 4 4 4-4" />
        </>
      ) : action === 'move' ? (
        <path d="M5 19 19 5M7 5h12v12" />
      ) : action === 'click-left' || action === 'click-middle' ? (
        <>
          <rect width="16" height="16" x="4" y="4" />
          {action === 'click-left' ? (
            <path d="M4 4h8v16H4Z" fill="currentColor" stroke="none" />
          ) : (
            <rect width="8" height="8" x="8" y="8" fill="currentColor" stroke="none" />
          )}
        </>
      ) : action === 'wheel' ? (
        <path d="M12 3v18m-4-4 4 4 4-4M8 7l4-4 4 4" />
      ) : action === 'key' ? (
        <>
          <rect width="18" height="18" x="3" y="3" rx="2" />
          <path d="M16 8v5H8m3-3-3 3 3 3" />
        </>
      ) : (
        <path d="M12 20V4m-6 6 6-6 6 6" transform={`rotate(${rotation[action]} 12 12)`} />
      )}
    </svg>
  );
}
