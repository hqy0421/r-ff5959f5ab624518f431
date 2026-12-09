import { mkdir, readFile, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { InputError } from '../catalog/shape.mjs';
import { composeDocument } from '../projection/compose.mjs';
import { projectReaderDocument } from '../projection/range.mjs';
import { acceptPacket, assemblePacket } from './packet.mjs';
import { inspectDelivery } from './delivery.mjs';
import { decodeDocument } from './codec.mjs';

const manifestName = 'delivery.json';
const readerNames = ['index.html', 'edition.json'];

function requireMatchingOutput(parts) {
  const document = decodeDocument(parts.json);
  const expected = assemblePacket(document);
  if (expected.json !== parts.json || expected.html !== parts.html) {
    throw new InputError('handoff', '静态预览与标准读者 JSON 未能互证');
  }
  return expected;
}

function receipt(checked, packet) {
  return {
    edition: checked.edition,
    contract: checked.contract,
    number: checked.number,
    digest: packet.digest,
    sizes: packet.sizes,
    files: [...readerNames, manifestName]
  };
}

export async function publishDirectory(directory, bundle) {
  const checked = inspectDelivery(bundle);
  const packet = requireMatchingOutput(checked);
  await mkdir(directory);
  const written = [];
  try {
    for (const [name, contents] of [
      [readerNames[0], checked.html],
      [readerNames[1], checked.json],
      [manifestName, JSON.stringify(bundle.manifest, null, 2) + '\n']
    ]) {
      const path = join(directory, name);
      written.push(path);
      await writeFile(path, contents, { encoding: 'utf8', flag: 'wx' });
    }
  } catch (error) {
    for (const path of written) {
      await unlink(path).catch(() => {});
    }
    await rmdir(directory).catch(() => {});
    throw error;
  }
  return { directory, ...receipt(checked, packet) };
}

async function readDeliveryFile(directory, name, limit) {
  const path = join(directory, name);
  const stats = await stat(path);
  if (!stats.isFile() || stats.size > limit) {
    throw new InputError('delivery.' + name, '超出离线读者文件的工作范围');
  }
  return readFile(path, 'utf8');
}

async function readManifest(directory) {
  const text = await readDeliveryFile(directory, manifestName, 4096);
  try {
    return JSON.parse(text);
  } catch {
    throw new InputError('delivery', '未找到有效的交付登记');
  }
}

export async function auditDelivery(directory, reference) {
  const [manifest, html, json] = await Promise.all([
    readManifest(directory),
    readDeliveryFile(directory, readerNames[0], 24000000),
    readDeliveryFile(directory, readerNames[1], 16000000)
  ]);
  const checked = inspectDelivery({
    manifest,
    files: [
      { name: readerNames[0], text: html },
      { name: readerNames[1], text: json }
    ]
  });
  const packet = requireMatchingOutput(checked);
  if (reference) {
    const { draft, contract } = reference;
    if (checked.edition !== draft.id || checked.contract !== contract.id) {
      throw new InputError('handoff', '离线版不属于选定的底稿和合同');
    }
    const composed = composeDocument(draft, contract);
    const planned = projectReaderDocument(composed.document, contract).document;
    acceptPacket(contract, planned, packet);
  }
  return {
    ...receipt(checked, packet),
    referenceChecked: Boolean(reference)
  };
}
