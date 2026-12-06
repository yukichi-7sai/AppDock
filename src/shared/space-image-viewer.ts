export interface SpaceImageFrame {
  revision: number;
  name: string;
  source?: string;
  error?: string;
  decodeError: string;
}
export interface SpaceImageViewer {
  onFrame(listener: (frame: SpaceImageFrame) => void): void;
  input(command: 'close' | 'ready' | -1 | 1, revision?: number): void;
}
