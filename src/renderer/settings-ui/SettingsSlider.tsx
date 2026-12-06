import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import './settings-slider.css';

export function SettingsSlider({
  label,
  min,
  max,
  step = 1,
  value,
  formatValue = String,
  onCommit,
}: {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  formatValue?(value: number): string;
  onCommit(value: number): unknown;
}) {
  const input = useRef<HTMLInputElement>(null);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  const generation = useRef(0);
  const [draft, setDraft] = useState<number>();
  // Native change fires after a drag, while input tracks the live thumb value.
  useEffect(() => {
    const element = input.current!;
    const change = () => {
      const current = generation.current;
      const finish = () => {
        if (generation.current === current) setDraft(undefined);
      };
      void Promise.resolve(commit.current(element.valueAsNumber)).then(finish, finish);
    };
    element.addEventListener('change', change);
    return () => {
      generation.current++;
      element.removeEventListener('change', change);
    };
  }, []);

  const shown = draft ?? value;
  const text = formatValue(shown);
  const progress = max > min ? ((shown - min) / (max - min)) * 100 : 0;
  return (
    <div className="settings-slider">
      <input
        ref={input}
        type="range"
        aria-label={label}
        aria-valuetext={text}
        min={min}
        max={max}
        step={step}
        value={shown}
        style={{ '--slider-progress': `${progress}%` } as CSSProperties}
        onChange={(event) => {
          generation.current++;
          setDraft(event.currentTarget.valueAsNumber);
        }}
      />
      <span aria-hidden="true">{text}</span>
    </div>
  );
}
