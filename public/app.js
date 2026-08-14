const tg = window.Telegram.WebApp;
tg.expand();

// Game State
let gameState = {
    id: 1, // Default for testing outside telegram
    score: 0,
    level: 1,
    clickPower: 1,
    cps: 0,
    upgrades: {},
    rebirths: 0,
    pvpBuff: 1.0
};

// Next level requirements (Harder scaling)
const getLevelReq = (level) => Math.floor(100 * Math.pow(1.8, level - 1));

// Upgrades Configuration (More upgrades, harder scaling)
const UPGRADES = [
    { id: 'cursor', name: 'Cursor Duplo', desc: '+1 por clique', baseCost: 50, type: 'click', value: 1 },
    { id: 'grandma', name: 'Vovó Fazendeira', desc: '+1 cookie/s', baseCost: 100, type: 'cps', value: 1 },
    { id: 'farm', name: 'Fazenda de Cacau', desc: '+5 cookies/s', baseCost: 1000, type: 'cps', value: 5 },
    { id: 'mine', name: 'Mina de Açúcar', desc: '+20 cookies/s', baseCost: 5000, type: 'cps', value: 20 },
    { id: 'factory', name: 'Fábrica de Biscoitos', desc: '+50 cookies/s', baseCost: 20000, type: 'cps', value: 50 },
    { id: 'bank', name: 'Banco Central', desc: '+150 cookies/s', baseCost: 100000, type: 'cps', value: 150 },
    { id: 'temple', name: 'Templo Divino', desc: '+500 cookies/s', baseCost: 500000, type: 'cps', value: 500 },
    { id: 'wizard', name: 'Torre do Mago', desc: '+2000 cookies/s', baseCost: 2000000, type: 'cps', value: 2000 }
];

// Elements
const scoreEl = document.getElementById('score-display');
const levelEl = document.getElementById('level-display');
const cpsEl = document.getElementById('cps-display');
const progressEl = document.getElementById('level-progress');
const cookieEl = document.getElementById('main-cookie');
const upgradeListEl = document.getElementById('upgrade-list');
const particlesEl = document.getElementById('click-particles');
const rebirthSection = document.getElementById('rebirth-section');
const rebirthBtn = document.getElementById('rebirth-btn');
const rebirthCostEl = document.getElementById('rebirth-cost');
const rebirthCountEl = document.getElementById('rebirth-count');
const rebirthMultEl = document.getElementById('rebirth-mult');

// Initialization
async function init() {
    if (tg.initDataUnsafe?.user?.id) {
        gameState.id = tg.initDataUnsafe.user.id;
    }

    try {
        const res = await fetch(`/api/user/${gameState.id}`);
        const user = await res.json();
        
        gameState.score = user.score || 0;
        gameState.level = user.level || 1;
        gameState.rebirths = user.rebirths || 0;
        gameState.pvpBuff = user.pvp_buff || 1.0;
        
        try {
            gameState.upgrades = JSON.parse(user.upgrades || '{}');
        } catch(e) {
            gameState.upgrades = {};
        }

        recalculateStats();
        updateUI();
        renderUpgrades();
        startAutoClicker();
        startSync();
    } catch (e) {
        console.error("Failed to load user", e);
        // Fallback for local testing if no server
        renderUpgrades();
        startAutoClicker();
    }
}

function recalculateStats() {
    let cp = 1;
    let cps = 0;

    UPGRADES.forEach(u => {
        const count = gameState.upgrades[u.id] || 0;
        if (u.type === 'click') cp += count * u.value;
        if (u.type === 'cps') cps += count * u.value;
    });

    const mult = 1 + (gameState.rebirths * 0.15);
    gameState.clickPower = cp * mult;
    gameState.cps = cps * mult;
}

function getUpgradeCost(upgradeId) {
    const u = UPGRADES.find(x => x.id === upgradeId);
    const count = gameState.upgrades[upgradeId] || 0;
    return Math.floor(u.baseCost * Math.pow(1.25, count)); // Increased from 1.15 to 1.25 for harder difficulty
}

