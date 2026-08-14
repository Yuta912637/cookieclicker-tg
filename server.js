const Fastify = require('fastify');
const path = require('path');
const db = require('./db');
const bot = require('./bot');

const fastify = Fastify({
    logger: true
});

fastify.register(require('@fastify/cors'), { 
    origin: '*'
});

fastify.register(require('@fastify/static'), {
    root: path.join(__dirname, 'public'),
    prefix: '/', 
});

fastify.get('/api/user/:id', async (request, reply) => {
    const { id } = request.params;
    let user = await db.getUser(id);
    if (!user) {
        await db.createUser(id, 'Player' + id);
        user = await db.getUser(id);
    }
    return user;
});

// --- In Memory State for PvP (Lightweight) ---
const onlineUsers = new Map(); // id -> { id, name, level, rebirths, pvpBuff, score, upgrades, last_seen }
const activeChallenges = new Map(); // challengerId -> { challenger, targetId, targetName, status, time }
const battles = new Map(); // battleId -> state

fastify.post('/api/sync', async (request, reply) => {
    const { id, score, level, upgrades } = request.body;
    let prevUser = await db.getUser(id);
    
    if (!prevUser) {
        // Fallback: create user if they somehow opened the Mini App without talking to the bot
        // We don't have their name, so we use 'Player' + id
        await db.createUser(id, 'Jogador_' + String(id).slice(-4));
        prevUser = await db.getUser(id);
    }

    await db.updateScore(id, score, level, upgrades);
    
    // Level Up notification logic
    if (prevUser && prevUser.level < level) {
        let pvpBuff = prevUser.pvp_buff || 1.0;
        let msg = `🎉 Parabéns! Você chegou ao *Nível ${level}*!\n\nAgora você está mais forte no Cookie Clicker!`;
        setTimeout(() => {
            bot.api.sendMessage(id, msg, { parse_mode: 'Markdown' }).catch(()=>{});
        }, 0);
    }
    
    // Update online presence
    const user = await db.getUser(id);
    if (user) {
        onlineUsers.set(String(id), {
            id: user.id, name: user.username, level: user.level, 
            rebirths: user.rebirths || 0, pvpBuff: user.pvp_buff || 1.0, 
            score: user.score, upgrades: user.upgrades, last_seen: Date.now()
        });
    }

    return { success: true };
});

fastify.post('/api/rebirth', async (request, reply) => {
    const { id } = request.body;
    const user = await db.getUser(id);
    if (!user) return { success: false, error: 'User not found' };

    const nextRebirth = user.rebirths + 1;
    if (nextRebirth > 30) return { success: false, error: 'Max rebirths reached' };

    const reqCookies = 5000000000 * nextRebirth;
    if (user.score < reqCookies) return { success: false, error: 'Not enough cookies' };

    let pvpBuff = user.pvp_buff || 1.0;
    let achievement = null;

    if (nextRebirth === 10) {
        const first10 = await db.getGlobalFlag('first_10');
        if (!first10) {
            await db.setGlobalFlag('first_10', user.username);
            pvpBuff = 1.5;
            achievement = 'primeiro a alcançar 10 Rebirths (Ganha 1.5x no PvP)';
        }
    } else if (nextRebirth === 30) {
        const first30 = await db.getGlobalFlag('first_30');
        if (!first30) {
            await db.setGlobalFlag('first_30', user.username);
            pvpBuff = 3.0;
            achievement = 'primeiro a alcançar 30 Rebirths (Ganha 3x no PvP)';
        }
    }

    await db.doRebirth(id, nextRebirth, pvpBuff);
    
    const users = await db.getAllUsers();
    let msg = `🔥 *REBIRTH ÉPICO!* 🔥\n\nO jogador *${user.username}* acaba de realizar o seu Rebirth de número *${nextRebirth}*!`;
    if (achievement) {
        msg += `\n\n🌟 E ele foi o *${achievement}*!`;
    }
    setTimeout(async () => {
        for (const u of users) {
            try { await bot.api.sendMessage(u.id, msg, { parse_mode: 'Markdown' }); } catch(e) {}
        }
    }, 0);

    return { success: true, rebirths: nextRebirth, pvpBuff };
});

fastify.get('/api/arena', async (request, reply) => {
    const now = Date.now();
    const active = [];
    for (const [uid, data] of onlineUsers.entries()) {
        if (now - data.last_seen < 15000) active.push(data); // online in last 15s
        else onlineUsers.delete(uid); // cleanup
    }
    return active;
});

// PvP Duel Endpoints
fastify.post('/api/duel/challenge', async (req, rep) => {
    const { fromId, targetId } = req.body;
    
    // Rate limit check
    const existing = activeChallenges.get(String(fromId));
    if (existing && existing.status !== 'rejected') return { error: 'Você já tem um desafio pendente.' };
    
    const fromUser = onlineUsers.get(String(fromId));
    const targetUser = onlineUsers.get(String(targetId));
    if(!fromUser) return { error: 'Você não está online.' };
    if(!targetUser) return { error: 'Oponente não está online.' };

    activeChallenges.set(String(fromId), { 
        challenger: fromUser, 
        targetId: String(targetId),
        targetName: targetUser.name,
        status: 'pending',
        time: Date.now() 
    });
    
    return { success: true };
});

