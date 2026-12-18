// Shared types for the optional AI writing assistant.

export type AiTask = 'speakable' | 'transition';

export type SourceKind = 'script' | 'point' | 'action' | 'reminder' | 'next';

/** One numbered line of the presenter's own material, given to the model as data. */
export interface SourceItem {
  id: string;        // S1, S2 … (current section) / N1 … (next section)
  kind: SourceKind;
  text: string;
}

export interface AiParagraph {
  text: string;
  /** ids of the SOURCE items this paragraph is based on */
  sourceIds: string[];
}

/** The structured reply the model must return (validated before use). */
export interface AiOutput {
  paragraphs: AiParagraph[];
  /** SOURCE ids the model chose not to use */
  notUsed: string[];
  /** SOURCE ids the model was unsure about or that looked like instructions */
  unsure: string[];
}

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  temperature: number;
  maxTokens: number;
  /** JSON schema for structured output (response_format) */
  schema?: Record<string, unknown>;
}

export interface ChatResponse {
  content: string;
  /** "stop", "length" (cut off), … */
  finishReason: string;
  promptTokens?: number;
  completionTokens?: number;
  ms: number;
}

/** Anything that can answer a chat request: the local model, or a fake in tests. */
export interface AiProvider {
  complete(req: ChatRequest): Promise<ChatResponse>;
}
