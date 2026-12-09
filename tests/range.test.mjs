import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Edition } from '../catalog/edition.mjs';
import { InputError } from '../catalog/shape.mjs';
import { describeContract } from '../catalog/terms.mjs';
import { composeDocument } from '../projection/compose.mjs';
import { listCells } from '../projection/walk.mjs';
import {
  collectWingRanges, projectReaderDocument, buildReaderDocument,
  collectWingRanges as planFromShim
} from '../projection/range.mjs';
import * as contractRangeShim from '../contract/range.mjs';
import * as publicationRangeShim from '../publication/range.mjs';
import { encodeDocument, decodeDocument } from '../publication/codec.mjs';
import { renderStatic } from '../publication/static.mjs';
import { assemblePacket, acceptPacket, inspectPacket } from '../publication/packet.mjs';
import { evaluateContract, ContractFailure } from '../contract/gate.mjs';
import { Inventory } from '../contract/inventory.mjs';
import { Library } from '../workbench/library.mjs';
import { reviewEdition, issueEdition, deliverEdition, deliverHandoff } from '../workbench/review.mjs';
import { publishDirectory, auditDelivery } from '../publication/offline.mjs';
import { runCli } from '../workbench/cli.mjs';
import { baseLibrary, draft, key, samples } from './fixtures.mjs';

const catalogKey = key + '1';
const samplePath = fileURLToPath(new URL('../samples/river-light-r1.json', import.meta.url));

async function sandbox(t) {
  const root = fileURLToPath(new URL('../.runtime/', import.meta.url));
  await mkdir(root, { recursive: true });
  const path = await mkdtemp(join(root, 'range-case-'));
  t.after(async () => {
    await rm(path, { recursive: true, force: true });
  });
  return path;
}

function cellsOf(document) {
  return listCells(document).map(row => row.cell);
}

function rangeCells(document) {
  return cellsOf(document).filter(cell => cell.kind === 'range');
}

test('合同解析区间条款并兼容多种字段命名', async () => {
  const raw = await draft(1);
  const edition = new Edition(raw);
  const contract = edition.contract('catalog');
  assert.equal(contract.ranges.length, 1);
  assert.deepEqual(contract.ranges[0].path, ['sections', 'works', 'units']);
  assert.equal(contract.ranges[0].minimum, 2);
  assert.equal(contract.ranges[0].key, 'units-range');
  assert.equal(contract.ranges[0].kind, 'number');
  assert.equal(contract.ranges[0].mode, 'span');

  const described = describeContract(contract);
  assert.equal(described.ranges[0].label, '展区公开票值区间');

  const badMinimum = await draft(1);
  badMinimum.contracts[0].ranges[0].minimum = 0;
  assert.throws(() => new Edition(badMinimum), error => error instanceof InputError && error.status === 422);

  const duplicateKeys = await draft(1);
  duplicateKeys.contracts[0].ranges.push({
    path: ['sections', 'works', 'units'], minimum: 2, key: 'units-range'
  });
  assert.throws(() => new Edition(duplicateKeys), /区间栏目标识不能重复/);

  const singleObject = await draft(1);
  singleObject.contracts[0].ranges = {
    path: ['sections', 'works', 'units'], minimum: 3, key: 'ticket-span'
  };
  const parsed = new Edition(singleObject).contract('catalog');
  assert.equal(parsed.ranges.length, 1);
  assert.equal(parsed.ranges[0].key, 'ticket-span');
});

test('区间核算按展区遍历授权票值，跨展区同一展品各计一次，零票计入', async () => {
  const edition = new Edition(await draft(1));
  const contract = edition.contract('catalog');
  const plan = collectWingRanges(edition, contract);
  assert.equal(plan.length, 1);
  const [clause] = plan;
  assert.equal(clause.key, 'units-range');
  assert.equal(clause.wings.length, 2);

  const [west, east] = clause.wings;
  assert.deepEqual(west, {
    wingNodeId: 'west',
    wingTitle: '水面',
    index: 0,
    count: 2,
    values: [0, 3],
    total: 3,
    interval: [0, 3],
    minimum: 2,
    published: true
  });
  assert.deepEqual(east, {
    wingNodeId: 'east',
    wingTitle: '岸边',
    index: 1,
    count: 2,
    values: [0, 1],
    total: 1,
    interval: [0, 1],
    minimum: 2,
    published: true
  });

  // 风灯在 west 与 east 重复陈列：每个本区各贡献一次（两个展区的清单都含 0）。
  assert.ok(west.values.includes(0) && east.values.includes(0));
  assert.equal(new Set([...west.values, ...east.values]).size, 3);

  // 内部资料室展区（链接与节点均未公开）不进入核算。
  assert.ok(!clause.wings.some(wing => wing.wingNodeId === 'study'));
  assert.equal(planFromShim, collectWingRanges);
  assert.equal(typeof contractRangeShim.projectReaderDocument, 'function');
  assert.equal(typeof publicationRangeShim.buildReaderDocument, 'function');
});

