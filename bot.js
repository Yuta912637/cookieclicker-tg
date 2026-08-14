const { Bot, InlineKeyboard } = require('grammy');
require('dotenv').config();
const db = require('./db');

const bot = new Bot(process.env.BOT_TOKEN);
const ADMIN_ID = Number(process.env.ADMIN_ID);
const WEBAPP_URL = (process.env.WEBAPP_URL || 'https://yutaclicker.local').trim(); // Ensure no newlines

// Middleware to log/register users
bot.use(async (ctx, next) => {
    if (ctx.from) {
        await db.createUser(ctx.from.id, ctx.from.username || ctx.from.first_name);
    }
    await next();
});

bot.command('start', async (ctx) => {
    const keyboard = new InlineKeyboard().webApp('Jogar YutaClicker 🍪', WEBAPP_URL);
    await ctx.reply(`Bem-vindo ao YutaClicker! 🍪\\nClique no botão abaixo para começar a jogar.`, {
        reply_markup: keyboard
    });
});

bot.command('ping', async (ctx) => {
    const start = Date.now();
    const msg = await ctx.reply('Pong! 🏓');
    const diff = Date.now() - start;
    await ctx.api.editMessageText(ctx.chat.id, msg.message_id, `Pong! 🏓\\nLatência: ${diff}ms`);
});

bot.command('ranking', async (ctx) => {
    const topUsers = await db.getTopUsers(10);
    if (topUsers.length === 0) {
        return ctx.reply('Nenhum jogador no ranking ainda.');
    }
    
    let text = '🏆 *Top 10 Jogadores* 🏆\\n\\n';
    topUsers.forEach((u, i) => {
        text += `${i + 1}. ${u.username || 'Desconhecido'} - Nível ${u.level} (${u.score} Cookies)\\n`;
    });
    
    await ctx.reply(text, { parse_mode: 'Markdown' });
});

bot.command('admin', async (ctx) => {
    if (ctx.from.id !== ADMIN_ID) {
        return ctx.reply('⛔ Apenas o administrador pode usar este comando.');
    }
    
    const users = await db.getAllUsers();
    
    const text = `👨‍💻 *Menu Admin*\\n\\n👥 Total de usuários: ${users.length}\\n\\nPara enviar uma mensagem global, use:\\n/broadcast <sua mensagem>`;
    await ctx.reply(text, { parse_mode: 'Markdown' });
});

bot.command('broadcast', async (ctx) => {
    if (ctx.from.id !== ADMIN_ID) return;
    
    const message = ctx.message.text.split('/broadcast ')[1];
    if (!message) {
        return ctx.reply('Por favor, forneça uma mensagem. Exemplo: /broadcast Novidade!');
    }
    
    const users = await db.getAllUsers();
    let sent = 0;
    
    await ctx.reply(`Iniciando envio para ${users.length} usuários...`);
    
    for (const user of users) {
        try {
            await bot.api.sendMessage(user.id, `📢 *Novidade do YutaClicker!*\\n\\n${message}`, { parse_mode: 'Markdown' });
            sent++;
        } catch (e) {
            // User might have blocked the bot
        }
    }
    
    await ctx.reply(`✅ Mensagem enviada para ${sent} usuários.`);
});

// ---- DUEL SYSTEM ----
const duels = new Map();

const UPGRADES_DB = [
    { id: 'grandma', type: 'cps', value: 1 },
    { id: 'farm', type: 'cps', value: 5 },
    { id: 'mine', type: 'cps', value: 20 },
    { id: 'factory', type: 'cps', value: 50 },
    { id: 'bank', type: 'cps', value: 150 },
    { id: 'temple', type: 'cps', value: 500 },
    { id: 'wizard', type: 'cps', value: 2000 }
];

function getCps(upgradesStr) {
    let cps = 0; // Default base cps is 0
    try {
        const upg = JSON.parse(upgradesStr || '{}');
        for (const u of UPGRADES_DB) {
            if (upg[u.id]) cps += upg[u.id] * u.value;
        }
    } catch(e){}
    return cps || 1; // Minimum 1 CPS so game doesn't stall completely for new players
}

