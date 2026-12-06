// Keep the transport schema independent of setting owners, fields and operation kinds.
const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength });
const pagination = { cursor: text(2048), limit: { type: 'integer', minimum: 1, maximum: 100 } };
const targetId = text(400);
const schema = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object' as const,
  properties,
  required,
  additionalProperties: false,
});
const entry = (inputSchema: ReturnType<typeof schema>) =>
  ({
    callers: ['host'],
    permissions: ['read'],
    inputSchema,
  }) as const;

export const settingsOperations = {
  'settings.targets.list': entry(
    schema({ query: { type: 'string', maxLength: 200 }, ownerId: text(200), ...pagination }),
  ),
  'settings.schema.get': entry(schema({ targetId, ...pagination }, ['targetId'])),
  'settings.values.get': entry(
    schema(
      {
        targetId,
        keys: { type: 'array', minItems: 1, maxItems: 128, uniqueItems: true, items: text(100) },
      },
      ['targetId'],
    ),
  ),
  'settings.items.list': entry(schema({ targetId, ...pagination }, ['targetId'])),
  'settings.options.list': entry(
    schema(
      {
        targetId,
        key: text(100),
        itemRef: text(500),
        draftValues: { type: 'object' },
        ...pagination,
      },
      ['targetId', 'key'],
    ),
  ),
  'settings.apply': {
    callers: ['host'],
    permissions: ['read', 'write'],
    inputSchema: schema(
      {
        targetId,
        operations: { type: 'array', minItems: 1, maxItems: 32, items: { type: 'object' } },
        expectedRevision: text(256),
        expectedSchemaRevision: text(128),
        requestId: text(100),
        dryRun: { type: 'boolean' },
      },
      ['targetId', 'operations', 'expectedRevision', 'expectedSchemaRevision', 'requestId'],
    ),
  },
} as const;
export type SettingsMethod = keyof typeof settingsOperations;
