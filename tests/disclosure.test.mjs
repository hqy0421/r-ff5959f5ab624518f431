import test from 'node:test';
import assert from 'node:assert/strict';
import { Edition } from '../catalog/edition.mjs';
import { evaluateContract } from '../contract/gate.mjs';
import { composeDocument } from '../projection/compose.mjs';
import { listCells } from '../projection/walk.mjs';
import { encodeDocument } from '../publication/codec.mjs';
import { acceptPacket, assemblePacket, inspectPacket } from '../publication/packet.mjs';
import { draft } from './fixtures.mjs';

function project(raw, id = 'catalog') {
  const edition = new Edition(raw);
  const contract = edition.contract(id);
  return { ...composeDocument(edition, contract), contract };
}

test('published content retains zero, false and permitted lists at each legitimate occurrence', async () => {
  const { document, journal } = project(await draft());
  const cells = listCells(document).map(row => row.cell);
  assert.equal(cells.filter(cell => cell.value === '玻璃风灯').length, 2);
  assert.equal(cells.filter(cell => cell.kind === 'number' && cell.value === 0).length, 2);
  assert.equal(cells.filter(cell => cell.kind === 'flag' && cell.value === false).length, 2);
  assert.equal(cells.filter(cell => cell.kind === 'lines').length, 2);
  assert.equal(journal.accepted, cells.length);
});

test('public flag on a value does not authorize its internal dictionary field', async () => {
  const raw = await draft();
  const cover = raw.nodes.find(node => node.id === 'cover');
  cover.values.find(value => value.field === 'desk').visibility = 'public';
  const { document, journal } = project(raw);
  assert.equal(journal.events.find(event => event.origin === 'desk').reason, 'definition-withheld');
  assert.doesNotMatch(encodeDocument(document), /待商定纸色|资料准备室|待后续公开/);
});

test('a publicly listed relation cannot disclose an internal child page', async () => {
  const raw = await draft();
  raw.nodes[0].links.find(link => link.target === 'study').visibility = 'public';
  const { document, journal } = project(raw);
  assert.equal(journal.events.find(event => event.page === 'study').reason, 'node-withheld');
  assert.equal(document.root.groups[0].pages.length, 2);
});

test('an unclassified field is separated while its public siblings stay visible', async () => {
  const { document, contract, journal } = project(await draft(3));
  const assessment = evaluateContract(contract, document);
  assert.equal(assessment.eligible, false);
  assert.deepEqual(assessment.checks.filter(row => !row.pass).map(row => row.actual), [3]);
  assert.ok(journal.events.some(row => row.page === 'stone' && row.reason === 'value-withheld'));
  assert.match(encodeDocument(document), /河石拓片/);
  assert.doesNotMatch(encodeDocument(document), /石面纹理/);
});

test('duplicate values and label bindings are isolated without picking a winner', async () => {
  const raw = await draft();
  raw.nodes[0].values.push({ ...raw.nodes[0].values[0], value: '待定刊名' });
  const view = raw.views.find(view => view.id === 'catalog-cover');
  view.fields.push({ field: 'title', as: 'sections' });
  const { document, journal } = project(raw);
  assert.deepEqual(document.root.cells.map(cell => cell.key), ['intro', 'credit']);
  assert.equal(document.root.groups.length, 0);
  assert.ok(journal.events.some(row => row.reason === 'value-ambiguous'));
  assert.equal(journal.events.filter(row => row.reason === 'name-conflict').length, 2);
});

test('duplicate references hold only the repeated sibling target', async () => {
  const raw = await draft();
  raw.nodes.find(node => node.id === 'west').links.push({ slot: 'works', target: 'lantern', visibility: 'public' });
  const { document, journal } = project(raw);
  assert.equal(listCells(document).filter(row => row.cell.value === '玻璃风灯').length, 1);
  assert.equal(journal.events.filter(row => row.reason === 'link-ambiguous').length, 2);
  assert.match(encodeDocument(document), /苇影/);
});

test('cyclic child view links isolate the recurrence on the affected branch', async () => {
  const raw = await draft();
  raw.views[1].children.push({ slot: 'neighbor', view: 'catalog-wing', as: 'neighbor', label: '相邻展区' });
  for (const id of ['west', 'east']) {
    raw.nodes.find(node => node.id === id).links.push({
      slot: 'neighbor', target: id === 'west' ? 'east' : 'west', visibility: 'public'
    });
  }
  const { document, journal } = project(raw);
  assert.equal(journal.events.filter(row => row.reason === 'cycle').length, 2);
  assert.equal(document.root.groups[0].pages.length, 2);
});

test('static and JSON reader artifacts encode the same approved content', async () => {
  const { document, contract } = project(await draft());
  const packet = assemblePacket(document);
  const assessment = acceptPacket(contract, document, packet);
  assert.equal(assessment.document.title, contract.label);
  assert.equal(assessment.checks.every(check => check.pass), true);
  assert.doesNotMatch(packet.html, /内部记事|资料准备室|<script/);
});

test('a different valid revision cannot satisfy the artifact review for the current draft', async () => {
  const { document, contract } = project(await draft());
  const later = project(await draft(2));
  const inspected = inspectPacket(contract, document, assemblePacket(later.document));
  assert.deepEqual(inspected.results.filter(check => !check.pass).map(check => check.check), ['content']);
});

test('each contract counts only its own reader-facing paths and ceilings', async () => {
  const { document, contract } = project(await draft(), 'bulletin');
  const assessment = evaluateContract(contract, document);
  assert.equal(assessment.eligible, true);
  assert.equal(assessment.inventory.cells, 12);
  assert.equal(assessment.inventory.depth, 2);
  assert.doesNotMatch(encodeDocument(document), /回收玻璃|展出件数/);
  const strict = { ...contract, limits: { cells: 11, depth: 1 } };
  assert.deepEqual(evaluateContract(strict, document).checks.filter(row => !row.pass).map(row => row.type), [
    'cells', 'depth'
  ]);
});
