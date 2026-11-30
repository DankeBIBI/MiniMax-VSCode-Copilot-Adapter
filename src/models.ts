import * as vscode from 'vscode';
import { isChinese } from './i18n';

export interface CcModel {
  id: string;
  name: string;
  contextLength: number;
  supportsVision: boolean;
}

/** MiniMax Anthropic 兼容接口支持的模型（静态目录） */
const MINIMAX_MODELS: CcModel[] = [
  { id: 'MiniMax-M3.1-Flash', name: 'MiniMax M3.1 Flash', contextLength: 1000000, supportsVision: true },
  { id: 'MiniMax-M3', name: 'MiniMax M3', contextLength: 1000000, supportsVision: true },
];

let cache: CcModel[] | undefined;

export async function fetchModels(_force = false): Promise<CcModel[]> {
  cache = MINIMAX_MODELS;
  return cache;
}

export function cachedModels(): CcModel[] {
  return cache ?? MINIMAX_MODELS;
}

export function visibleModels(): CcModel[] {
  const all = cachedModels();
  const selected = vscode.workspace.getConfiguration('minimaxAdapter').get<string[]>('visibleModels') ?? [];
  if (selected.length === 0) return all;
  const wanted = new Set(selected);
  return all.filter((model) => wanted.has(model.id));
}

const EFFORT_LABELS_EN: Record<string, string> = {
  low: 'Low', medium: 'Medium', high: 'High', xhigh: 'X-High', max: 'Max',
};
const EFFORT_LABELS_ZH: Record<string, string> = {
  low: '低', medium: '中', high: '高', xhigh: '极高', max: '最大值',
};

export function toChatInfo(
  model: CcModel,
  hasKey: boolean,
  maxTokens = 16384,
  efforts: readonly string[] = [],
): vscode.LanguageModelChatInformation {
  const maxInput = Math.max(1, model.contextLength - maxTokens);
  const labels = isChinese() ? EFFORT_LABELS_ZH : EFFORT_LABELS_EN;
  return {
    id: model.id,
    name: model.name,
    family: 'minimax',
    version: '1',
    detail: hasKey ? model.id : (isChinese() ? '请配置 MiniMax API Key' : 'Set your MiniMax API key to use this model'),
    maxInputTokens: maxInput,
    maxOutputTokens: maxTokens,
    capabilities: {
      toolCalling: true,
      imageInput: model.supportsVision,
    },
    ...(efforts.length > 0
      ? {
          configurationSchema: {
            properties: {
              reasoningEffort: {
                type: 'string',
                title: isChinese() ? '思考层级' : 'Reasoning Effort',
                enum: [...efforts],
                enumItemLabels: efforts.map((e) => labels[e] ?? e),
                enumDescriptions: efforts.map((e) => `${e} reasoning effort`),
                default: efforts.includes('high') ? 'high' : efforts[0],
                group: 'navigation',
              },
            },
          } as vscode.LanguageModelConfigurationSchema,
        }
      : {}),
  } as vscode.LanguageModelChatInformation;
}
