export type GesturePracticeKind = 'mouse' | 'touchpad';
export interface GesturePracticeBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface GesturePracticeRegion extends GesturePracticeBounds {
  token: string;
  kind: GesturePracticeKind;
  window: string;
}
export const practicePhases = [
  'tracking',
  'ready',
  'latched',
  'confirmed',
  'cancelled',
  'third',
  'short',
  'unconnected',
] as const;
export interface GesturePracticeNotice {
  token: string;
  phase: (typeof practicePhases)[number];
  gesture: string;
  fingers: number;
  distance: number;
  threshold: number;
  count: number;
}
export interface GesturePracticeApi {
  region(
    token: string,
    kind: GesturePracticeKind,
    bounds: GesturePracticeBounds | null,
  ): Promise<boolean>;
  onUpdate(callback: (notice: GesturePracticeEvent) => void): () => void;
}
export type GesturePracticeEvent = GesturePracticeNotice | { token: string; available: boolean };
