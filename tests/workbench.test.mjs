import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectDelivery } from '../publication/delivery.mjs';
import { auditDelivery, publishDirectory } from '../publication/offline.mjs';
import { listenLocal } from '../workbench/http.mjs';
import { Library } from '../workbench/library.mjs';
import { deliverEdition, deliverHandoff, issueEdition, reviewEdition } from '../workbench/review.mjs';
import { FileSession } from '../workbench/session.mjs';
import { baseLibrary, draft, key } from './fixtures.mjs';

function issue(library, revision, contract = 'catalog') {
  const review = reviewEdition(library, key + revision, contract);
  return issueEdition(library, key + revision, contract, review.token);
}

async function sandbox(t) {
  const root = fileURLToPath(new URL('../.runtime/', import.meta.url));
  await mkdir(root, { recursive: true });
  const path = await mkdtemp(join(root, 'native-'));
  t.after(async () => {
    assert.equal(dirname(path), root.replace(/[\\/]$/, ''));
    await rm(path, { recursive: true, force: true });
  });
  return path;
}

test('failed review preserves current reader edition and issue number', async () => {
  const lib = await baseLibrary();
  assert.equal(issue(lib, 1).issue.number, 1);
  assert.throws(() => issue(lib, 3), { name: 'ContractFailure' });
  const delivery = deliverEdition(lib, key + 3, 'catalog', 'json');
  assert.equal(delivery.number, 1);
  assert.match(delivery.content, /石面纹理/);
  assert.equal(issue(lib, 2).issue.number, 2);
});

test('contracts hold independent current editions and a retry reuses current issue', async () => {
  const lib = await baseLibrary();
  assert.equal(issue(lib, 2).issue.number, 1);
  assert.equal(issue(lib, 2).reused, true);
  assert.equal(issue(lib, 1, 'bulletin').issue.number, 1);
  assert.equal(deliverEdition(lib, key + 1, 'catalog', 'html').number, 1);
  assert.match(deliverEdition(lib, key + 1, 'catalog', 'html').content, /从风灯与倒影开始/);
});

test('stale preflight cannot overwrite the shelf changed by another action', async () => {
  const lib = await baseLibrary();
  const old = reviewEdition(lib, key + 1, 'catalog');
  issue(lib, 2);
  assert.throws(() => issueEdition(lib, key + 1, 'catalog', old.token), { name: 'Conflict' });
});

test('withdrawal selects last active issue and withdrawn files become unavailable', async () => {
  const lib = await baseLibrary();
  issue(lib, 1);
  issue(lib, 2);
  const shelf = lib.shelf(lib.get(key + 2), 'catalog');
  assert.equal(shelf.withdraw(2, 2).current, 1);
  assert.equal(shelf.withdraw(1, 3).current, null);
  assert.throws(() => shelf.read(2), { status: 404 });
  assert.throws(() => shelf.read(), { status: 404 });
});

test('file-backed restart validates stored reader artifacts and withdrawal history', async t => {
  const file = join(await sandbox(t), 'session.json');
  const lib = await baseLibrary();
  const session = await FileSession.load(file, lib);
  await session.mutate(candidate => issue(candidate, 1));
  await session.mutate(candidate => issue(candidate, 2));
  await session.mutate(candidate => candidate.shelf(candidate.get(key + 2), 'catalog').withdraw(2, 2));
  const resumed = await FileSession.load(file, lib);
  assert.equal(deliverEdition(resumed.read(), key + 2, 'catalog', 'html').number, 1);
  const badHistory = JSON.parse(await readFile(file, 'utf8'));
  badHistory.shelves[0].events[2].current = 2;
  assert.throws(() => Library.restore(badHistory, lib.now), { name: 'InputError' });
  const badPacket = JSON.parse(await readFile(file, 'utf8'));
  badPacket.shelves[0].issues[0].packet = badPacket.shelves[0].issues[1].packet;
  assert.throws(() => Library.restore(badPacket, lib.now), { name: 'InputError' });
});

test('failed disk commit leaves the published library at previous state', async t => {
  const root = await sandbox(t);
  const lib = await baseLibrary();
  const inaccessible = join(root, 'invalid-target');
  await mkdir(inaccessible);
  const session = new FileSession(inaccessible, lib);
  await assert.rejects(session.mutate(candidate => issue(candidate, 1)));
  assert.equal(reviewEdition(session.read(), key + 1, 'catalog').timeline.current, null);
});

test('concurrent mutations validate on committed state', async t => {
  const file = join(await sandbox(t), 'session.json');
  const session = await FileSession.load(file, await baseLibrary());
  const ready = reviewEdition(session.read(), key + 2, 'catalog');
  const current = session.mutate(candidate => issue(candidate, 1));
  const stale = session.mutate(candidate => issueEdition(candidate, key + 2, 'catalog', ready.token));
  await Promise.all([current, assert.rejects(stale, { name: 'Conflict' })]);
  assert.equal(reviewEdition(session.read(), key + 2, 'catalog').timeline.current, 1);
});

test('offline delivery reopens both real files and checks the selected disclosure contract', async t => {
  const lib = await baseLibrary();
  issue(lib, 1);
  const bundle = deliverHandoff(lib, key + 1, 'catalog');
  const folder = join(await sandbox(t), 'reader');
  await publishDirectory(folder, bundle);
  const edition = lib.get(key + 1);
  const verified = await auditDelivery(folder, { draft: edition, contract: edition.contract('catalog') });
  assert.equal(verified.referenceChecked, true);
  assert.equal(verified.digest, bundle.manifest.digest);
  assert.doesNotMatch(inspectDelivery(bundle).html, /内部记事/);
  await assert.rejects(auditDelivery(folder, { draft: lib.get(key + 2), contract: edition.contract('catalog') }));
});

test('reader HTTP route follows confirmed issue and review contains evidence for shortfall', async t => {
  const lib = await baseLibrary();
  const local = await listenLocal(lib);
  t.after(local.close);
  const query = '?edition=river-light%403&contract=catalog';
  assert.equal((await fetch(local.url + '/read/edition' + query)).status, 404);
  const blocked = await (await fetch(local.url + '/api/review' + query)).json();
  assert.ok(blocked.gaps[0].evidence.some(row => row.reason === '此处取值没有公开许可'));
  await fetch(local.url + '/api/library', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...await draft(1), revision: 4 })
  }).then(response => assert.equal(response.status, 201));
  issue(lib, 1);
  const file = await fetch(local.url + '/read/edition' + query);
  assert.equal(file.headers.get('X-Issue-Number'), '1');
  assert.doesNotMatch(await file.text(), /资料准备室/);
});

test('review diff describes edit without altering the signed history', async () => {
  const library = await baseLibrary();
  issue(library, 1);
  const review = reviewEdition(library, key + 2, 'catalog');
  assert.equal(review.difference.totals.edited, 1);
  assert.equal(review.difference.changes[0].address, 'intro');
  assert.equal(review.matchesCurrent, false);
  assert.equal(review.timeline.current, 1);
});
