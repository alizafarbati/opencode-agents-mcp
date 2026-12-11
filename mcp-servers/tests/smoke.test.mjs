import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const serversRoot = resolve(here, '..');
const repoRoot = resolve(serversRoot, '..');
const config = JSON.parse(readFileSync(join(serversRoot, 'mcp-config.json'), 'utf-8'));
const serverNames = Object.keys(config.mcpServers ?? {});

function serverScript(name) {
  return resolve(repoRoot, config.mcpServers[name].args[0]);
}

function startServer(name, extraEnv = {}) {
  const child = spawn(process.execPath, [serverScript(name)], {
    cwd: repoRoot,
    env: { ...process.env, ...extraEnv },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const pending = new Map();
  let nextId = 0;

  child.on('error', (error) => {
    for (const { reject } of pending.values()) {
      reject(error);
    }
    pending.clear();
  });

  const reader = createInterface({ input: child.stdout });
  reader.on('line', (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (typeof message.id !== 'number' || !pending.has(message.id)) {
      return;
    }
    const { resolve: done, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) {
      reject(new Error(message.error.message ?? 'JSON-RPC error'));
    } else {
      done(message.result);
    }
  });

  const request = (method, params) =>
    new Promise((done, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`timed out waiting for ${method} (id ${id})`));
      }, 20000);
      timer.unref?.();
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          done(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });

  const notify = (method, params) =>
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);

  const stop = () =>
    new Promise((done) => {
      child.once('exit', () => done());
      child.kill();
      setTimeout(done, 2000).unref?.();
    });

  return { request, notify, stop, child };
}

test('every configured server points at an existing script', () => {
  assert.ok(serverNames.length >= 17, `expected at least 17 servers, found ${serverNames.length}`);
  for (const name of serverNames) {
    assert.ok(existsSync(serverScript(name)), `${name}: missing ${serverScript(name)}`);
  }
});

test('every server script passes a syntax check', () => {
  for (const name of serverNames) {
    const result = spawnSync(process.execPath, ['--check', serverScript(name)], { encoding: 'utf-8' });
    assert.equal(result.status, 0, `${name} failed syntax check:\n${result.stderr}`);
  }
});

test('every server directory is referenced by mcp-config.json', () => {
  const referenced = new Set(serverNames);
  const onDisk = readdirSync(serversRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);

  for (const entry of onDisk) {
    if (entry === 'node_modules' || entry === 'tests' || entry.startsWith('.')) {
      continue;
    }
    if (!existsSync(join(serversRoot, entry, 'index.js'))) {
      continue;
    }
    assert.ok(referenced.has(entry), `${entry} has an index.js but is not in mcp-config.json`);
  }
});

test('filesystem server completes an MCP stdio round-trip', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'mcp-filesystem-'));
  const client = startServer('filesystem', { MCP_FILESYSTEM_ALLOWED_DIRS: sandbox });

  try {
    const init = await client.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'smoke-test', version: '1.0.0' },
    });
    assert.equal(init.serverInfo.name, 'filesystem-server');
    client.notify('notifications/initialized', {});

    const { tools } = await client.request('tools/list', {});
    const toolNames = tools.map((tool) => tool.name);
    for (const required of ['read_file', 'write_file', 'list_directory', 'search_content']) {
      assert.ok(toolNames.includes(required), `missing tool ${required}`);
    }
    assert.ok(toolNames.length >= 10, `expected at least 10 tools, found ${toolNames.length}`);

    const target = join(sandbox, 'hello.txt');
    const write = await client.request('tools/call', {
      name: 'write_file',
      arguments: { path: target, content: 'hello from the smoke test' },
    });
    assert.ok(!write.isError, `write_file failed: ${JSON.stringify(write)}`);

    const read = await client.request('tools/call', {
      name: 'read_file',
      arguments: { path: target },
    });
    assert.match(read.content[0].text, /hello from the smoke test/);

    const listing = await client.request('tools/call', {
      name: 'list_directory',
      arguments: { path: sandbox },
    });
    assert.match(listing.content[0].text, /hello\.txt/);

    const escapee = await client.request('tools/call', {
      name: 'read_file',
      arguments: { path: join(sandbox, '..', 'outside.txt') },
    });
    assert.equal(escapee.isError, true, 'path outside the allowed root must be rejected');
    assert.match(escapee.content[0].text, /Access denied/);
  } finally {
    await client.stop();
    rmSync(sandbox, { recursive: true, force: true });
  }
});
