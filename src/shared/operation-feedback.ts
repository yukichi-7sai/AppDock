/** Host renderer receipts; never published as notifications or persisted. */
export interface OperationFeedback {
  message: string;
}
export interface OperationFeedbackResponse<T = unknown> {
  value: T;
  feedback?: OperationFeedback;
}
export type OperationFeedbackEvent =
  { id: string; phase: 'started' } | { id: string; phase: 'settled'; feedback?: OperationFeedback };

/** Both sides of the private host bridge use the same response envelope. */
export const operationFeedbackChannels = new Set([
  'dock:settingsPage:act',
  'dock:automation',
  'dock:checkUpdates',
  'dock:checkAllUpdates',
  'dock:installUpdates',
  'dock:restartExtension',
  'dock:executeCommand',
]);
