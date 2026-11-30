import type * as vscode from 'vscode';
import type { EffortId } from './efforts';
import { convertMessages, convertTools } from './minimax/messages';

/** Build the MiniMax Anthropic-compatible request body. */
export function buildRequest(
  model: string,
  messages: readonly vscode.LanguageModelChatRequestMessage[],
  options: vscode.ProvideLanguageModelChatResponseOptions,
  maxTokens: number,
  effort: EffortId | undefined,
  thinkingRequired: boolean,
): Record<string, unknown> {
  const converted = convertMessages(messages);
  const tools = convertTools(options.tools);
  const body: Record<string, unknown> = {
    model,
    max_tokens: maxTokens,
    messages: converted.messages,
    stream: true,
  };
  if (converted.system) body.system = converted.system;
  if (thinkingRequired) body.thinking = { type: 'adaptive' };
  if (effort) body.output_config = { effort };
  if (tools && tools.length > 0) {
    body.tools = tools;
    body.tool_choice = { type: 'auto' };
  }
  return body;
}

/** Headers expected by the MiniMax messages endpoint. */
export function gatewayHeaders(apiKey: string): Record<string, string> {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${apiKey}`,
    'anthropic-version': '2023-06-01',
  };
}