test('读者投影删除逐件票值并只在达标展区补区间单元格', async () => {
  const edition = new Edition(await draft(1));
  const contract = edition.contract('catalog');
  const composed = composeDocument(edition, contract).document;
  const { document: reader, ranges } = projectReaderDocument(composed, contract);

  const allCells = cellsOf(reader);
  assert.equal(allCells.some(cell => cell.key === 'units'), false);
  const rangesCells = rangeCells(reader);
  assert.equal(rangesCells.length, 2);
  assert.deepEqual(
    rangesCells.map(cell => cell.value.join('-')).sort(),
    ['0-1', '0-3']
  );
  assert.ok(rangesCells.every(cell => cell.key === 'units-range' && cell.kind === 'range'));
  assert.ok(rangesCells.every(cell => cell.label === '展区公开票值区间'));

  // 合同另行要求的展品明细栏目原样装订：四份展签 note 全部保留。
  assert.equal(allCells.filter(cell => cell.key === 'note').length, 4);
  assert.equal(allCells.filter(cell => cell.key === 'title').length >= 6, true);
  assert.ok(allCells.some(cell => cell.key === 'materials'));

  assert.equal(ranges.length, 2);
  assert.ok(ranges.every(report => report.published && report.interval !== null));

  // 严格编解码往返：range 是合法的 disclosure/1 单元格。
  const json = encodeDocument(reader);
  const roundTrip = decodeDocument(json);
  assert.deepEqual(encodeDocument(roundTrip), json);
  assert.equal(cellsOf(roundTrip).filter(cell => cell.kind === 'range').length, 2);

  // 静态 HTML 只出现区间与区间栏目标识，不出现逐件 units 列。
  const html = renderStatic(roundTrip);
  assert.equal((html.match(/data-column="units-range"/g) || []).length, 2);
  assert.equal((html.match(/data-column="units"/g) || []).length, 0);
  assert.ok(html.includes('0–3') && html.includes('0–1'));
  assert.ok(html.includes('石面纹理') && html.includes('回收玻璃'));
  assert.ok(!html.includes('纸灯入柜') && !html.includes('内部记事') && !html.includes('资料准备室'));

  // 包复核以投影读者件为参考可以通过；acceptPacket 不再用逐件供给条款否决。
  const packet = assemblePacket(reader);
  const audit = inspectPacket(contract, reader, packet);
  assert.equal(audit.pass, true);
  const accepted = acceptPacket(contract, reader, packet);
  assert.equal(accepted.checks.every(check => check.pass), true);
  const readerAssessment = evaluateContract(contract, reader);
  assert.equal(readerAssessment.eligible, false);
  assert.ok(readerAssessment.checks.some(check => check.type === 'supply' && check.path.join('/') === 'sections/works/units'));
});

test('未达起刊数的展区不刊区间且逐件票值同样移除，完整校样闸门不变', async () => {
  const raw = await draft(1);
  raw.contracts[0].ranges[0].minimum = 5;
  const edition = new Edition(raw);
  const contract = edition.contract('catalog');

  const plan = collectWingRanges(edition, contract);
  assert.ok(plan[0].wings.every(wing => wing.published === false));
  assert.ok(plan[0].wings.every(wing => wing.count === 2));

  const full = composeDocument(edition, contract).document;
  const fullAssessment = evaluateContract(contract, full);
  assert.equal(fullAssessment.eligible, true);
  assert.equal(new Inventory(full).supplied({ path: ['sections', 'works', 'units'], kind: 'number', minimum: 4 }), 4);

  const projected = projectReaderDocument(full, contract);
  const reader = projected.document;
  assert.equal(rangeCells(reader).length, 0);
  assert.equal(cellsOf(reader).some(cell => cell.key === 'units'), false);
  // 投影报告对未达标展区把刊出区间置空，读者侧不留区间。
  assert.ok(projected.ranges.every(report => report.published === false && report.interval === null));
  // 明细要求仍在完整校样上满足。
  assert.equal(cellsOf(full).filter(cell => cell.key === 'note').length, 4);
});

