// Controle de acesso do Tools da Conta: só quem tem permissão no bot (perms.json) usa.
const fs = require("fs");
const path = require("path");

const PERMS_PATH = path.join(__dirname, "..", "..", "DataBaseJson", "perms.json");

function isStaff(userId) {
    try {
        const perms = JSON.parse(fs.readFileSync(PERMS_PATH, "utf8"));
        return Object.values(perms).map(String).includes(String(userId));
    } catch {
        return false;
    }
}

module.exports = { isStaff };
