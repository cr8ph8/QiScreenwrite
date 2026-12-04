import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initialize, loadConfig, WorkspaceStore } from '../server/storage.mjs';
import { validateRecord } from '../server/contracts.mjs';
import { startServer } from '../server/http.mjs';

test('OMC export binds to one saved screenplay and keeps duplicate scene headings distinct', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'writer-omc-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  initialize(directory);
  const store = new WorkspaceStore(directory, validateRecord);
  const id = 'screenplay-draft:omc-fixture';
  const heading = 'INT. ATTIC - DAY';
  const body = `${heading} #2A#\n\nAUNTIE\nThe seed is here.\n\n${heading}\n\nIt glows.\n`;
  const data = { schemaVersion: 2, projectId: store.project().id, sourceHash: null, title: 'Seed Reveal', body, format: 'FOUNTAIN', status: 'DRAFT' };
  const latest = store.save(id, { kind: 'screenplay-draft', expectedVersion: null, requestId: 'omc-fixture', data });
  store.close();

  const server = await startServer({ directory });
  t.after(() => server.close());
  const url = new URL('/api/omc/screenplay', server.origin);
  url.search = new URLSearchParams({ draftId: id, version: '1', sha256: latest.sha256 });
  assert.equal((await fetch(url)).status, 401);
  const auth = await fetch(`${server.origin}/api/session`, { method: 'POST',
    headers: { Origin: server.origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ token: loadConfig(directory).ownerToken }) });
  const headers = { Cookie: auth.headers.get('set-cookie').split(';')[0] };
  const response = await fetch(url, { headers });
  assert.equal(response.status, 200);
  const entities = await response.json();
  const scenes = entities.filter(entity => entity.entityType === 'NarrativeScene');
  assert.equal(scenes.length, 2);
  assert.notDeepEqual(scenes[0].identifier, scenes[1].identifier);
  assert.equal(scenes[0].sceneNumber, '2A');
  assert.equal(scenes[1].sceneNumber, undefined);
  assert.ok(entities.some(entity => entity.characterName?.scriptName === 'AUNTIE'));
  assert.ok(!JSON.stringify(entities).includes('The seed is here.'));
  url.searchParams.set('version', '2');
  assert.equal((await fetch(url, { headers })).status, 409);
  url.searchParams.append('version', '1');
  assert.equal((await fetch(url, { headers })).status, 422);
});
