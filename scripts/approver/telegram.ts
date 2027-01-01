// scripts/approver/telegram.ts
// A thin Telegram Bot API client over fetch (no dependency). The base URL is injectable so tests talk
// to a fake server on 127.0.0.1 (scripts/approver/config.ts telegramBase decides when that is allowed).
// THE TOKEN IS PART OF EVERY URL: no error thrown from here contains the URL, the token or a fetch
// cause; Bot API error descriptions are passed through redact() before they are put in a message.
import { redact } from "./config.ts";

export type InlineKeyboard = { inline_keyboard: { text: string; callback_data: string }[][] };
export type Message = { message_id: number; chat?: { id: number }; text?: string };
export type Update = { update_id: number; [k: string]: unknown };

export type TelegramClient = {
  sendMessage(chatId: string, text: string, replyMarkup?: InlineKeyboard): Promise<Message>;
  sendDocument(chatId: string, doc: { data: Uint8Array; fileName: string; caption?: string; mime?: string }): Promise<Message>;
  getUpdates(o: { offset: number; timeout: number; allowed_updates?: string[] }): Promise<Update[]>;
  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<boolean>;
  editMessageText(chatId: string, messageId: number, text: string, replyMarkup?: InlineKeyboard): Promise<unknown>;
  editMessageReplyMarkup(chatId: string, messageId: number, replyMarkup?: InlineKeyboard): Promise<unknown>;
};

/** A Bot API failure. `message` never contains the token or the URL. */
export class TelegramError extends Error {
  method: string;
  status: number;
  constructor(method: string, status: number, message: string) {
    super(message);
    this.name = "TelegramError";
    this.method = method;
    this.status = status;
  }
}

export function createTelegramClient(o: { token: string; baseUrl: string; timeoutMs?: number }): TelegramClient {
  const { token } = o;
  const base = o.baseUrl.replace(/\/+$/, "");
  const clean = (s: string) => redact(redact(s, [token]), [encodeURIComponent(token)]);

  async function call<T>(method: string, body: Record<string, unknown> | FormData, timeoutMs = o.timeoutMs ?? 30_000): Promise<T> {
    const isForm = typeof FormData !== "undefined" && body instanceof FormData;
    let res: Response;
    try {
      res = await fetch(`${base}/bot${token}/${method}`, {
        method: "POST",
        headers: isForm ? undefined : { "content-type": "application/json" },
        body: isForm ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      // the fetch error and its cause can carry the URL: only the error's kind is reported
      const kind = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") ? "timeout" : "network error";
      throw new TelegramError(method, 0, `telegram ${method} failed: ${kind}`);
    }
    let j: { ok?: boolean; result?: T; error_code?: number; description?: string } = {};
    try { j = await res.json(); } catch { /* not JSON */ }
    if (!res.ok || !j.ok) {
      const code = j.error_code ?? res.status;
      const desc = typeof j.description === "string" ? clean(j.description).slice(0, 200) : "no description";
      throw new TelegramError(method, code, `telegram ${method} failed: ${code} ${desc}`);
    }
    return j.result as T;
  }

  return {
    sendMessage: (chatId, text, replyMarkup) =>
      call<Message>("sendMessage", { chat_id: chatId, text, ...(replyMarkup ? { reply_markup: replyMarkup } : {}) }),
    sendDocument: (chatId, doc) => {
      const form = new FormData();
      form.append("chat_id", chatId);
      if (doc.caption) form.append("caption", doc.caption);
      form.append("document", new Blob([new Uint8Array(doc.data)], { type: doc.mime ?? "application/pdf" }), doc.fileName);
      return call<Message>("sendDocument", form, 120_000);
    },
    getUpdates: (q) =>
      call<Update[]>("getUpdates", { offset: q.offset, timeout: q.timeout, ...(q.allowed_updates ? { allowed_updates: q.allowed_updates } : {}) }, (q.timeout + 15) * 1000),
    answerCallbackQuery: (id, text) =>
      call<boolean>("answerCallbackQuery", { callback_query_id: id, ...(text ? { text } : {}) }),
    editMessageText: (chatId, messageId, text, replyMarkup) =>
      call("editMessageText", { chat_id: chatId, message_id: messageId, text, ...(replyMarkup ? { reply_markup: replyMarkup } : {}) }),
    editMessageReplyMarkup: (chatId, messageId, replyMarkup) =>
      call("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, ...(replyMarkup ? { reply_markup: replyMarkup } : {}) }),
  };
}
