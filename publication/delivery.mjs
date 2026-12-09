import { InputError, identifier, integerAt, listAt, objectAt } from '../catalog/shape.mjs';
import { decodeDocument, fingerprint } from './codec.mjs';

const files = new Map([
  ['index.html', 'text/html;charset=utf-8'],
  ['edition.json', 'application/json;charset=utf-8']
]);

export function makeDelivery(record, edition, contract) {
  return {
    manifest: {
      format: 'disclosure-offline/1',
      edition,
      contract,
      number: record.issue.number,
      digest: record.packet.digest
    },
    files: [
      { name: 'index.html', text: record.packet.html },
      { name: 'edition.json', text: record.packet.json }
    ]
  };
}

export function inspectDelivery(input) {
  const raw = objectAt(input, 'delivery');
  const manifest = objectAt(raw.manifest, 'delivery.manifest');
  const format = manifest.format;
  if (format !== 'disclosure-offline/1') {
    throw new InputError('delivery.format', '未知离线发行封装');
  }
  const edition = identifier(manifest.edition, 'delivery.edition');
  const contract = identifier(manifest.contract, 'delivery.contract');
  const number = integerAt(manifest.number, 'delivery.number', 1, 200);
  const contents = new Map();
  for (const item of listAt(raw.files, 'delivery.files', files.size)) {
    const file = objectAt(item, 'delivery.file');
    if (!files.has(file.name) || contents.has(file.name) || typeof file.text !== 'string') {
      throw new InputError('delivery.files', '只接受两份不同的读者文件');
    }
    contents.set(file.name, file.text);
  }
  if (contents.size !== files.size) {
    throw new InputError('delivery.files', '缺少静态页或读者 JSON');
  }
  const json = contents.get('edition.json');
  const html = contents.get('index.html');
  const parsed = decodeDocument(json);
  if (parsed.contract !== contract || fingerprint(json, html) !== manifest.digest) {
    throw new InputError('delivery', '两份文件与封装登记不同');
  }
  return { edition, contract, number, json, html };
}

export function downloadName(bundle) {
  const { edition, contract, number } = bundle.manifest;
  return edition + '-' + contract + '-' + number + '.disclosure.json';
}
