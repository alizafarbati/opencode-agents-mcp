#!/usr/bin/env node
/**
 * Launcher for the MCP server collection.
 *
 *   node init.js                 -> list available servers
 *   node init.js <server>        -> run one server in this process
 *   node init.js all             -> spawn every server from mcp-config.json
 */
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import { dirname, join, resolve } from 'path';
import { spawn } from 'child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = process.env.MCP_ENV_FILE || join(__dirname, '.env');

export function loadEnvFile(filePath = envPath) {
  if (!existsSync(filePath)) {
    return;
  }
  const envContent = readFileSync(filePath, 'utf-8');
  envContent.split('\n').forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      return;
    }
    const match = trimmed.match(/^([^=]+)=(.*)$/);
    if (match && !process.env[match[1].trim()]) {
      process.env[match[1].trim()] = match[2].trim();
    }
  });
}

export function loadConfig() {
  return JSON.parse(readFileSync(join(__dirname, 'mcp-config.json'), 'utf-8'));
}

export function listServers() {
  const config = loadConfig();
  return Object.keys(config.mcpServers ?? {}).filter((name) => {
    const entry = config.mcpServers[name];
    const script = resolve(__dirname, entry.args?.[0] ?? '');
    return existsSync(script);
  });
}

function spawnServer(name) {
  const config = loadConfig();
  const entry = config.mcpServers?.[name];
  if (!entry) {
    console.error(`Unknown server: ${name}`);
    return null;
  }
  const script = resolve(__dirname, entry.args?.[0] ?? '');
  const child = spawn(process.execPath, [script], {
    cwd: __dirname,
    env: { ...process.env },
    stdio: 'inherit',
  });
  child.on('exit', (code) => console.error(`[${name}] exited with code ${code}`));
  return child;
}

async function main() {
  loadEnvFile();
  const requested = process.argv[2];

  if (!requested) {
    console.log('Available MCP servers:');
    for (const name of listServers()) {
      console.log(`  ${name}`);
    }
    console.log('\nUsage: node init.js <server>|all');
    return;
  }

  if (requested === 'all') {
    const names = listServers();
    console.log(`Starting ${names.length} MCP servers...`);
    names.forEach(spawnServer);
    return;
  }

  const script = join(__dirname, requested, 'index.js');
  if (!existsSync(script)) {
    console.error(`Unknown server: ${requested}`);
    console.error(`Available: ${listServers().join(', ')}`);
    process.exitCode = 1;
    return;
  }
  await import(pathToFileURL(script).href);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
