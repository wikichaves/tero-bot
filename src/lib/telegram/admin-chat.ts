import type { TelegramChat } from "./index";

// This is for the private admin bot only. Telegram Ops handles groups separately.
export function isPrivateSender(chat: TelegramChat | undefined, senderId?: number) {
  return chat?.type === "private" && senderId !== undefined && chat.id === senderId;
}
