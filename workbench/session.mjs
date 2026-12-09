import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, stat, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { InputError } from '../catalog/shape.mjs';
import { Library } from './library.mjs';

const maxBytes = 64000000;

export class MemorySession {
  constructor(library) {
    this.library = library;
  }

  read() {
    return this.library;
  }

  async mutate(operation) {
    return operation(this.library);
  }
}

async function previousSession(file) {
  let size;
  try {
    size = (await stat(file)).size;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
  if (size > maxBytes) {
    throw new InputError('session', '本地版库超过会话容量');
  }
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new InputError('session', '本地版库无法读取为 JSON');
    }
    throw error;
  }
}

async function replaceSession(file, state) {
  const content = JSON.stringify(state);
  if (Buffer.byteLength(content) > maxBytes) {
    throw new InputError('session', '本地版库已满，本次更改未保存');
  }
  await mkdir(dirname(file), { recursive: true });
  const staging = file + '.' + randomUUID() + '.tmp';
  try {
    const handle = await open(staging, 'wx');
    try {
      await handle.writeFile(content, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(staging, file);
  } catch (error) {
    await unlink(staging).catch(() => {});
    throw error;
  }
}

export class FileSession {
  #tail = Promise.resolve();
  #library;

  constructor(file, library) {
    this.file = file;
    this.#library = library;
  }

  static async load(file, samples) {
    const saved = await previousSession(file);
    const library = saved === undefined ? samples : Library.restore(saved, samples.now);
    return new FileSession(file, library);
  }

  read() {
    return this.#library;
  }

  mutate(operation) {
    const commit = this.#tail.then(async () => {
      const candidate = this.#library.fork();
      const result = await operation(candidate);
      await replaceSession(this.file, candidate.checkpoint());
      this.#library = candidate;
      return result;
    });
    this.#tail = commit.catch(() => {});
    return commit;
  }
}
