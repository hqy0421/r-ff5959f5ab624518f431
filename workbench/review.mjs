import { InputError } from '../catalog/shape.mjs';
import { describeContract } from '../catalog/terms.mjs';
import { describeViewTree } from '../catalog/views.mjs';
import { evaluateContract } from '../contract/gate.mjs';
import { explainGaps } from '../contract/gaps.mjs';
import { composeDocument } from '../projection/compose.mjs';
import { pageAt, pageOutline } from '../projection/walk.mjs';
import { fingerprint } from '../publication/codec.mjs';
import { assemblePacket, inspectPacket } from '../publication/packet.mjs';
import { compareDocuments } from '../publication/difference.mjs';
import { inspectDelivery, makeDelivery } from '../publication/delivery.mjs';
import { Conflict } from '../publication/shelf.mjs';

export function prepareEdition(library, key, contractId) {
  const edition = library.get(key);
  const contract = edition.contract(contractId);
  const { document, journal } = composeDocument(edition, contract);
  const assessment = evaluateContract(contract, document);
  const packet = assemblePacket(document);
  const audit = inspectPacket(contract, document, packet);
  const shelf = library.shelf(edition, contract.id);
  const timeline = shelf.inspect();
  const token = fingerprint(key, contract.id, packet.digest, String(timeline.generation));
  return {
    edition, contract, document, journal, assessment,
    packet, audit, shelf, timeline, token
  };
}

export function reviewEdition(library, key, contractId) {
  const state = prepareEdition(library, key, contractId);
  const previous = state.timeline.current;
  const difference = previous === null
    ? null
    : compareDocuments(state.shelf.read(previous).document, state.document);
  const current = state.timeline.issues.find(issue => issue.number === previous);
  return {
    edition: state.edition.summary(),
    contract: describeContract(state.contract),
    layout: describeViewTree(state.edition, state.contract.view),
    assessment: state.assessment,
    gaps: explainGaps(state.assessment, state.journal),
    journal: state.journal,
    outline: pageOutline(state.document),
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
  return library.shelf(state.edition, state.contract.id, true).issue(
    state.edition, state.contract, state.document,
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