bot.command('duelo', async (ctx) => {
    if (!ctx.message.reply_to_message) {
        return ctx.reply('⚠️ Para duelar, responda a uma mensagem do jogador que deseja desafiar com o comando /duelo');
    }
    
    const challenger = ctx.from;
    const opponent = ctx.message.reply_to_message.from;
    
    if (challenger.id === opponent.id) return ctx.reply('⚠️ Você não pode duelar consigo mesmo!');
    if (opponent.is_bot) return ctx.reply('⚠️ Você não pode duelar com bots!');
    
    const cUser = await db.getUser(challenger.id);
    const oUser = await db.getUser(opponent.id);
    
    if (!cUser || !oUser) {
        return ctx.reply(`❌ Um dos jogadores ainda não criou conta no jogo (use /start)!`);
    }

    const duelId = `${challenger.id}_${opponent.id}_${Date.now()}`;
    
    const kb = new InlineKeyboard().text('⚔️ Aceitar Duelo', `accept_${duelId}`);
    
    duels.set(duelId, {
        status: 'pending',
        challenger: { 
            id: challenger.id, name: challenger.first_name, hp: 100, cookies: 0, cps: getCps(cUser.upgrades) * (cUser.pvp_buff || 1.0),
            troops: { guerreiro: 0, arqueiro: 0, mago: 0 },
            mainScore: cUser.score, level: cUser.level, upgrades: cUser.upgrades
        },
        opponent: { 
            id: opponent.id, name: opponent.first_name, hp: 100, cookies: 0, cps: getCps(oUser.upgrades) * (oUser.pvp_buff || 1.0),
            troops: { guerreiro: 0, arqueiro: 0, mago: 0 },
            mainScore: oUser.score, level: oUser.level, upgrades: oUser.upgrades
        }
    });

    await ctx.reply(`⚔️ *Desafio de Duelo!* ⚔️\n\n[${challenger.first_name}](tg://user?id=${challenger.id}) desafiou [${opponent.first_name}](tg://user?id=${opponent.id})!\n\nAs regras:\n- Vocês começam com 0 Cookies de Batalha.\n- A cada turno você ganha Cookies igual ao seu CPS no jogo principal.\n- Use os Cookies para invocar tropas e destruir o oponente!`, { parse_mode: 'Markdown', reply_markup: kb });
});

bot.on('callback_query:data', async (ctx) => {
    const data = ctx.callbackQuery.data;
    const [action, duelId] = data.split('_');
    const duel = duels.get(duelId);
    
    if (!duel) {
        return ctx.answerCallbackQuery({ text: '❌ Este duelo já expirou ou terminou.', show_alert: true });
    }

    if (action === 'accept') {
        if (ctx.from.id !== duel.opponent.id) {
            return ctx.answerCallbackQuery({ text: '❌ Você não é o oponente deste duelo!', show_alert: true });
        }
        duel.status = 'active';
        duel.turn = duel.challenger.id; // Challenger starts
        // Give first turn CPS
        duel.challenger.cookies += duel.challenger.cps;
        
        await ctx.answerCallbackQuery('Duelo Aceito!');
        await renderDuel(ctx, duelId);
    } else {
        // Active battle actions
        if (duel.status !== 'active') return ctx.answerCallbackQuery('O duelo não está ativo.');
        if (ctx.from.id !== duel.turn) return ctx.answerCallbackQuery('❌ Não é o seu turno!');

        const pActive = duel.turn === duel.challenger.id ? duel.challenger : duel.opponent;
        const pTarget = duel.turn === duel.challenger.id ? duel.opponent : duel.challenger;

        if (action === 'buy') {
            const unit = data.split('_')[2];
            let cost = 0;
            if (unit === 'guerreiro') cost = 50;
            if (unit === 'arqueiro') cost = 80;
            if (unit === 'mago') cost = 200;

            if (pActive.cookies < cost) return ctx.answerCallbackQuery('❌ Cookies insuficientes!');
            
            pActive.cookies -= cost;
            pActive.troops[unit]++;
            await ctx.answerCallbackQuery(`✅ ${unit.toUpperCase()} invocado!`);
            await renderDuel(ctx, duelId);

        } else if (action === 'heal') {
            if (pActive.cookies < 20) return ctx.answerCallbackQuery('❌ Cookies insuficientes para curar!');
            pActive.cookies -= 20;
            pActive.hp += 10;
            await ctx.answerCallbackQuery('✅ Curou 10 HP!');
            await renderDuel(ctx, duelId);

        } else if (action === 'attack') {
            // Calculate damage
            let damage = 5; // Base attack is 5
            damage += pActive.troops.guerreiro * 10;
            damage += pActive.troops.arqueiro * 25;
            damage += pActive.troops.mago * 60;

            pTarget.hp -= damage;
            await ctx.answerCallbackQuery(`⚔️ Atacou causando ${damage} de dano!`);

            if (pTarget.hp <= 0) {
                // End game
                const prize = Math.floor(pTarget.mainScore * 0.05); // steal 5% of loser's cookies
                await db.updateScore(pActive.id, pActive.mainScore + prize, pActive.level, pActive.upgrades);
                await db.updateScore(pTarget.id, Math.max(0, pTarget.mainScore - prize), pTarget.level, pTarget.upgrades);
                
                await ctx.editMessageText(`🏁 *Duelo Finalizado!* 🏁\n\n🏆 Vencedor: [${pActive.name}](tg://user?id=${pActive.id})\n💀 Perdedor: [${pTarget.name}](tg://user?id=${pTarget.id})\n\nO vencedor roubou *${prize}* cookies reais do perdedor!`, { parse_mode: 'Markdown' });
                duels.delete(duelId);
            } else {
                // Pass turn
                duel.turn = pTarget.id;
                pTarget.cookies += pTarget.cps; // target gains cookies on start of their turn
                await renderDuel(ctx, duelId);
            }
        }
    }
});

