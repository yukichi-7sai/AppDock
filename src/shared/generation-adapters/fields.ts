import { objectSchema, pathSchema, string } from './schema';

export const generationFieldSchema = objectSchema(
  {
    key: pathSchema,
    type: {
      enum: ['text', 'textarea', 'number', 'integer', 'boolean', 'select', 'string-list', 'json'],
    },
    label: { type: 'string', minLength: 1, pattern: '\\S' },
    labelKey: string,
    description: string,
    descriptionKey: string,
    options: {
      type: 'array',
      minItems: 1,
      items: objectSchema({ value: { type: 'string', minLength: 1 }, label: string }, [
        'value',
        'label',
      ]),
    },
    minimum: { type: 'number' },
    maximum: { type: 'number' },
  },
  ['key', 'type', 'label'],
);
