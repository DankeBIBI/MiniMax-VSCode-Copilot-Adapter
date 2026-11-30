import { StringDecoder } from 'node:string_decoder';
import type { Readable } from 'node:stream';

export interface IStreamHandlers {
  onText(text: string): void;
  onThinking(text: string): void;
  onToolCall(id: string, name: string, input: string): void;
  onUsage(inputTokens: number, outputTokens: number): void;
}

/** Parse the Anthropic SSE stream emitted by the upstream child process. */
export async function streamFromReadable(stream: Readable, handlers: IStreamHandlers): Promise<void> {
  let buffer = '';
  let blockType = '';
  let toolId = '';
  let toolName = '';
  let toolInput = '';

  const handleEvent = (event: Record<string, unknown>): void => {
    const type = typeof event.type === 'string' ? event.type : '';
    if (type === 'error') {
      const error = event.error;
      const message = isRecord(error) && typeof error.message === 'string' ? error.message : 'MiniMax upstream error';
      throw new Error(message);
    }
    if (type === 'message_start') {
      const message = event.message;
      if (isRecord(message) && isRecord(message.usage)) {
        handlers.onUsage(numberOf(message.usage.input_tokens), 0);
      }
      return;
    }
    if (type === 'content_block_start') {
      const block = event.content_block;
      if (isRecord(block)) {
        blockType = typeof block.type === 'string' ? block.type : '';
        if (blockType === 'tool_use') {
          toolId = typeof block.id === 'string' ? block.id : '';
          toolName = typeof block.name === 'string' ? block.name : '';
          toolInput = '';
        }
      }
      return;
    }
    if (type === 'content_block_delta') {
      const delta = event.delta;
      if (!isRecord(delta)) return;
      const deltaType = typeof delta.type === 'string' ? delta.type : '';
      if (deltaType === 'text_delta' && typeof delta.text === 'string') {
        handlers.onText(delta.text);
      } else if (deltaType === 'thinking_delta' && typeof delta.thinking === 'string') {
        handlers.onThinking(delta.thinking);
      } else if (deltaType === 'input_json_delta' && typeof delta.partial_json === 'string') {
        toolInput += delta.partial_json;
      }
      return;
    }
    if (type === 'content_block_stop') {
      if (blockType === 'tool_use' && toolId && toolName) {
        handlers.onToolCall(toolId, toolName, toolInput || '{}');
      }
      blockType = ''; toolId = ''; toolName = ''; toolInput = '';
      return;
    }
    if (type === 'message_delta') {
      const usage = event.usage;
      if (isRecord(usage)) handlers.onUsage(0, numberOf(usage.output_tokens));
    }
  };

  const handleLine = (line: string): void => {
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      return;
    }
    if (isRecord(parsed)) handleEvent(parsed);
  };

  const decoder = new StringDecoder('utf8');
  for await (const chunk of stream) {
    buffer += decoder.write(chunk);
    let newline: number;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      handleLine(line);
    }
  }
  buffer += decoder.end();
  if (buffer.trim()) handleLine(buffer.trim());
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function numberOf(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
