#!/usr/bin/env node
/**
 * Thin supervisor that loads mcp-servers/.env and runs one server with it.
 *
 *   node loader.js filesystem/index.js
 */
import { spawn } from 'child_process';
import { readFileSync, existsSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const envFile = process.env.MCP_ENV_FILE || join(__dirname, '.env');
const serverPath = process.argv[2];

if (!serverPath) {
  console.error('Usage: node loader.js <server>/index.js');
  process.exit(1);
}

const env = { ...process.env };

if (existsSync(envFile)) {
  const envContent = readFileSync(envFile, 'utf-8');
  envContent.split('\n').forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      return;
    }
    const match = trimmed.match(/^([^=]+)=(.*)$/);
    if (match) {
      env[match[1].trim()] = match[2].trim();
    }
  });
} else {
  console.error(`Warning: env file not found at ${envFile}`);
}

const child = spawn(process.execPath, [resolve(__dirname, serverPath)], {
  env,
  stdio: 'inherit',
});

child.on('exit', (code) => process.exit(code ?? 0));
