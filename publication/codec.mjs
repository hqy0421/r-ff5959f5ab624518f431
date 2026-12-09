import { createHash } from 'node:crypto';
import {
  InputError, identifier, kindAt, listAt, objectAt, plainText
} from '../catalog/shape.mjs';
import { inspectValue } from '../policy/values.mjs';

function exactKeys(row, names, location) {
  objectAt(row, location);
  const keys = Object.keys(row);
  if (keys.length !== names.length || keys.some(key => !names.includes(key))) {
    throw new InputError(location, '读者文件有缺漏或合同之外的属性');
  }
}

function readCell(raw, path) {
  exactKeys(raw, ['key', 'label', 'kind', 'value'], path);
  const kind = kindAt(raw.kind, path);
  const value = inspectValue(kind, raw.value);
  if (!value.ok) {
    throw new InputError(path, '读者取值与声明不一致');
  }
  return {
    key: identifier(raw.key, path),
    label: plainText(raw.label, path, 100),
    kind,
    value: value.value
  };
}

function readPage(raw, path, depth, budget) {
  exactKeys(raw, ['cells', 'groups'], path);
  budget.pages += 1;
  if (depth > 16 || budget.pages > 2500) {
    throw new InputError(path, '读者文件超出单期页数或深度');
  }
  const names = new Set();
  const reserve = key => {
    if (names.has(key)) {
      throw new InputError(path, '同页出现未决栏目');
    }
    names.add(key);
  };
  const cells = listAt(raw.cells, path, 100).map((entry, index) => {
    const cell = readCell(entry, path + '.cells[' + index + ']');
    reserve(cell.key);
    return cell;
  });
  const groups = listAt(raw.groups, path, 40).map((entry, index) => {
    const location = path + '.groups[' + index + ']';
    exactKeys(entry, ['key', 'label', 'pages'], location);
    const key = identifier(entry.key, location);
    reserve(key);
    const pages = listAt(entry.pages, location, 150).map((page, pageIndex) =>
      readPage(page, location + '.pages[' + pageIndex + ']', depth + 1, budget)
    );
    if (!pages.length) {
      throw new InputError(location, '空展区不能进入读者文件');
    }
    return {
      key,
      label: plainText(entry.label, location, 100),
      pages
    };
  });
  if (!cells.length && !groups.length) {
    throw new InputError(path, '空白页不能进入读者文件');
  }
  return { cells, groups };
}

export function normalizeDocument(raw) {
  exactKeys(raw, ['format', 'contract', 'title', 'root'], 'document');
  if (raw.format !== 'disclosure/1') {
    throw new InputError('format', '未知读者文件格式');
  }
  return {
    format: raw.format,
    contract: identifier(raw.contract, 'document.contract'),
    title: plainText(raw.title, 'document.title', 100),
    root: raw.root === null ? null : readPage(raw.root, 'root', 0, { pages: 0 })
  };
}

export function encodeDocument(document) {
  return JSON.stringify(normalizeDocument(document), null, 2) + '\n';
}

export function decodeDocument(content) {
  if (typeof content !== 'string' || Buffer.byteLength(content) > 16000000) {
    throw new InputError('file', '文件不是可处理的单期 JSON 文本');
  }
  let document;
  try {
    document = JSON.parse(content);
  } catch {
    throw new InputError('file', '读者 JSON 未能解析');
  }
  return normalizeDocument(document);
}

export function fingerprint(...parts) {
  const hash = createHash('sha256');
  for (const part of parts) {
    const data = Buffer.from(part, 'utf8');
    hash.update(String(data.length) + ':');
    hash.update(data);
  }
  return hash.digest('hex');
}
