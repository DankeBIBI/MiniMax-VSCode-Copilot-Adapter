// Proposed `chatProvider` API (vscode.proposed.chatProvider.d.ts).
// Provides the per-model configuration schema rendered as a dropdown in the
// Copilot Chat model picker, and the matching modelConfiguration on requests.
// Remove once the API graduates to stable.

declare module "vscode" {
  export interface LanguageModelConfigurationSchema {
    readonly properties?: Record<string, LanguageModelConfigurationPropertySchema>;
  }

  export interface LanguageModelConfigurationPropertySchema {
    readonly type: "string" | "number" | "boolean";
    readonly title: string;
    readonly enum?: readonly string[];
    readonly enumItemLabels?: readonly string[];
    readonly enumDescriptions?: readonly string[];
    readonly default?: string | number | boolean;
    readonly group?: string;
  }

  export interface LanguageModelChatInformation {
    readonly configurationSchema?: LanguageModelConfigurationSchema;
  }

  export interface ProvideLanguageModelChatResponseOptions {
    readonly modelConfiguration?: Record<string, unknown>;
  }

  export interface PrepareLanguageModelChatModelOptions {
    readonly configuration?: Record<string, unknown>;
  }

  export const LanguageModelThinkingPart: new (value: string) => LanguageModelResponsePart;
}
