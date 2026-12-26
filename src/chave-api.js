'use strict';
// Telegram app key (api_id/api_hash from my.telegram.org), embedded into the build via
// build/definir-chave.js so end users go straight to QR Code / phone sign-in.
const fs = require('fs');
const path = require('path');

const ARQ = path.join(__dirname, 'chave-api.dat');
const ENV_FILE = path.join(__dirname, '..', '.env');
const K = Buffer.from('Telecloudx-AppKey');
const xor = (b) => Buffer.from(b.map((x, i) => x ^ K[i % K.length]));

function readDotEnv() {
  try {
    const out = {};
    for (const rawLine of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const cleaned = line.replace(/^export\s+/, '');
      const sep = cleaned.indexOf('=');
      if (sep <= 0) continue;
      const key = cleaned.slice(0, sep).trim();
      let val = cleaned.slice(sep + 1).trim();
      if (val.length >= 2 && ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))) {
        val = val.slice(1, -1);
      }
      out[key] = val;
    }
    return out;
  } catch {
    return {};
  }
}

function isValidKey(apiId, apiHash) {
  return /^\d+$/.test(String(apiId || '')) && /^[a-f0-9]{32}$/i.test(String(apiHash || ''));
}

function lerChaveEmbutida() {
  if (isValidKey(process.env.TELEGRAM_API_ID, process.env.TELEGRAM_API_HASH)) {
    return { apiId: String(process.env.TELEGRAM_API_ID), apiHash: String(process.env.TELEGRAM_API_HASH) };
  }
  const env = readDotEnv();
  if (isValidKey(env.TELEGRAM_API_ID, env.TELEGRAM_API_HASH)) {
    return { apiId: String(env.TELEGRAM_API_ID), apiHash: String(env.TELEGRAM_API_HASH) };
  }
  try {
    const j = JSON.parse(xor(Buffer.from(fs.readFileSync(ARQ, 'utf8').trim(), 'base64')).toString('utf8'));
    if (isValidKey(j.apiId, j.apiHash)) return { apiId: String(j.apiId), apiHash: String(j.apiHash) };
  } catch {}
  return null;
}

function gravarChaveEmbutida(apiId, apiHash, destino) {
  fs.writeFileSync(
    destino || ARQ,
    xor(Buffer.from(JSON.stringify({ apiId: String(apiId), apiHash: String(apiHash) }))).toString('base64')
  );
  return destino || ARQ;
}

module.exports = { lerChaveEmbutida, gravarChaveEmbutida };
