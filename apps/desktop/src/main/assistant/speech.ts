import type { ModelId } from '../../shared/types';
import {
  ASR_MODELS,
  isInstalled,
  modelPaths,
  SUPPORT_FILES,
  type ModelFile,
  type ModelPaths,
} from '../transcription/models';

/**
 * Commands come from one person, so the assistant needs no voice-label model, only speech
 * detection and one recognizer. The Standard one is small, quick and good enough for commands.
 */
const COMMAND_MODEL: ModelId = 'moonshine-base-en';
const DETECTOR = SUPPORT_FILES.filter((f) => f.id === 'vad');

export const COMMAND_FILES: ModelFile[] = [...DETECTOR, ASR_MODELS[COMMAND_MODEL]];

/** The user's own speech model when it is installed, otherwise any that is, otherwise null. */
export function commandModel(root: string, preferred: ModelId): ModelId | null {
  if (!DETECTOR.every((f) => isInstalled(root, f))) return null;
  const order = [preferred, COMMAND_MODEL, ...(Object.keys(ASR_MODELS) as ModelId[])];
  return order.find((id) => isInstalled(root, ASR_MODELS[id])) ?? null;
}

export function commandPaths(root: string, preferred: ModelId): ModelPaths {
  return modelPaths(root, commandModel(root, preferred) ?? COMMAND_MODEL);
}
