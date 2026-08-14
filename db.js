const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.join(__dirname, 'database.sqlite');
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT,
      score REAL DEFAULT 0,
      level INTEGER DEFAULT 1,
      wins INTEGER DEFAULT 0,
      losses INTEGER DEFAULT 0,
      upgrades TEXT DEFAULT '{}',
      rebirths INTEGER DEFAULT 0,
      pvp_buff REAL DEFAULT 1.0
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS global_flags (
      key TEXT PRIMARY KEY,
      value TEXT
    )
  `);
  
  // Add columns if they don't exist (for migration)
  db.run(`ALTER TABLE users ADD COLUMN rebirths INTEGER DEFAULT 0`, (err) => {});
  db.run(`ALTER TABLE users ADD COLUMN pvp_buff REAL DEFAULT 1.0`, (err) => {});
});

const getUser = (id) => {
  return new Promise((resolve, reject) => {
    db.get('SELECT * FROM users WHERE id = ?', [id], (err, row) => {
      if (err) reject(err);
      resolve(row);
    });
  });
};

const createUser = (id, username) => {
  return new Promise((resolve, reject) => {
    db.run('INSERT OR IGNORE INTO users (id, username) VALUES (?, ?)', [id, username], function(err) {
      if (err) reject(err);
      resolve(this.lastID);
    });
  });
};

const updateScore = (id, score, level, upgrades) => {
  return new Promise((resolve, reject) => {
    db.run('UPDATE users SET score = ?, level = ?, upgrades = ? WHERE id = ?', [score, level, upgrades, id], function(err) {
      if (err) reject(err);
      resolve(this.changes);
    });
  });
};

const doRebirth = (id, newRebirthCount, pvpBuff) => {
  return new Promise((resolve, reject) => {
    // Rebirth resets score, level, and upgrades, but increments rebirths
    db.run('UPDATE users SET score = 0, level = 1, upgrades = ?, rebirths = ?, pvp_buff = ? WHERE id = ?', ['{}', newRebirthCount, pvpBuff, id], function(err) {
      if (err) reject(err);
      resolve(this.changes);
    });
  });
};

const getGlobalFlag = (key) => {
  return new Promise((resolve, reject) => {
    db.get('SELECT value FROM global_flags WHERE key = ?', [key], (err, row) => {
      if (err) reject(err);
      resolve(row ? row.value : null);
    });
  });
};

const setGlobalFlag = (key, value) => {
  return new Promise((resolve, reject) => {
    db.run('INSERT OR REPLACE INTO global_flags (key, value) VALUES (?, ?)', [key, value], function(err) {
      if (err) reject(err);
      resolve(this.changes);
    });
  });
};

const getTopUsers = (limit = 10) => {
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM users ORDER BY score DESC LIMIT ?', [limit], (err, rows) => {
      if (err) reject(err);
      resolve(rows);
    });
  });
};

const getAllUsers = () => {
    return new Promise((resolve, reject) => {
        db.all('SELECT id FROM users', [], (err, rows) => {
            if(err) reject(err);
            resolve(rows);
        });
    });
};

module.exports = {
  db,
  getUser,
  createUser,
  updateScore,
  doRebirth,
  getGlobalFlag,
  setGlobalFlag,
  getTopUsers,
  getAllUsers
};
