import { MiniApp } from "@/components/telegram/mini-app";
import { getPublicTelegramBotIdentity } from "@/lib/telegram/server";

export default async function TelegramPage() {
  const bot = await getPublicTelegramBotIdentity();
  return <MiniApp bot={bot} />;
}
