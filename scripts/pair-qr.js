// scripts/pair-qr.js — Generate a QR code for a public HTTPS mobile endpoint.
// Unlike `npm run qr`, this script can encode a reverse-proxy origin such as
// https://codex.example.com/ and keeps the enrollment token out of terminal logs.
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRuntimeConfig } from '../src/ops/config.js';
import { encodeQr } from '../src/shared/qrcode.js';
import { encodePng } from '../src/shared/png.js';
import { writeOwnerOnlyFile } from '../src/files/file-security.js';
import { renderMatrix, requiredColumns } from './qr.js';

const QUIET = 4;
const PNG_SCALE = 10;

export function normalizePairOrigin(raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('Origin is required');
  let url;
  try { url = new URL(raw.trim()); } catch { throw new Error(`Invalid origin: ${raw}`); }
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error('Use https:// for a public origin (http:// is accepted only for localhost).');
  }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Origin must contain only scheme, host, and optional port.');
  }
  return url.origin;
}

export function buildPairUrl(origin, token) {
  const cleanOrigin = normalizePairOrigin(origin);
  const url = new URL(cleanOrigin);
  if (token) url.searchParams.set('token', token);
  return url.toString();
}

function parseArgs(argv) {
  const args = { origin: '', png: '' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--origin') args.origin = argv[++i] || '';
    else if (argv[i] === '--png') args.png = argv[++i] || '';
    else if (argv[i] === '--help' || argv[i] === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return args;
}

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); }
  catch (err) { console.error(String(err.message)); process.exit(2); }
  if (args.help) {
    console.log('Usage: node scripts/pair-qr.js --origin https://codex.example.com/ [--png output.png]');
    return;
  }

  const { values } = loadRuntimeConfig();
  const token = values.AUTH_TOKEN || '';
  let origin = args.origin;
  if (!origin) {
    const host = values.HOST === '0.0.0.0' || values.HOST === '::' ? '127.0.0.1' : (values.HOST || '127.0.0.1');
    origin = `http://${host}:${values.PORT ?? 3001}/`;
  }
  let pairUrl;
  try { pairUrl = buildPairUrl(origin, token); }
  catch (err) { console.error(String(err.message)); process.exit(2); }

  const qr = encodeQr(pairUrl);
  if (args.png) {
    const outPath = resolve(args.png);
    mkdirSync(dirname(outPath), { recursive: true });
    writeOwnerOnlyFile(outPath, encodePng(qr.matrix, { scale: PNG_SCALE, quiet: QUIET }));
    console.log(`Wrote QR image: ${outPath}`);
    console.log(`Pairing origin: ${new URL(pairUrl).origin}`);
    console.log('The image contains the enrollment token. Keep it private and delete it after pairing.');
    return;
  }

  const needed = requiredColumns(qr.size);
  const columns = process.stdout.columns ?? 0;
  if (columns > 0 && columns < needed) {
    console.error(`Terminal too narrow: need ${needed} columns, current ${columns}.`);
    process.exit(1);
  }
  console.log(renderMatrix(qr.matrix, qr.size));
  console.log(`Pairing origin: ${new URL(pairUrl).origin}`);
  console.log('This QR contains the enrollment token. Do not share screenshots.');
}

function invokedDirectly() {
  try { return resolve(process.argv[1] || '') === fileURLToPath(import.meta.url); }
  catch { return false; }
}

if (invokedDirectly()) main();
