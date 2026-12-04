import { api } from 'sdk';

export default async function message(update) {
  if (update.chat?.type !== 'private' || !/^\/start(?:@\w+)?(?:\s|$)/.test(update.text ?? '')) return;
  const bot = await api.getMe();
  await api.sendMessage({
    chat_id: update.chat.id,
    text: 'Сбрасывай коробки на платформу и довези посылки до нужных этажей.',
    reply_markup: { inline_keyboard: [[{ text: 'Открыть Лифт', url: `https://t.me/${bot.username}?startapp` }]] }
  });
}