// UI Updates
function updateUI() {
    scoreEl.innerText = Math.floor(gameState.score).toLocaleString();
    levelEl.innerText = gameState.level;
    cpsEl.innerText = gameState.cps;

    // Progress bar
    const prevReq = gameState.level > 1 ? getLevelReq(gameState.level - 1) : 0;
    const nextReq = getLevelReq(gameState.level);
    const range = nextReq - prevReq;
    const progress = gameState.score - prevReq;
    const percent = Math.min(100, Math.max(0, (progress / range) * 100));
    progressEl.style.width = `${percent}%`;
    
    // Evolve cookie image based on level
    if (gameState.level >= 10) cookieEl.src = 'assets/cookie3.png';
    else if (gameState.level >= 5) cookieEl.src = 'assets/cookie2.png';
    else cookieEl.src = 'assets/cookie1.png';

    // Check Level Up
    if (gameState.score >= nextReq) {
        gameState.level++;
        tg.HapticFeedback.notificationOccurred('success');
        updateUI(); // recursive check if leveled up twice
    }

    // Rebirth UI
    const reqCookies = 5000000000 * (gameState.rebirths + 1);
    if (gameState.score >= 100000000 || gameState.rebirths > 0) {
        rebirthSection.style.display = 'flex';
        rebirthCountEl.innerText = gameState.rebirths;
        rebirthMultEl.innerText = (1 + gameState.rebirths * 0.15).toFixed(2) + 'x';
        rebirthCostEl.innerText = (reqCookies / 1000000000).toFixed(1) + 'B';
        
        if (gameState.score >= reqCookies && gameState.rebirths < 30) {
            rebirthBtn.disabled = false;
        } else {
            rebirthBtn.disabled = true;
            if(gameState.rebirths >= 30) rebirthBtn.innerText = "MAX REBIRTH";
        }
    }

    // Update Upgrades Availability
    document.querySelectorAll('.upgrade-item').forEach(item => {
        const cost = parseInt(item.dataset.cost);
        if (gameState.score >= cost) {
            item.classList.remove('disabled');
        } else {
            item.classList.add('disabled');
        }
    });
}

function renderUpgrades() {
    upgradeListEl.innerHTML = '';
    UPGRADES.forEach(u => {
        const cost = getUpgradeCost(u.id);
        const count = gameState.upgrades[u.id] || 0;
        
        const div = document.createElement('div');
        div.className = `upgrade-item ${gameState.score >= cost ? '' : 'disabled'}`;
        div.dataset.id = u.id;
        div.dataset.cost = cost;
        
        div.innerHTML = `
            <div class="upgrade-info">
                <span class="upgrade-name">${u.name} <span style="color:rgba(255,255,255,0.5)">(${count})</span></span>
                <span class="upgrade-desc">${u.desc}</span>
            </div>
            <div class="upgrade-cost">
                🍪 ${cost.toLocaleString()}
            </div>
        `;
        
        div.onclick = () => buyUpgrade(u.id);
        upgradeListEl.appendChild(div);
    });
}

// Interactions
cookieEl.addEventListener('touchstart', (e) => {
    e.preventDefault(); // prevent zoom and scroll
    Array.from(e.changedTouches).forEach(touch => {
        clickCookie(touch.clientX, touch.clientY);
    });
});

cookieEl.addEventListener('mousedown', (e) => {
    clickCookie(e.clientX, e.clientY);
});

function clickCookie(x, y) {
    tg.HapticFeedback.impactOccurred('light');
    
    gameState.score += gameState.clickPower;
    
    // Cookie animation
    cookieEl.style.transform = 'scale(0.95)';
    setTimeout(() => {
        cookieEl.style.transform = 'scale(1)';
    }, 100);

    // Floating text
    createFloatingNumber(x, y, `+${gameState.clickPower}`);
    updateUI();
}

function createFloatingNumber(x, y, text) {
    const el = document.createElement('div');
    el.className = 'floating-number';
    el.innerText = text;
    // Randomize position slightly
    const offset_x = (Math.random() - 0.5) * 40;
    el.style.left = `${x + offset_x}px`;
    el.style.top = `${y - 20}px`;
    
    particlesEl.appendChild(el);
    
    setTimeout(() => {
        el.remove();
    }, 1000);
}

