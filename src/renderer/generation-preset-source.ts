// All local surfaces use the same definitions captured by the main process at startup.
export const generationPresetDefinitions = await window.appdockGenerationPresets.snapshot();
export const generationPresetProblems: string[] = [];
