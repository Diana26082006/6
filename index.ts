import { Bot, Context, session, Keyboard } from "grammy";
import { conversations, createConversation, Conversation } from "@grammyjs/conversations";
import { GoogleGenerativeAI } from "@google/generative-ai";
import "dotenv/config";
import * as fs from "fs";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

type MyContext = Context & any;
type MyConversation = Conversation<MyContext>;

const DB_FILE = "./guild_database.json";

function loadData() {
    try {
        if (fs.existsSync(DB_FILE)) {
            const data = fs.readFileSync(DB_FILE, "utf-8");
            return data ? JSON.parse(data) : {};
        }
    } catch (e) { console.log("Архів порожній..."); }
    return {};
}

function saveData(data: any) {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

let guildArchives = loadData();

// --- ОНОВЛЕНЕ МЕНЮ (Додано Пошук) ---
const guildMenu = new Keyboard()
    .text("➕ Add magic").text("📊 Status").row()
    .text("🔍 Search Mage").text("⚙️ Set profile")
    .resized();

// --- AI АНАЛІЗ ---
async function analyzeMagicWithAI(query: string, retries = 1): Promise<any> {
    try {
        const prompt = `Ти магічний консультант Fairy Tail. Проаналізуй: "${query}". Поверни JSON: {"ability": "назва", "mana_points": число}. Мова: українська.`;
        const result = await model.generateContent(prompt);
        const text = result.response.text().replace(/```json|```/g, "").trim();
        return JSON.parse(text);
    } catch (error) {
        if (retries > 0) return analyzeMagicWithAI(query, retries - 1);
        throw error;
    }
}

// --- CONVERSATIONS ---

// 1. Пошук мага (Твій старий функціонал, адаптований)
async function searchMage(conversation: MyConversation, ctx: MyContext) {
    await ctx.reply("🔍 Введіть ім'я мага для пошуку в архівах:");
    const { message } = await conversation.waitFor("message:text");
    const name = message.text.toLowerCase();

    // Шукаємо в базі за ім'ям
    const foundId = Object.keys(guildArchives).find(id => 
        guildArchives[id].profile?.name?.toLowerCase() === name
    );

    if (foundId) {
        const mage = guildArchives[foundId].profile;
        await ctx.reply(
            `📖 Знайдено в архівах:\n\n` +
            `👤 Ім'я: ${mage.name}\n` +
            `✨ Магія: ${mage.activity}\n` +
            `🎂 Вік: ${mage.age}\n` +
            `⚖️ Вага: ${mage.weight} кг`
        );
    } else {
        await ctx.reply("📭 Такого мага немає в реєстрах. Можливо, він на завданні?");
    }
}

// 2. Реєстрація (Set Profile)
async function setProfileWizard(conversation: MyConversation, ctx: MyContext) {
    const userId = ctx.from?.id.toString();
    const profile: any = {};

    await ctx.reply("🧙‍♂️ Як звати вашого мага?");
    const nameMsg = await conversation.waitFor("message:text");
    profile.name = nameMsg.message.text;

    while (true) {
        await ctx.reply("📜 Вік (10–100):");
        const { message } = await conversation.waitFor("message:text");
        const age = parseInt(message.text);
        if (age >= 10 && age <= 100) { profile.age = age; break; }
        await ctx.reply("❌ Введіть число від 10 до 100.");
    }

    while (true) {
        await ctx.reply("📏 Зріст (100–250):");
        const { message } = await conversation.waitFor("message:text");
        const height = parseInt(message.text);
        if (height >= 100 && height <= 250) { profile.height = height; break; }
        await ctx.reply("❌ Введіть число від 100 до 250.");
    }

    while (true) {
        await ctx.reply("⚖️ Вага (30–300):");
        const { message } = await conversation.waitFor("message:text");
        const weight = parseInt(message.text);
        if (weight >= 30 && weight <= 300) { profile.weight = weight; break; }
        await ctx.reply("❌ Введіть число від 30 до 300.");
    }

    await ctx.reply("👤 Стать:");
    profile.gender = (await conversation.waitFor("message:text")).message.text;

    await ctx.reply("🔥 Тип магії:");
    profile.activity = (await conversation.waitFor("message:text")).message.text;

    guildArchives[userId!] = { ...guildArchives[userId!], profile };
    saveData(guildArchives);
    await ctx.reply("✅ Мага зареєстровано!", { reply_markup: guildMenu });
}

async function addMagicEnergy(conversation: MyConversation, ctx: MyContext) {
    try {
        await ctx.reply("🔮 Що ви чаклували?");
        const { message } = await conversation.waitFor("message:text");
        await ctx.reply("✨ Аналізую...");
        const result = await analyzeMagicWithAI(message.text);

        const userId = ctx.from?.id.toString();
        if (!guildArchives[userId!].history) guildArchives[userId!].history = [];
        guildArchives[userId!].history.push({ ...result, date: new Date().toISOString() });

        saveData(guildArchives);
        await ctx.reply(`⚡️ +${result.mana_points} MP до сили!`, { reply_markup: guildMenu });
    } catch (e) { await ctx.reply("⚠️ Помилка ефіру."); }
}

// --- БОТ ---
const bot = new Bot<MyContext>(process.env.BOT_TOKEN || "");
bot.use(session({ initial: () => ({}) }));
bot.use(conversations());
bot.use(createConversation(setProfileWizard));
bot.use(createConversation(addMagicEnergy));
bot.use(createConversation(searchMage));

bot.command("start", (ctx) => ctx.reply("✨ Ласкаво просимо, магу!", { reply_markup: guildMenu }));

bot.hears("➕ Add magic", (ctx) => ctx.conversation.enter("addMagicEnergy"));
bot.hears("⚙️ Set profile", (ctx) => ctx.conversation.enter("setProfileWizard"));
bot.hears("🔍 Search Mage", (ctx) => ctx.conversation.enter("searchMage"));

bot.hears("📊 Status", async (ctx) => {
    const userId = ctx.from?.id.toString();
    const data = guildArchives[userId!];
    if (!data?.profile) return ctx.reply("Спочатку заповни профіль!");
    
    const mana = data.history?.reduce((s: any, i: any) => s + i.mana_points, 0) || 0;
    await ctx.reply(`👤 ${data.profile.name}\n⚡️ Мана: ${mana} MP`);
});

bot.catch((err) => err.ctx.reply("❌ Помилка. Спробуй ще раз."));
bot.start();