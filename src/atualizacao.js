'use strict';
// Looks for GitHub releases and supports verified in-app asset downloads (modeled on iTune Desktop).
// No Electron here on purpose: the version/banner helpers stay pure for test/test-atualizacao.js.

const fs = require('fs');
const path = require('path');
const https = require('https');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const REPO = 'd0x-dev/Telecloudx';
const INTERVALO_MS = 60 * 60 * 1000; // check at most once an hour
const TIMEOUT_MS = 8000;
const URL_PREFIXO = `https://github.com/${REPO}/releases/tag/`;
const API_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
const RELEASES_API = `https://api.github.com/repos/${REPO}/releases?per_page=100`;
const RELEASES_PAGE = `https://github.com/${REPO}/releases`;
const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
]);

// "v0.11.0" -> [0, 11, 0]; anything unparseable -> null
function parseVersao(v) {
  const m = String(v == null ? '' : v).trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// -1 when a < b, 0 when equal (or either side unparseable), 1 when a > b
function comparar(a, b) {
  const pa = parseVersao(a);
  const pb = parseVersao(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

// The cache is only good while it is younger than the interval.
function precisaChecar(cache, agora = Date.now(), intervalo = INTERVALO_MS) {
  const t = Number(cache && cache.checadoEm);
  if (!Number.isFinite(t) || t <= 0) return true;
  return agora - t >= intervalo;
}

// What to show the user: null, or { versao, url } for a release newer than the running one.
// A version the user chose to skip stays hidden until something even newer shows up.
function avaliar({ atual, cache, ignorada }) {
  if (!cache || !cache.tag) return null;
  if (comparar(cache.tag, atual) <= 0) return null;
  if (ignorada && comparar(ignorada, cache.tag) >= 0) return null;
  return {
    versao: String(cache.tag).replace(/^v/i, ''),
    url: cache.url || URL_PREFIXO + cache.tag,
  };
}

// GET a JSON document. Follows one redirect, fails on non-200 and timeouts.
function httpJson(url, { timeout = TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const pedido = (alvo, saltos) => {
      const req = https.get(alvo, {
        headers: {
          'User-Agent': 'Telecloudx-update-check',
          Accept: 'application/vnd.github+json',
        },
        timeout,
      }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && saltos > 0) {
          res.resume();
          return pedido(res.headers.location, saltos - 1);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        let corpo = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { corpo += c; if (corpo.length > 512 * 1024) req.destroy(new Error('response too large')); });
        res.on('end', () => {
          try { resolve(JSON.parse(corpo)); } catch { reject(new Error('invalid JSON')); }
        });
      });
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', reject);
    };
    pedido(url, 1);
  });
}

// Newest published, non-prerelease release. Returns { tag, url } or throws.
async function buscarRelease({ fetchJson } = {}) {
  const pegar = fetchJson || httpJson;
  const j = await pegar(API_URL);
  if (!j || typeof j !== 'object') throw new Error('empty response');
  if (j.draft || j.prerelease) throw new Error('latest release is a draft or prerelease');
  if (!parseVersao(j.tag_name)) throw new Error(`unexpected tag: ${j.tag_name}`);
  return { tag: String(j.tag_name), url: j.html_url || URL_PREFIXO + j.tag_name };
}

// ---------- Full in-app updater (ported from iTune Desktop) ----------
function versionParts(value) {
  const match = String(value || '').match(/\d+(?:\.\d+)*/);
  return match ? match[0].split('.').map(Number) : [];
}

function compareVersions(first, second) {
  const left = versionParts(first);
  const right = versionParts(second);
  if (!left.length || !right.length) return 0;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff) return Math.sign(diff);
  }
  return 0;
}

function formatRelease(release) {
  return {
    tag: release.tag_name,
    name: release.name || release.tag_name,
    notes: release.body || 'No release notes were published.',
    publishedAt: release.published_at || '',
    url: release.html_url || RELEASES_PAGE,
    prerelease: Boolean(release.prerelease),
    assets: (release.assets || []).map((asset) => ({
      name: asset.name,
      size: Number(asset.size) || 0,
      downloadUrl: asset.browser_download_url,
      contentType: asset.content_type || 'application/octet-stream',
    })),
  };
}

