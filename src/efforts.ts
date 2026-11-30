/** Reasoning effort ids MiniMax accepts (no 'none' — returns 400). */
export const EFFORT_IDS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type EffortId = typeof EFFORT_IDS[number];

/** M3.1-Flash supports thinking and effort; M3 does not. */
export function supportsThinking(modelId: string): boolean {
  return modelId === 'MiniMax-M3.1-Flash';
}

export async function effortsFor(modelId: string): Promise<EffortId[]> {
  return supportsThinking(modelId) ? [...EFFORT_IDS] : [];
}

export async function fetchEfforts(): Promise<Map<string, EffortId[]>> {
  return new Map([['MiniMax-M3.1-Flash', [...EFFORT_IDS]]]);
}
