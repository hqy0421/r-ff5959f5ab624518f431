import { listCells, walkPages } from '../projection/walk.mjs';

export class Inventory {
  constructor(document) {
    this.paths = new Map();
    this.kinds = new Map();
    this.pages = 0;
    this.cells = 0;
    this.depth = 0;
    this.levels = [];
    for (const { path } of walkPages(document.root)) {
      this.pages += 1;
      this.depth = Math.max(this.depth, path.length);
      this.levels[path.length] = (this.levels[path.length] ?? 0) + 1;
    }
    for (const { cell, path, position } of listCells(document)) {
      this.cells += 1;
      this.kinds.set(cell.kind, (this.kinds.get(cell.kind) ?? 0) + 1);
      const key = path.join('/');
      let slot = this.paths.get(key);
      if (!slot) {
        slot = {
          path,
          counts: new Map(),
          positions: [],
          labels: new Set()
        };
        this.paths.set(key, slot);
      }
      slot.counts.set(cell.kind, (slot.counts.get(cell.kind) ?? 0) + 1);
      slot.positions.push(position);
      slot.labels.add(cell.label);
    }
  }

  supplied(rule) {
    const slot = this.paths.get(rule.path.join('/'));
    return slot?.counts.get(rule.kind) ?? 0;
  }

  columns() {
    return Array.from(this.paths.values(), slot => ({
      path: [...slot.path],
      kinds: Object.fromEntries(slot.counts),
      labels: [...slot.labels],
      occurrences: slot.positions.length,
      first: slot.positions[0]
    }));
  }

  summary() {
    return {
      pages: this.pages,
      cells: this.cells,
      depth: this.depth,
      kinds: Object.fromEntries(this.kinds),
      levels: [...this.levels],
      columns: this.columns()
    };
  }
}