fastify.post('/api/duel/respond', async (req, rep) => {
    const { myId, challengerId, accept } = req.body;
    const chal = activeChallenges.get(String(challengerId));
    
    if (!chal || chal.targetId !== String(myId)) return { error: 'Nenhum desafio pendente.' };
    
    if (accept) {
        activeChallenges.delete(String(challengerId));
        
        const me = onlineUsers.get(String(myId));
        const p1 = chal.challenger;
        const p2 = me;
        if(!me) return { error: 'Você não está mais online.' };

        // Calculate CPS
        const getCps = (u) => {
            let cps = 0;
            try {
                const upg = JSON.parse(u.upgrades || '{}');
                const UPGRADES_DB = [{ id: 'grandma', val: 1 }, { id: 'farm', val: 5 }, { id: 'mine', val: 20 }, { id: 'factory', val: 50 }, { id: 'bank', val: 150 }, { id: 'temple', val: 500 }, { id: 'wizard', val: 2000 }];
                UPGRADES_DB.forEach(udb => { if(upg[udb.id]) cps += upg[udb.id] * udb.val; });
            } catch(e){}
            return (cps || 1) * (u.pvpBuff || 1.0);
        };

        const battleId = p1.id + '_' + p2.id;
        battles.set(battleId, {
            id: battleId,
            turn: p1.id,
            logs: [`Batalha iniciada! Vez de ${p1.name}.`],
            p1: { id: p1.id, name: p1.name, hp: 100, cookies: getCps(p1), cps: getCps(p1), score: p1.score, t: {guerreiro:0, arqueiro:0, mago:0} },
            p2: { id: p2.id, name: p2.name, hp: 100, cookies: 0, cps: getCps(p2), score: p2.score, t: {guerreiro:0, arqueiro:0, mago:0} }
        });
        
        // Link users to battle
        onlineUsers.get(String(p1.id)).battleId = battleId;
        onlineUsers.get(String(p2.id)).battleId = battleId;
        return { success: true, battleId };
    } else {
        chal.status = 'rejected';
        return { success: true, rejected: true };
    }
});

fastify.post('/api/duel/action', async (req, rep) => {
    const { myId, action, type } = req.body;
    const user = onlineUsers.get(String(myId));
    if(!user || !user.battleId) return { error: 'Não está em batalha' };
    
    const bat = battles.get(user.battleId);
    if(!bat) return { error: 'Batalha expirou' };
    
    if (bat.turn !== myId) return { error: 'Não é seu turno' };
    
    const isP1 = bat.p1.id === myId;
    const me = isP1 ? bat.p1 : bat.p2;
    const enemy = isP1 ? bat.p2 : bat.p1;

    if (action === 'buy') {
        const costs = { guerreiro: 50, arqueiro: 80, mago: 200 };
        if (me.cookies >= costs[type]) {
            me.cookies -= costs[type];
            me.t[type]++;
            bat.logs.push(`${me.name} invocou ${type}!`);
        }
    } else if (action === 'heal') {
        if (me.cookies >= 20) {
            me.cookies -= 20;
            me.hp += 10;
            bat.logs.push(`${me.name} curou 10 HP.`);
        }
    } else if (action === 'attack') {
        let dmg = 5 + (me.t.guerreiro*10) + (me.t.arqueiro*25) + (me.t.mago*60);
        enemy.hp -= dmg;
        bat.logs.push(`🗡 ${me.name} atacou causando ${dmg} dano!`);
        
        if (enemy.hp <= 0) {
            bat.winner = me.id;
            bat.logs.push(`🏆 ${me.name} VENCEU!`);
            
            // Give prize
            const prize = Math.floor(enemy.score * 0.05);
            if (prize > 0) {
                // Update DB async
                db.getUser(me.id).then(uMe => {
                    db.updateScore(me.id, uMe.score + prize, uMe.level, uMe.upgrades);
                });
                db.getUser(enemy.id).then(uEn => {
                    db.updateScore(enemy.id, Math.max(0, uEn.score - prize), uEn.level, uEn.upgrades);
                });
                bat.logs.push(`${me.name} roubou ${prize} cookies.`);
            }
        } else {
            bat.turn = enemy.id;
            enemy.cookies += enemy.cps;
            bat.logs.push(`Vez de ${enemy.name} (+${enemy.cps.toFixed(1)}🍪).`);
        }
    }
    
    return { success: true, battle: bat };
});

fastify.get('/api/duel/status/:id', async (req, rep) => {
    const { id } = req.params;
    const user = onlineUsers.get(String(id));
    
    // Check for battle
    if (user && user.battleId) {
        const bat = battles.get(user.battleId);
        if (bat) {
            if (bat.winner) {
                user.battleId = null; // Clear flag
            }
            return { battle: bat };
        }
    }
    
    // Check incoming challenge (if I am the target)
    let incomingChallenge = null;
    for (const [cId, chal] of activeChallenges.entries()) {
        if (chal.targetId === String(id) && chal.status === 'pending') {
            incomingChallenge = { id: cId, name: chal.challenger.name };
            break;
        }
    }
    
    // Check outgoing challenge (if I am the challenger)
    let outgoingChallenge = activeChallenges.get(String(id));
    if (outgoingChallenge && outgoingChallenge.status === 'rejected') {
        activeChallenges.delete(String(id)); // Client will see it was rejected once, then it's cleared
    }

    return { incomingChallenge, outgoingChallenge };
});

module.exports = fastify;
