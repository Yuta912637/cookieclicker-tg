const fetch = require('node-fetch');
const db = require('./db');

async function run() {
  const p1 = 1;
  const p2 = 2;

  // Mock users in DB
  await db.createUser(p1, 'Player 1');
  await db.createUser(p2, 'Player 2');

  // Sync P1
  await fetch('http://localhost:3000/api/sync', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: p1, score: 100, level: 1, upgrades: '{}' })
  });
  // Sync P2
  await fetch('http://localhost:3000/api/sync', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: p2, score: 200, level: 2, upgrades: '{}' })
  });

  // P1 challenges P2
  let res = await fetch('http://localhost:3000/api/duel/challenge', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fromId: p1, targetId: p2 })
  });
  console.log("Challenge:", await res.json());

  // P2 polls
  res = await fetch('http://localhost:3000/api/duel/status/' + p2);
  let status2 = await res.json();
  console.log("P2 Status:", status2);

  if (status2.incomingChallenge) {
    // P2 accepts
    res = await fetch('http://localhost:3000/api/duel/respond', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ myId: p2, challengerId: status2.incomingChallenge.id, accept: true })
    });
    console.log("Respond:", await res.json());
  }

  // P1 polls
  res = await fetch('http://localhost:3000/api/duel/status/' + p1);
  console.log("P1 Status:", await res.json());
}
run();
