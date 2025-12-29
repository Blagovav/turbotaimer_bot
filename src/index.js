import { Telegraf } from "telegraf";
import Anthropic from "@anthropic-ai/sdk";
import dotenv from "dotenv";

dotenv.config();

const bot = new Telegraf(process.env.TELEGRAM_BOT_TOKEN);
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const chatContexts = new Map();
const MAX_CONTEXT_MESSAGES = 10;

const SYSTEM_PROMPT =
  process.env.SYSTEM_PROMPT ||
  `Ты полезный AI-ассистент в телеграм группе про автомобили.
Отвечай на вопросы дружелюбно, информативно и по делу.
Если вопрос связан с автомобилями, техникой, обслуживанием или ремонтом - используй свои знания для помощи.
Отвечай на том языке, на котором задан вопрос.`;

function getChatContext(chatId) {
  if (!chatContexts.has(chatId)) {
    chatContexts.set(chatId, []);
  }
  return chatContexts.get(chatId);
}

function addToContext(chatId, role, content) {
  const context = getChatContext(chatId);
  context.push({ role, content });
  if (context.length > MAX_CONTEXT_MESSAGES) {
    context.shift();
  }
}

function clearContext(chatId) {
  chatContexts.set(chatId, []);
}

async function askClaude(chatId, userMessage) {
  try {
    addToContext(chatId, "user", userMessage);
    const context = getChatContext(chatId);

    const response = await anthropic.messages.create({
      model: process.env.CLAUDE_MODEL || "claude-3-5-sonnet-20241022",
      max_tokens: parseInt(process.env.MAX_TOKENS) || 1024,
      system: SYSTEM_PROMPT,
      messages: context,
    });

    const assistantMessage = response.content[0].text;
    addToContext(chatId, "assistant", assistantMessage);
    return assistantMessage;
  } catch (error) {
    console.error("Ошибка при обращении к Claude API:", error);
    throw error;
  }
}

function shouldRespondInGroup(ctx) {
  const message = ctx.message;
  if (message.text?.startsWith("/")) return true;
  if (message.text?.includes(`@${ctx.botInfo.username}`)) return true;
  if (message.reply_to_message?.from?.id === ctx.botInfo.id) return true;
  return false;
}

async function handleMessage(ctx) {
  try {
    const chatId = ctx.chat.id;
    const chatType = ctx.chat.type;
    let messageText = ctx.message.text;

    if (chatType === "group" || chatType === "supergroup") {
      if (!shouldRespondInGroup(ctx)) return;
      messageText = messageText.replace(`@${ctx.botInfo.username}`, "").trim();
    }

    if (messageText.startsWith("/ask")) {
      messageText = messageText.replace("/ask", "").trim();
    }

    if (!messageText) {
      await ctx.reply(
        "Напиши свой вопрос после команды /ask или просто упомяни меня в группе"
      );
      return;
    }

    await ctx.sendChatAction("typing");
    const response = await askClaude(chatId, messageText);
    await ctx.reply(response, {
      reply_to_message_id: ctx.message.message_id,
    });
  } catch (error) {
    console.error("Ошибка при обработке сообщения:", error);
    await ctx.reply(
      "Извините, произошла ошибка при обработке вашего запроса. Попробуйте позже."
    );
  }
}

bot.command("start", async (ctx) => {
  const welcomeMessage = `👋 Привет! Я AI-бот на базе Claude.

🔹 В личных сообщениях просто пиши мне свои вопросы
🔹 В группе упомяни меня @${ctx.botInfo.username} или используй /ask
🔹 Используй /clear чтобы очистить контекст беседы
🔹 Используй /help для справки

Задавай любые вопросы, особенно про автомобили! 🚗`;
  await ctx.reply(welcomeMessage);
});

bot.command("help", async (ctx) => {
  const helpMessage = `📖 Доступные команды:

/start - Начать работу с ботом
/help - Показать эту справку
/ask [вопрос] - Задать вопрос
/clear - Очистить контекст беседы

💡 Как использовать:
• В личке: просто пиши свои вопросы
• В группе: упомяни @${ctx.botInfo.username} или используй /ask
• Бот помнит контекст последних ${MAX_CONTEXT_MESSAGES} сообщений

🚗 Специализация: автомобили, техника, обслуживание`;
  await ctx.reply(helpMessage);
});

bot.command("clear", async (ctx) => {
  const chatId = ctx.chat.id;
  clearContext(chatId);
  await ctx.reply("✅ Контекст беседы очищен");
});

bot.command("ask", handleMessage);
bot.on("text", handleMessage);

bot.catch((err, ctx) => {
  console.error("Ошибка в боте:", err);
  ctx.reply("Произошла непредвиденная ошибка. Попробуйте позже.");
});

bot
  .launch()
  .then(() => {
    console.log("🤖 Бот запущен!");
    console.log(
      `📝 Модель: ${process.env.CLAUDE_MODEL || "claude-3-5-sonnet-20241022"}`
    );
    console.log(`💬 Максимум токенов: ${process.env.MAX_TOKENS || 1024}`);
  })
  .catch((error) => {
    console.error("Ошибка при запуске бота:", error);
    process.exit(1);
  });

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
