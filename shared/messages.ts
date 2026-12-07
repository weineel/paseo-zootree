import { z } from "zod";

type Values = Record<string, string | number>;
export type LocalizedMessage = { key: string; values?: Values; details?: Message[] };
export type Message = string | LocalizedMessage;

export const messageSchema: z.ZodType<Message> = z.union([z.string(), z.object({
  key: z.string().min(1), values: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  get details() { return z.array(messageSchema).optional(); },
})]);

export function msg(key: string, values?: Values, details?: Message[]): LocalizedMessage {
  return { key, ...(values ? { values } : {}), ...(details?.length ? { details } : {}) };
}

export function withDetails(message: Message, details: Message[]): Message {
  if (!details.length) return message;
  if (typeof message === "string") return msg("operation.unexpected", undefined, [message, ...details]);
  return { ...message, details: [...(message.details ?? []), ...details] };
}

/** Preserve raw CLI output for diagnostics and recovery of older cleanup records. */
export function rawMessage(message: Message): string {
  return typeof message === "string" ? message : (message.details ?? []).map(rawMessage).filter(Boolean).join("\n");
}

export class MessageError extends Error {
  constructor(readonly text: Message) {
    super(rawMessage(text) || (typeof text === "string" ? text : text.key));
  }
}

export function errorMessage(error: unknown): Message {
  if (error instanceof MessageError) return error.text;
  if (typeof error === "object" && error !== null && "stderr" in error
      && typeof error.stderr === "string" && error.stderr.trim()) return error.stderr.trim();
  return error instanceof Error ? error.message : String(error);
}