test('零票展区以 [0,0] 刊出且计入独立展品数', async () => {
  const raw = await draft(1);
  raw.nodes.find(node => node.id === 'stone').values.find(value => value.field === 'units').value = 0;
  const edition = new Edition(raw);
  const contract = edition.contract('catalog');
  const plan = collectWingRanges(edition, contract);
  const east = plan[0].wings.find(wing => wing.wingNodeId === 'east');
  assert.equal(east.count, 2);
  assert.deepEqual(east.values, [0, 0]);
  assert.deepEqual(east.interval, [0, 0]);
  assert.equal(east.published, true);

  const reader = projectReaderDocument(composeDocument(edition, contract).document, contract).document;
  const eastRange = rangeCells(reader).find(cell => JSON.stringify(cell.value) === JSON.stringify([0, 0]));
  assert.ok(eastRange);
  assert.ok(renderStatic(reader).includes('0–0'));
});

test('未获公开许可的票值不进入区间核算，r3 仍可核算公开票值', async () => {
  // r3 只把 stone 的展签 note 置为 unclassified；units 仍全部公开。
  const r3 = new Edition(await draft(3));
  const r3Plan = collectWingRanges(r3, r3.contract('catalog'));
  assert.deepEqual(r3Plan[0].wings.map(w => [w.wingNodeId, w.count, w.interval]), [
    ['west', 2, [0, 3]],
    ['east', 2, [0, 1]]
  ]);
  const r3Full = composeDocument(r3, r3.contract('catalog')).document;
  assert.equal(evaluateContract(r3.contract('catalog'), r3Full).eligible, false);

  // 字典定义不公开：该票值栏目整体不可用，两个展区都核算为 0。
  const noDefinition = await draft(1);
  noDefinition.dictionary.find(d => d.schema === 'work' && d.field === 'units').visibility = 'internal';
  const blockedEdition = new Edition(noDefinition);
  const blockedPlan = collectWingRanges(blockedEdition, blockedEdition.contract('catalog'));
  assert.ok(blockedPlan[0].wings.every(w => w.count === 0 && w.published === false && w.interval === null));
  const blockedReader = projectReaderDocument(
    composeDocument(blockedEdition, blockedEdition.contract('catalog')).document,
    blockedEdition.contract('catalog')
  ).document;
  assert.equal(rangeCells(blockedReader).length, 0);

  // 单件票值取值不公开：风灯的零票在两个展区都被排除。
  const hiddenValue = await draft(1);
  hiddenValue.nodes.find(n => n.id === 'lantern').values.find(v => v.field === 'units').visibility = 'internal';
  const hiddenEdition = new Edition(hiddenValue);
  const hiddenPlan = collectWingRanges(hiddenEdition, hiddenEdition.contract('catalog'));
  assert.deepEqual(hiddenPlan[0].wings.map(w => [w.wingNodeId, w.count, w.values]), [
    ['west', 1, [3]],
    ['east', 1, [1]]
  ]);
  const hiddenReader = projectReaderDocument(
    composeDocument(hiddenEdition, hiddenEdition.contract('catalog')).document,
    hiddenEdition.contract('catalog')
  ).document;
  assert.equal(rangeCells(hiddenReader).length, 0);
  assert.equal(cellsOf(hiddenReader).some(c => c.key === 'units'), false);
});

test('无区间条款的合同投影恒等，简报仍交付全部逐件栏目', async () => {
  const edition = new Edition(await draft(1));
  const bulletin = edition.contract('bulletin');
  assert.deepEqual(bulletin.ranges, []);
  const full = composeDocument(edition, bulletin).document;
  const built = buildReaderDocument(edition, bulletin, { document: full });
  assert.equal(encodeDocument(built.document), encodeDocument(full));
  assert.equal(built.ranges.length, 0);
  assert.equal(new Inventory(built.document).cells, 12);
});