async function renderDuel(ctx, duelId) {
    const duel = duels.get(duelId);
    if(!duel) return;

    const p1 = duel.challenger;
    const p2 = duel.opponent;
    const isP1Turn = duel.turn === p1.id;
    const pActive = isP1Turn ? p1 : p2;

    const text = `⚔️ *DUELO ATIVO* ⚔️\n\n`
    + `🔴 [${p1.name}](tg://user?id=${p1.id}) ${isP1Turn ? '👈 (SUA VEZ)' : ''}\n`
    + `❤️ HP: ${p1.hp}\n`
    + `🍪 Cookies de Batalha: ${p1.cookies} (+${p1.cps}/turno)\n`
    + `🗡 Exército: ${p1.troops.guerreiro} Guerreiros | ${p1.troops.arqueiro} Arqueiros | ${p1.troops.mago} Magos\n\n`
    + `🔵 [${p2.name}](tg://user?id=${p2.id}) ${!isP1Turn ? '👈 (SUA VEZ)' : ''}\n`
    + `❤️ HP: ${p2.hp}\n`
    + `🍪 Cookies de Batalha: ${p2.cookies} (+${p2.cps}/turno)\n`
    + `🗡 Exército: ${p2.troops.guerreiro} Guerreiros | ${p2.troops.arqueiro} Arqueiros | ${p2.troops.mago} Magos\n\n`
    + `⚠️ É a vez de *${pActive.name}*!\nEle tem ${pActive.cookies} 🍪 para gastar antes de atacar.`;

    const kb = new InlineKeyboard()
        .text(`🗡 Atacar e Passar Turno`, `attack_${duelId}`).row()
        .text(`🛒 Guerreiro (50🍪)`, `buy_guerreiro_${duelId}`)
        .text(`🛒 Arqueiro (80🍪)`, `buy_arqueiro_${duelId}`).row()
        .text(`🛒 Mago (200🍪)`, `buy_mago_${duelId}`)
        .text(`💖 Curar 10 HP (20🍪)`, `heal_${duelId}`);

    await ctx.editMessageText(text, { parse_mode: 'Markdown', reply_markup: kb });
}

// Expose a function to send notifications (like level up)
bot.sendNotification = async (userId, message) => {
    try {
        await bot.api.sendMessage(userId, message, { parse_mode: 'Markdown' });
    } catch (e) {
        console.error('Failed to send notification to', userId, e);
    }
};

bot.catch((err) => {
    const ctx = err.ctx;
    console.error(`Error while handling update ${ctx.update.update_id}:`);
    const e = err.error;
    console.error(e);
});

module.exports = bot;