async function doRebirth() {
    const reqCookies = 5000000000 * (gameState.rebirths + 1);
    if (gameState.score >= reqCookies && gameState.rebirths < 30) {
        tg.HapticFeedback.notificationOccurred('success');
        try {
            const res = await fetch('/api/rebirth', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: gameState.id })
            });
            const data = await res.json();
            if (data.success) {
                // Reset local state
                gameState.score = 0;
                gameState.level = 1;
                gameState.upgrades = {};
                gameState.rebirths = data.rebirths;
                gameState.pvpBuff = data.pvpBuff;
                recalculateStats();
                renderUpgrades();
                updateUI();
                tg.showAlert(`Rebirth #${gameState.rebirths} concluído! Seu multiplicador agora é ${(1 + gameState.rebirths*0.15).toFixed(2)}x`);
            } else {
                tg.showAlert('Erro: ' + data.error);
            }
        } catch(e) {
            console.error(e);
        }
    }
}

function buyUpgrade(upgradeId) {
    const cost = getUpgradeCost(upgradeId);
    if (gameState.score >= cost) {
        tg.HapticFeedback.impactOccurred('medium');
        gameState.score -= cost;
        gameState.upgrades[upgradeId] = (gameState.upgrades[upgradeId] || 0) + 1;
        
        recalculateStats();
        renderUpgrades();
        updateUI();
    }
}

// ================= ARENA PvP MULTIPLAYER =================

let battle = null;
let duelPolling = null;

function switchTab(tab) {
    document.getElementById('tab-home').style.display = tab === 'home' ? 'flex' : 'none';
    document.getElementById('tab-upgrades').style.display = tab === 'home' ? 'flex' : 'none';
    document.getElementById('tab-arena').style.display = tab === 'arena' ? 'flex' : 'none';
    
    document.getElementById('nav-home').className = tab === 'home' ? 'active' : '';
    document.getElementById('nav-arena').className = tab === 'arena' ? 'active' : '';

    if(tab === 'arena') loadArena();
}

async function loadArena() {
    const container = document.getElementById('arena-players');
    container.innerHTML = 'Carregando jogadores online...';
    try {
        const res = await fetch('/api/arena');
        const players = await res.json();
        
        container.innerHTML = '';
        if(players.length <= 1) {
            container.innerHTML = '<p style="text-align:center;color:#aaa">Nenhum outro jogador online no momento.</p>';
            return;
        }

        players.forEach(p => {
            if(p.id == gameState.id) return; // don't list self
            
            const div = document.createElement('div');
            div.className = 'arena-card';
            div.innerHTML = `
                <div>
                    <h3 style="margin:0">${p.name}</h3>
                    <small>Nível ${p.level} | Rebirths: ${p.rebirths}</small>
                </div>
                <button onclick='challengePlayer(${p.id})'>Desafiar</button>
            `;
            container.appendChild(div);
        });
    } catch(e) {
        container.innerHTML = 'Erro ao carregar arena.';
    }
}

async function challengePlayer(targetId) {
    tg.HapticFeedback.impactOccurred('medium');
    try {
        const res = await fetch('/api/duel/challenge', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fromId: gameState.id, targetId })
        });
        const data = await res.json();
        if(data.error) tg.showAlert(data.error);
        else {
            // Optimistically show waiting modal
            document.getElementById('waiting-modal').style.display = 'flex';
            document.getElementById('wait-name').innerText = 'Oponente';
            document.getElementById('wait-reject-msg').style.display = 'none';
            document.getElementById('wait-close-btn').style.display = 'none';
        }
    } catch(e) {}
}

async function respondChallenge(accept) {
    document.getElementById('challenge-modal').style.display = 'none';
    let chalId = currentChallengerId;
    if(!chalId) return;
    
    try {
        await fetch('/api/duel/respond', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ myId: gameState.id, challengerId: chalId, accept })
        });
    } catch(e) {}
}

let currentChallengerId = null;

