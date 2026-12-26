// Writes the Telegram app key (my.telegram.org) embedded into the Windows build.
// Usage: node build/definir-chave.js <api_id> <api_hash>
const { gravarChaveEmbutida, lerChaveEmbutida } = require('../src/chave-api');

const [apiId, apiHash] = process.argv.slice(2).map((v) => String(v || '').trim());
if (!/^\d{3,12}$/.test(apiId) || !/^[a-f0-9]{32}$/i.test(apiHash)) {
  console.error('Usage: node build/definir-chave.js <api_id> <api_hash>');
  process.exit(1);
}

const dest = gravarChaveEmbutida(apiId, apiHash);
const check = lerChaveEmbutida();
if (!check) {
  console.error('Failed to verify written key file.');
  process.exit(1);
}
console.log('Embedded Telegram app key written to', dest);