async function fetchReleases({ fetchFn } = {}) {
  const doFetch = fetchFn || fetch;
  const response = await doFetch(RELEASES_API, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Telecloudx',
    },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status}`);
  const releases = await response.json();
  return (Array.isArray(releases) ? releases : []).filter((r) => !r.draft).map(formatRelease);
}

async function checkForUpdates(currentVersion, opts) {
  const releases = await fetchReleases(opts);
  const stableReleases = releases
    .filter((r) => !r.prerelease && versionParts(r.tag).length)
    .sort((a, b) => compareVersions(b.tag, a.tag));
  const latestRelease = stableReleases[0] || null;
  return {
    repository: REPO,
    releases,
    latestRelease,
    currentVersion,
    updateAvailable: Boolean(latestRelease) && compareVersions(latestRelease.tag, currentVersion) > 0,
    checkedAt: new Date().toISOString(),
    releasesUrl: RELEASES_PAGE,
  };
}

function isInstallerAsset(name) {
  return /.*(?:setup|installer).*\.exe$/i.test(String(name || ''));
}

function findPlatformUpdateAsset(assets, platform = process.platform) {
  const list = Array.isArray(assets) ? assets : [];
  if (platform === 'win32') {
    return list.find((asset) => isInstallerAsset(asset.name)) ||
      list.find((asset) => /\.exe$/i.test(asset.name)) ||
      null;
  }
  return null;
}

async function findReleaseAsset(tag, assetName, opts) {
  const releases = await fetchReleases(opts);
  const release = releases.find((item) => item.tag === tag);
  const asset = release && release.assets.find((item) => item.name === assetName);
  if (!asset) throw new Error('That file is no longer attached to the release.');
  const url = new URL(asset.downloadUrl);
  if (!ALLOWED_DOWNLOAD_HOSTS.has(url.hostname)) {
    throw new Error('GitHub returned an unexpected download address.');
  }
  return { release, asset };
}

async function downloadReleaseAsset(asset, destination, onProgress = () => {}, { fetchFn } = {}) {
  const parsed = new URL(asset.downloadUrl);
  if (!ALLOWED_DOWNLOAD_HOSTS.has(parsed.hostname)) {
    throw new Error('GitHub returned an unexpected download address.');
  }
  const doFetch = fetchFn || fetch;
  const response = await doFetch(asset.downloadUrl, {
    headers: { 'User-Agent': 'Telecloudx' },
    signal: AbortSignal.timeout(5 * 60 * 1000),
  });
  if (!response.ok || !response.body) {
    throw new Error(`The download failed with HTTP ${response.status}.`);
  }

  let downloadedBytes = 0;
  const totalBytes = Number(response.headers.get('content-length')) || asset.size || 0;
  const temporaryDestination = `${destination}.download`;
  const progress = new Transform({
    transform(chunk, _encoding, callback) {
      downloadedBytes += chunk.length;
      onProgress({ downloadedBytes, totalBytes });
      callback(null, chunk);
    },
  });
  await fs.promises.mkdir(path.dirname(destination), { recursive: true });
  try {
    await pipeline(
      Readable.fromWeb(response.body),
      progress,
      fs.createWriteStream(temporaryDestination),
    );
    if (asset.size && downloadedBytes !== asset.size) {
      throw new Error('The downloaded file size did not match the GitHub release.');
    }
    await fs.promises.rename(temporaryDestination, destination);
  } catch (error) {
    await fs.promises.rm(temporaryDestination, { force: true }).catch(() => {});
    throw error;
  }
  return { downloadedBytes, totalBytes };
}

module.exports = {
  REPO,
  INTERVALO_MS,
  API_URL,
  URL_PREFIXO,
  RELEASES_API,
  RELEASES_PAGE,
  parseVersao,
  comparar,
  precisaChecar,
  avaliar,
  httpJson,
  buscarRelease,
  compareVersions,
  formatRelease,
  fetchReleases,
  checkForUpdates,
  findReleaseAsset,
  findPlatformUpdateAsset,
  isInstallerAsset,
  downloadReleaseAsset,
};
