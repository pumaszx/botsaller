const fs   = require('fs');
const path = require('path');

const MAINTENANCE_FILE = path.join(__dirname, '..', '..', 'DataBaseJson', 'toolsconta_manutencao.json');

// Lista canônica de todas as tools (value = customId usado no select_tools_option)
const ALL_TOOLS = [
  { value: 'connect_account', label: 'Conectar Conta',     description: 'Conectar Sua Conta Para Usar As Ferramentas' },
  { value: 'farm_call',       label: 'Farm Call',          description: 'Mantenha Sua Conta Em Call'                  },
  { value: 'leave_call',      label: 'Sair Call',          description: 'Saia Da Call'                                },
  { value: 'leave_servers',   label: 'Sair De Servidores', description: 'Saia Dos Servidores Que Você Está'           },
  { value: 'leave_groups',    label: 'Sair Grupos',        description: 'Saia De Todos Grupos'                        },
  { value: 'remove_friends',  label: 'Remover Amizades',   description: 'Remova Suas Amizades De Forma Rápida'        },
  { value: 'close_dms',       label: 'Fechar DMs',         description: 'Feche Todas Suas DMs Abertas'                },
  { value: 'clear_dms',       label: 'Limpar DMs',         description: 'Apague Todas Mensagens Na DM'                },
];

function loadState() {
  try {
    if (!fs.existsSync(MAINTENANCE_FILE)) return { globalOn: false, tools: {} };
    return JSON.parse(fs.readFileSync(MAINTENANCE_FILE, 'utf8'));
  } catch {
    return { globalOn: false, tools: {} };
  }
}

function saveState(state) {
  try {
    fs.writeFileSync(MAINTENANCE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch (err) {
    console.error('[Maintenance] Erro ao salvar estado:', err);
  }
}

function isGlobalOn()           { return loadState().globalOn; }
function isToolInMaintenance(v) { return !!loadState().tools[v]; }

function toggleGlobal() {
  const s = loadState();
  s.globalOn = !s.globalOn;
  saveState(s);
  return s.globalOn;
}

function toggleTool(value) {
  const s = loadState();
  s.tools[value] = !s.tools[value];
  saveState(s);
  return s.tools[value];
}

function getMaintenanceCount() {
  const s = loadState();
  return Object.values(s.tools).filter(Boolean).length;
}

module.exports = {
  ALL_TOOLS,
  isGlobalOn,
  isToolInMaintenance,
  toggleGlobal,
  toggleTool,
  getMaintenanceCount,
  loadState,
};
