import appIconUrl from '../../../assets/icon.svg?no-inline';

export function AppDockMark() {
  return (
    <svg
      className="brand-mark"
      width="18"
      height="18"
      viewBox="23 22 210 210"
      aria-hidden="true"
      focusable="false"
      stroke="light-dark(#69796f, transparent)"
      strokeWidth="5"
      strokeLinejoin="round"
    >
      <use href={appIconUrl + '#puzzle-pieces'} />
    </svg>
  );
}
