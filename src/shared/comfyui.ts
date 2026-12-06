import { validateJson } from './custom-commands';
import { hostText } from './i18n';
import type { ImageGenerationOptions } from './image-ai';

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const invalid = (): never => {
  throw Error(hostText('comfyui.invalidSettings'));
};
export interface ComfyInput {
  node: string;
  input: string;
}
export interface ComfySettings {
  workflow: Record<
    string,
    { class_type: string; inputs: Record<string, unknown>; [key: string]: unknown }
  >;
  promptInputs: ComfyInput[];
  referenceInputs: ComfyInput[];
  randomSeedInputs: ComfyInput[];
  outputNodes: string[];
}
export function parseComfySettings(value: Record<string, unknown>): ComfySettings {
  validateJson(value);
  if (
    Object.keys(value).some(
      (key) =>
        ![
          'workflow',
          'promptInputs',
          'referenceInputs',
          'randomSeedInputs',
          'outputNodes',
        ].includes(key),
    )
  )
    return invalid();
  const workflow = value.workflow === undefined ? {} : value.workflow;
  if (!object(workflow)) return invalid();
  for (const [id, node] of Object.entries(workflow)) {
    if (
      !id.trim() ||
      !object(node) ||
      typeof node.class_type !== 'string' ||
      !node.class_type.trim() ||
      !object(node.inputs)
    )
      return invalid();
  }
  const bindings = (key: string): ComfyInput[] => {
    const items = value[key] === undefined ? [] : value[key];
    if (!Array.isArray(items)) return invalid();
    return items.map((item) => {
      if (
        !object(item) ||
        Object.keys(item).some((k) => !['node', 'input'].includes(k)) ||
        typeof item.node !== 'string' ||
        !item.node.trim() ||
        typeof item.input !== 'string' ||
        !item.input.trim()
      )
        return invalid();
      return { node: item.node, input: item.input };
    });
  };
  const outputNodes = value.outputNodes === undefined ? [] : value.outputNodes;
  if (
    !Array.isArray(outputNodes) ||
    outputNodes.some((id) => typeof id !== 'string' || !id.trim()) ||
    new Set(outputNodes).size !== outputNodes.length
  )
    return invalid();
  const parsed = {
    workflow,
    promptInputs: bindings('promptInputs'),
    referenceInputs: bindings('referenceInputs'),
    randomSeedInputs: bindings('randomSeedInputs'),
    outputNodes,
  } as ComfySettings;
  const targets = [
    ...parsed.promptInputs,
    ...parsed.referenceInputs,
    ...parsed.randomSeedInputs,
  ].map((item) => JSON.stringify([item.node, item.input]));
  if (new Set(targets).size !== targets.length) return invalid();
  return structuredClone(parsed);
}
/** Incomplete settings remain editable; execution requires every mapping to exist. */
export function validateComfyWorkflow(config: ComfySettings) {
  if (
    !Object.keys(config.workflow).length ||
    !config.promptInputs.length ||
    !config.outputNodes.length
  )
    return invalid();
  for (const binding of [
    ...config.promptInputs,
    ...config.referenceInputs,
    ...config.randomSeedInputs,
  ])
    if (!Object.hasOwn(config.workflow[binding.node]?.inputs ?? {}, binding.input))
      return invalid();
  if (config.outputNodes.some((id) => !Object.hasOwn(config.workflow, id))) return invalid();
}
export function parseComfyOptions(value: unknown): ImageGenerationOptions {
  if (!object(value)) return invalid();
  if (
    typeof value.size !== 'string' ||
    typeof value.count !== 'number' ||
    !Number.isSafeInteger(value.count) ||
    value.count < 1 ||
    typeof value.format !== 'string' ||
    !['png', 'jpeg', 'webp'].includes(value.format) ||
    !object(value.providerOptions)
  )
    return invalid();
  const normalized = {
    ...value,
    providerOptions: Object.fromEntries(
      Object.entries(value.providerOptions).filter(([, item]) => item !== undefined),
    ),
  };
  validateJson(normalized);
  // Shared settings remain round-trippable; ComfyUI takes generation parameters from its workflow.
  return structuredClone(normalized) as unknown as ImageGenerationOptions;
}
