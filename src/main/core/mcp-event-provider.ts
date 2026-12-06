export interface McpEventProvider {
  list(params: unknown): object;
  subscribe(params: unknown): Promise<object>;
  unsubscribe(params: unknown): Promise<object>;
}

export class McpEventError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: Record<string, unknown>,
  ) {
    super(message);
  }
}
