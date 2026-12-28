/** Envia os emojis do pacote Larp para a própria aplicação, preservando os existentes.
 * Uso: DISCORD_TOKEN=... DISCORD_CLIENT_ID=... node Scripts/registrar_larp_flux.js
 * Pode interromper e executar novamente: ignora os que já estiverem registrados.
 * FLUX_EMOJI_LIMIT=40 (padrão): controla quantos enviar por execução.
 */
const fs = require('fs');
const path = require('path');
const { REST } = require('discord.js');
const token = process.env.DISCORD_TOKEN;
const id = process.env.DISCORD_CLIENT_ID;
if (!token || !id) { console.error('Defina DISCORD_TOKEN e DISCORD_CLIENT_ID no ambiente.'); process.exit(1); }
const rest = new REST({version:'10'}).setToken(token);
const dir = path.join(__dirname,'..','FunctionEmojis','larp');
const dbFile = path.join(__dirname,'..','DataBaseJson','emojis.json');
const limit = Math.max(0, Math.min(452, Number(process.env.FLUX_EMOJI_LIMIT || 40)));
const delay = ms => new Promise(r=>setTimeout(r,ms));
async function run() {
  const response = await rest.get(`/applications/${id}/emojis`);
  const items = Array.isArray(response) ? response : response.items || [];
  const existing = new Map(items.map(e=>[e.name,e]));
  let db={}; try {db=JSON.parse(fs.readFileSync(dbFile,'utf8'));}catch{}
  const files=fs.readdirSync(dir).filter(f=>/\.(png|gif)$/i.test(f)).sort();
  let done=0, skipped=0, errors=0;
  for (const file of files) {
    const name=path.parse(file).name;
    let emoji=existing.get(name);
    if (!emoji && done < limit) {
      const ext=path.extname(file).toLowerCase();
      const b64=fs.readFileSync(path.join(dir,file)).toString('base64');
      try {
        emoji=await rest.post(`/applications/${id}/emojis`,{body:{name,image:`data:image/${ext==='.gif'?'gif':'png'};base64,${b64}`}});
        existing.set(name,emoji); done++;
        console.log('Criado:',name);
        await delay(900);
      } catch(e) { errors++;console.error('Não criado:',name, e.message); if (e.status===400) console.error('Verifique limite da aplicação, formato e tamanho.'); }
    } else if(emoji) skipped++;
    if(emoji) db[name]=`<${emoji.animated?'a':''}:${name}:${emoji.id}>`;
  }
  fs.writeFileSync(dbFile,JSON.stringify(db,null,2));
  console.log(`Criados ${done}; já existentes ${skipped}; erros ${errors}; total no pacote ${files.length}.`);
  console.log('Execute novamente para cadastrar o próximo lote, se ainda houver vagas na aplicação.');
}
run().catch(e=>{console.error(e);process.exitCode=1});
