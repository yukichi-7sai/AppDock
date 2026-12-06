export const aiOperations = {
  'ai.models.list': {
    callers: ['host', 'applet'],
    permissions: ['read', 'useAi'],
    inputSchema: {
      type: 'object',
      properties: { connectionId: { type: 'string', minLength: 1, maxLength: 100 } },
      additionalProperties: false,
    },
  },
} as const;
