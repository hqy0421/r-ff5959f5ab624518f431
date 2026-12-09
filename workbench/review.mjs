import { InputError } from '../catalog/shape.mjs';
import { describeContract } from '../catalog/terms.mjs';
import { describeViewTree } from '../catalog/views.mjs';
import { ContractFailure, evaluateContract } from '../contract/gate.mjs';
import { explainGaps } from '../contract/gaps.mjs';
import { composeDocument } from '../projection/compose.mjs';
import { buildReaderDocument } from '../projection/range.mjs';
import { pageAt, pageOutline } from '../projection/walk.mjs';
import { fingerprint } from '../publication/codec.mjs';
import { assemblePacket, inspectPacket } from '../publication/packet.mjs';
import { compareDocuments } from '../publication/difference.mjs';
import { inspectDelivery, makeDelivery } from '../publication/delivery.mjs';
import { Conflict } from '../publication/shelf.mjs';

export function prepareEdition(library, key, contractId) {
  const edition = library.get(key);
  const contract = edition.contract(contractId);
  // 编辑预检始终针对完整的公开组合校样：栏目计数、上限与合同供给条款
  // 的口径不因读者区间投影而改变。
  const { document, journal } = composeDocument(edition, contract);
  const assessment = evaluateContract(contract, document);
  // 读者文件是 layered 投影：受区间条款管辖的逐件票值被移除，
  // 达到起刊数的展区只补一个小计区间单元格。
  const readerState = buildReaderDocument(edition, contract, { document });
  const reader = readerState.document;
  const packet = assemblePacket(reader);
  const audit = inspectPacket(contract, reader, packet);
  const shelf = library.shelf(edition, contract.id);
  const timeline = shelf.inspect();
  const token = fingerprint(key, contract.id, packet.digest, String(timeline.generation));
  return {
    edition, contract, document, reader, journal, assessment,
    ranges: readerState.plan,
    rangePlan: readerState.plan, rangeReports: readerState.ranges,
    packet, audit, shelf, timeline, token
  };
}

export function reviewEdition(library, key, contractId) {
  const state = prepareEdition(library, key, contractId);
  const previous = state.timeline.current;
  const difference = previous === null
    ? null
    : compareDocuments(state.shelf.read(previous).document, state.reader);
  const current = state.timeline.issues.find(issue => issue.number === previous);
  return {
    edition: state.edition.summary(),
    contract: describeContract(state.contract),
    layout: describeViewTree(state.edition, state.contract.view),
    assessment: state.assessment,
    ranges: state.rangePlan,
    rangeReports: state.rangeReports,
    reader: state.reader,
    gaps: explainGaps(state.assessment, state.journal),
    journal: state.journal,
    outline: pageOutline(state.document),
    readerOutline: pageOutline(state.reader),
    packet: {
      digest: state.packet.digest,
      sizes: state.packet.sizes,
      checks: state.audit.results
    },
    timeline: state.timeline,
    matchesCurrent: current?.revision === state.edition.revision && current.digest === state.packet.digest,
    difference,
    token: state.token
  };
}

export function issueEdition(library, key, contractId, token) {
  const state = prepareEdition(library, key, contractId);
  if (token !== state.token) {
    throw new Conflict('待签版与最近一次预检不一致');
  }
  // 签发闸门仍以完整公开校样的合同核对为准；区间投影只改变交付文件，
  // 不能用区间替代合同另行要求的展品明细条款。
  if (!state.assessment.eligible) {
    throw new ContractFailure(state.assessment);
  }
  return library.shelf(state.edition, state.contract.id, true).issue(
    state.edition, state.contract, state.reader,
    state.packet, state.timeline.generation
  );
}

export function previewPage(library, key, contractId, position) {
  const state = prepareEdition(library, key, contractId);
  const page = pageAt(state.document, position);
  if (!page) {
    throw new InputError('position', '本次装订没有对应的公开页');
  }
  return {
    title: state.document.title,
    position,
    cells: page.cells,
    groups: page.groups.map(group => ({
      key: group.key,
      label: group.label,
      pages: group.pages.length
    }))
  };
}

export function deliverEdition(library, key, contractId, format, number) {
  const edition = library.get(key);
  const shelf = library.shelf(edition, contractId);
  const record = shelf.read(number);
  return {
    type: format === 'html' ? 'text/html' : 'application/json',
    content: record.packet[format],
    digest: record.packet.digest,
    number: record.issue.number
  };
}

export function deliverHandoff(library, key, contractId, number) {
  const edition = library.get(key);
  const shelf = library.shelf(edition, contractId);
  const record = shelf.read(number);
  const bundle = makeDelivery(record, edition.id, contractId);
  inspectDelivery(bundle);
  return bundle;
}
