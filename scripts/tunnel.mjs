import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const PORT = process.env.PORT || '3000';
const SERVER_DIST = path.join(REPO_ROOT, 'apps', 'server', 'dist', 'index.js');
const WEB_DIST = path.join(REPO_ROOT, 'apps', 'web', 'dist', 'index.html');

if (!fs.existsSync(SERVER_DIST) || !fs.existsSync(WEB_DIST)) {
  console.log('🔨 Build ainda não gerado — rodando `npm run build`...');
  const build = spawnSync('npm', ['run', 'build'], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    shell: true,
  });
  if (build.status !== 0) {
    process.exit(build.status ?? 1);
  }
}

console.log(`🚀 Subindo servidor Doomsday Watchlist na porta ${PORT} (SQLite local persistente)...`);
const server = spawn('node', [SERVER_DIST], {
  cwd: REPO_ROOT,
  env: {
    ...process.env,
    PORT,
    HOST: '0.0.0.0',
    DATABASE_PATH: process.env.DATABASE_PATH || './data/doomsday.sqlite',
    CORS_ORIGIN: process.env.CORS_ORIGIN || '*',
  },
  stdio: 'inherit',
});

const hasCloudflared =
  spawnSync('cloudflared', ['--version'], { stdio: 'ignore', shell: true }).status === 0;

let tunnel = null;
if (hasCloudflared) {
  console.log('🌐 Abrindo Cloudflare Quick Tunnel gratuito...');
  console.log('   Quando aparecer a URL https://...trycloudflare.com abaixo, mande para seus amigos!\n');
  tunnel = spawn('cloudflared', ['tunnel', '--url', `http://127.0.0.1:${PORT}`], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
} else {
  console.log('\nℹ️  O comando `cloudflared` não foi encontrado neste PC.');
  console.log(`   O servidor já está rodando localmente na porta ${PORT}.`);
  console.log('   Para gerar um link público grátis na hora da call:');
  console.log('   1) Instale o cloudflared: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/');
  console.log(`   2) Rode em outro terminal: cloudflared tunnel --url http://127.0.0.1:${PORT}\n`);
}

function shutdown() {
  if (tunnel) tunnel.kill('SIGTERM');
  server.kill('SIGTERM');
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
