const fs   = require('fs');
const path = require('path');

const BLACKLIST_FILE = path.join(__dirname, '..', '..', 'DataBaseJson', 'toolsconta_blacklist.txt');

function loadBlacklist() {
  try {
    if (!fs.existsSync(BLACKLIST_FILE)) return new Set();
    const raw = fs.readFileSync(BLACKLIST_FILE, 'utf8');
    return new Set(
      raw.split('\n').map(l => l.trim()).filter(Boolean)
    );
  } catch {
    return new Set();
  }
}

function saveBlacklist(set) {
  try {
    fs.writeFileSync(BLACKLIST_FILE, [...set].join('\n'), 'utf8');
  } catch (err) {
    console.error('[Blacklist] Erro ao salvar blacklist:', err);
  }
}

function isBlacklisted(userId) {
  return loadBlacklist().has(String(userId));
}

function addToBlacklist(userId) {
  const list = loadBlacklist();
  list.add(String(userId));
  saveBlacklist(list);
}

function removeFromBlacklist(userId) {
  const list = loadBlacklist();
  const existed = list.has(String(userId));
  list.delete(String(userId));
  saveBlacklist(list);
  return existed;
}

function getBlacklist() {
  return [...loadBlacklist()];
}

module.exports = { isBlacklisted, addToBlacklist, removeFromBlacklist, getBlacklist, BLACKLIST_FILE };