test('端到端签发/交付/离线审计只给区间，r3 被签发闸门拒绝', async t => {
  const folder = join(await sandbox(t), 'reader');
  const lib = await baseLibrary();

  const review = reviewEdition(lib, catalogKey, 'catalog');
  assert.equal(review.assessment.eligible, true);
  assert.equal(review.ranges.length, 1);
  assert.deepEqual(review.ranges[0].wings.map(w => [w.wingNodeId, w.published]), [
    ['west', true], ['east', true]
  ]);
  assert.equal(review.readerOutline.length, review.outline.length);

  const issued = issueEdition(lib, catalogKey, 'catalog', review.token);
  assert.equal(issued.issue.number, 1);
  assert.equal(issued.issue.cells, 26);

  const jsonDelivery = deliverEdition(lib, catalogKey, 'catalog', 'json');
  const delivered = decodeDocument(jsonDelivery.content);
  assert.equal(delivered.format, 'disclosure/1');
  assert.equal(cellsOf(delivered).some(c => c.key === 'units'), false);
  assert.equal(rangeCells(delivered).length, 2);
  assert.deepEqual(
    rangeCells(delivered).map(c => c.value.join('-')).sort(),
    ['0-1', '0-3']
  );
  assert.doesNotMatch(jsonDelivery.content, /"key": "units"/);

  const htmlDelivery = deliverEdition(lib, catalogKey, 'catalog', 'html');
  assert.ok(htmlDelivery.content.includes('data-column="units-range"'));
  assert.ok(!htmlDelivery.content.includes('data-column="units"'));
  assert.ok(htmlDelivery.content.includes('0–3') && htmlDelivery.content.includes('0–1'));

  const bundle = deliverHandoff(lib, catalogKey, 'catalog', 1);
  await publishDirectory(folder, bundle);
  const edition = lib.get(catalogKey);
  const verified = await auditDelivery(folder, { draft: edition, contract: edition.contract('catalog') });
  assert.equal(verified.referenceChecked, true);
  assert.equal(verified.digest, bundle.manifest.digest);

  // 用 r2 底稿核对 r1 的离线包：导言差异导致内容核对失败。
  await assert.rejects(
    auditDelivery(folder, { draft: lib.get(key + '2'), contract: edition.contract('catalog') }),
    error => error.name === 'InputError' && /读者字段与本次公开视图一致|一致/.test(error.message)
  );

  // r3 完整校样不满足明细条款：预检仍给出区间证据，但签发抛 ContractFailure。
  const blockedReview = reviewEdition(lib, key + '3', 'catalog');
  assert.equal(blockedReview.assessment.eligible, false);
  assert.equal(blockedReview.ranges[0].wings.length, 2);
  assert.throws(
    () => issueEdition(lib, key + '3', 'catalog', blockedReview.token),
    error => error instanceof ContractFailure && error.status === 409
  );

  // 简报合同走独立版库，照常签发 12 栏读者文件。
  const bulletinReview = reviewEdition(lib, catalogKey, 'bulletin');
  const bulletinIssue = issueEdition(lib, catalogKey, 'bulletin', bulletinReview.token);
  assert.equal(bulletinIssue.issue.number, 1);
  const bulletinJson = deliverEdition(lib, catalogKey, 'bulletin', 'json');
  assert.equal(new Inventory(decodeDocument(bulletinJson.content)).cells, 12);
});

test('CLI 预检精简结果包含区间核算，details 结果包含完整投影', async () => {
  const condensed = await runCli(
    ['review', '--draft', samplePath, '--contract', 'catalog'],
    samples
  );
  assert.equal(condensed.status, 0);
  assert.equal(condensed.result.eligible, true);
  assert.equal(condensed.result.ranges[0].wings[0].wingTitle, '水面');
  assert.deepEqual(condensed.result.ranges[0].wings[0].interval, [0, 3]);

  const detailed = await runCli(
    ['review', '--draft', samplePath, '--contract', 'catalog', '--details', 'yes'],
    samples
  );
  assert.equal(detailed.status, 0);
  assert.equal(detailed.result.ranges.length, 1);
  assert.equal(detailed.result.rangeReports.length, 2);
  assert.equal(detailed.result.reader.contract, 'catalog');
});
