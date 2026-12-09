import { readdir, readFile } from 'node:fs/promises';
import { Edition } from '../catalog/edition.mjs';
import { InputError, identifier, listAt, objectAt } from '../catalog/shape.mjs';
import { composeDocument } from '../projection/compose.mjs';
import { projectReaderDocument } from '../projection/range.mjs';
import { Shelf, Conflict } from '../publication/shelf.mjs';

export class Library {
  #editions = new Map();
  #inputs = new Map();
  #shelves = new Map();

  constructor(now = () => new Date().toISOString()) {
    this.now = now;
  }

  static restore(raw, now) {
    const input = objectAt(raw, 'session');
    if (input.format !== 'disclosure-session/1') {
      throw new InputError('session', '未知本地版库格式');
    }
    const library = new Library(now);
    for (const edition of listAt(input.editions, 'session.editions', 80)) {
      library.add(edition);
    }
    for (const item of listAt(input.shelves, 'session.shelves', 8000)) {
      const row = objectAt(item, 'session.shelf');
      const editionId = identifier(row.edition, 'session.shelf.edition');
      const contractId = identifier(row.contract, 'session.shelf.contract');
      const key = editionId + '/' + contractId;
      if (library.#shelves.has(key) || !row.issues?.length) {
        throw new InputError('session.shelves', '存在重号或空版库');
      }
      const shelf = Shelf.restore(editionId, contractId, now, row, revision => {
        const edition = library.get(editionId + '@' + revision);
        const contract = edition.contract(contractId);
        // 重启校验必须按签发时的读者投影重建参考件，否则区间版读者包
        // 会与完整校样参考件的内容核对不一致。
        const composed = composeDocument(edition, contract);
        const reference = projectReaderDocument(composed.document, contract).document;
        return { contract, reference };
      });
      library.#shelves.set(key, shelf);
    }
    return library;
  }

  fork() {
    const copy = new Library(this.now);
    copy.#editions = new Map(this.#editions);
    copy.#inputs = new Map(this.#inputs);
    copy.#shelves = new Map([...this.#shelves].map(([key, shelf]) => [key, shelf.fork()]));
    return copy;
  }

  checkpoint() {
    const shelves = [];
    for (const shelf of this.#shelves.values()) {
      const saved = shelf.checkpoint();
      if (saved.issues.length) {
        shelves.push(saved);
      }
    }
    return {
      format: 'disclosure-session/1',
      editions: structuredClone([...this.#inputs.values()]),
      shelves
    };
  }

  add(raw) {
    const edition = new Edition(raw);
    const key = edition.id + '@' + edition.revision;
    if (this.#editions.has(key)) {
      throw new Conflict('该底稿修次已装订，请使用新的修次');
    }
    if (this.#editions.size >= 80) {
      throw new InputError('library', '本次编辑会话的底稿已满');
    }
    this.#editions.set(key, edition);
    this.#inputs.set(key, structuredClone(raw));
    return { key, ...edition.summary() };
  }

  get(key) {
    const edition = this.#editions.get(key);
    if (!edition) {
      const error = new Error('未找到这个底稿修次');
      error.status = 404;
      throw error;
    }
    return edition;
  }

  list() {
    const entries = [];
    for (const [key, edition] of this.#editions) {
      entries.push({ key, ...edition.summary() });
    }
    entries.sort((left, right) => {
      if (left.id === right.id) {
        return left.revision - right.revision;
      }
      return left.id.localeCompare(right.id);
    });
    return entries;
  }

  shelf(edition, contractId, create = false) {
    edition.contract(contractId);
    const key = edition.id + '/' + contractId;
    let shelf = this.#shelves.get(key);
    if (!shelf) {
      shelf = new Shelf(edition.id, contractId, this.now);
      if (create) {
        this.#shelves.set(key, shelf);
      }
    }
    return shelf;
  }
}

export async function sampleLibrary(directory) {
  const library = new Library();
  const files = await readdir(directory, { withFileTypes: true });
  const inputs = files.filter(file => file.isFile() && file.name.endsWith('.json'));
  inputs.sort((left, right) => left.name.localeCompare(right.name));
  for (const file of inputs) {
    const path = new URL(file.name, directory);
    const raw = await readFile(path, 'utf8');
    library.add(JSON.parse(raw));
  }
  if (!inputs.length) {
    throw new InputError('library', '本地样本目录为空');
  }
  return library;
}
