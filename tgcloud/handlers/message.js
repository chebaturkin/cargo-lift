import { api } from 'sdk';

export default async function message(update) {
  if (update.chat?.type !== 'private' || !/^\/start(?:@\w+)?(?:\s|$)/.test(update.text ?? '')) return;
  const bot = await api.getMe();
  await api.sendMessage({
    chat_id: update.chat.id,
    text: 'Тапни, чтобы сбросить коробку. Уравновесь груз, чтобы посылки доехали до нужных этажей.',
    reply_markup: { inline_keyboard: [[{ text: 'Играть в Drop Duty', url: `https://t.me/${bot.username}?startapp` }]] }
  });
}
