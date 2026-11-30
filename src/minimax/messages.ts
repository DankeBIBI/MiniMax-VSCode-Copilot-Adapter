import * as vscode from 'vscode';

export type AnthropicBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; tool_use_id: string; content: string }
  | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } };

export interface IAnthropicMessage {
  role: 'user' | 'assistant';
  content: AnthropicBlock[];
}

/** Convert VS Code messages to Anthropic-compatible messages. */
export function convertMessages(
  messages: readonly vscode.LanguageModelChatRequestMessage[],
): { messages: IAnthropicMessage[]; system: string | undefined } {
  const converted: IAnthropicMessage[] = [];
  const systemParts: string[] = [];

  for (const message of messages) {
    const blocks: AnthropicBlock[] = [];
    const toolResults: AnthropicBlock[] = [];

    for (const part of message.content) {
      if (part instanceof vscode.LanguageModelTextPart) {
        blocks.push({ type: 'text', text: part.value });
      } else if (part instanceof vscode.LanguageModelToolResultPart) {
        const value = part.content
          .filter((p): p is vscode.LanguageModelTextPart => p instanceof vscode.LanguageModelTextPart)
          .map((p) => p.value)
          .join('\n');
        toolResults.push({ type: 'tool_result', tool_use_id: part.callId, content: value });
      } else if (part instanceof vscode.LanguageModelToolCallPart) {
        blocks.push({ type: 'tool_use', id: part.callId, name: part.name, input: part.input });
      } else if (part instanceof vscode.LanguageModelDataPart && part.mimeType.startsWith('image/')) {
        blocks.push({
          type: 'image',
          source: { type: 'base64', media_type: part.mimeType, data: Buffer.from(part.data).toString('base64') },
        });
      }
    }

    const role = message.role === vscode.LanguageModelChatMessageRole.Assistant ? 'assistant' : 'user';
    const content = [...toolResults, ...blocks];
    if (content.length === 0) continue;

    if (role === 'user' && message.name === 'system') {
      for (const block of content) {
        if (block.type === 'text') systemParts.push(block.text);
      }
      continue;
    }

    converted.push({ role, content });
  }

  return { messages: converted, system: systemParts.length > 0 ? systemParts.join('\n') : undefined };
}

export function convertTools(
  tools: readonly vscode.LanguageModelChatTool[] | undefined,
): Array<{ name: string; description: string; input_schema: unknown }> | undefined {
  if (!tools || tools.length === 0) return undefined;
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema ?? { type: 'object', properties: {} },
  }));
}
