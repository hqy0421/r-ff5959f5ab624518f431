import { readFile } from 'node:fs/promises';
import { Library } from '../workbench/library.mjs';
export const samples = new URL('../samples/', import.meta.url);
export async function draft(revision = 1) {
  return JSON.parse(await readFile(new URL('river-light-r' + revision + '.json', samples), 'utf8'));
}
export async function baseLibrary() {
  const library = new Library(() => '2026-12-08T10:00:00.000Z');
  for (const n of [1, 2, 3]) {
    library.add(await draft(n));
  }
  return library;
}
export const key = 'river-light@';