function startDuelPolling() {
    if(duelPolling) return;
    duelPolling = setInterval(async () => {
        if(!gameState.id) return;
        try {
            const res = await fetch(`/api/duel/status/${gameState.id}`);
            const data = await res.json();
            
            // Incoming Challenge (I am Target)
            if (data.incomingChallenge && !battle) {
                currentChallengerId = data.incomingChallenge.id;
                const modal = document.getElementById('challenge-modal');
                if(modal.style.display !== 'flex') {
                    tg.HapticFeedback.notificationOccurred('warning');
                    document.getElementById('chal-name').innerText = data.incomingChallenge.name;
                    modal.style.display = 'flex';
                }
            } else if (!data.incomingChallenge) {
                document.getElementById('challenge-modal').style.display = 'none';
                currentChallengerId = null;
            }

            // Outgoing Challenge (I am Challenger)
            if (data.outgoingChallenge && !battle) {
                document.getElementById('waiting-modal').style.display = 'flex';
                document.getElementById('wait-name').innerText = data.outgoingChallenge.targetName;
                
                if (data.outgoingChallenge.status === 'rejected') {
                    document.getElementById('wait-reject-msg').style.display = 'block';
                    document.getElementById('wait-close-btn').style.display = 'block';
                } else {
                    document.getElementById('wait-reject-msg').style.display = 'none';
                    document.getElementById('wait-close-btn').style.display = 'none';
                }
            } else if (!data.outgoingChallenge) {
                // Keep it open if we're showing a rejection so user can click Close
                if (document.getElementById('wait-reject-msg').style.display === 'none') {
                    document.getElementById('waiting-modal').style.display = 'none';
                }
            }

            // Battle logic
            if (data.battle) {
                document.getElementById('challenge-modal').style.display = 'none';
                document.getElementById('waiting-modal').style.display = 'none';
                syncBattleState(data.battle);
            } else if (battle && !data.battle) {
                document.getElementById('battle-screen').style.display = 'none';
                battle = null;
            }
        } catch(e) {}
    }, 2000);
}

function syncBattleState(serverBat) {
    const isNew = !battle;
    battle = serverBat;
    
    document.getElementById('battle-screen').style.display = 'flex';
    
    const isP1 = battle.p1.id == gameState.id;
    const me = isP1 ? battle.p1 : battle.p2;
    const enemy = isP1 ? battle.p2 : battle.p1;
    const myTurn = battle.turn == me.id;

    document.getElementById('bat-enemy-name').innerText = enemy.name;
    
    document.getElementById('bat-my-hp').innerText = me.hp;
    document.getElementById('bat-my-cookies').innerText = Math.floor(me.cookies);
    document.getElementById('bat-my-cps').innerText = me.cps.toFixed(1);
    document.getElementById('bat-my-troops').innerText = `${me.t.guerreiro}G | ${me.t.arqueiro}A | ${me.t.mago}M`;

    document.getElementById('bat-enemy-hp').innerText = enemy.hp;
    document.getElementById('bat-enemy-cookies').innerText = Math.floor(enemy.cookies);
    document.getElementById('bat-enemy-cps').innerText = enemy.cps.toFixed(1);
    document.getElementById('bat-enemy-troops').innerText = `${enemy.t.guerreiro}G | ${enemy.t.arqueiro}A | ${enemy.t.mago}M`;

    // Render Logs
    const logEl = document.getElementById('battle-logs');
    logEl.innerHTML = battle.logs.map(l => `> ${l}`).join('<br>');
    logEl.scrollTop = logEl.scrollHeight;

    // Buttons UI
    const btns = document.querySelectorAll('.bat-btn');
    btns.forEach(b => b.disabled = !myTurn);

    if (battle.winner) {
        btns.forEach(b => b.disabled = true);
        if(isNew) { // just received the win/loss state
            setTimeout(() => {
                document.getElementById('battle-screen').style.display = 'none';
                battle = null;
                updateUI(); // refresh local score in case of prize
            }, 4000);
        }
    }
}

async function sendBattleAction(action, type) {
    if(!battle || battle.turn != gameState.id) return;
    try {
        await fetch('/api/duel/action', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ myId: gameState.id, action, type })
        });
        // Optimistic UI could be added here, but relying on next poll is safer
    } catch(e){}
}

function buyTroop(type) { sendBattleAction('buy', type); }
function battleHeal() { sendBattleAction('heal'); }
function battleAttack() { sendBattleAction('attack'); }

// Game Loops
function startAutoClicker() {
    setInterval(() => {
        if (gameState.cps > 0) {
            gameState.score += gameState.cps / 10;
            updateUI();
        }
    }, 100);

    // Sync loop
    setInterval(() => {
        if (gameState.id) {
            fetch('/api/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    id: gameState.id,
                    score: gameState.score,
                    level: gameState.level,
                    upgrades: JSON.stringify(gameState.upgrades)
                })
            });
        }
    }, 5000);
}

// Start
init();
