import { InputError } from '../catalog/shape.mjs';
import { acceptPacket } from './packet.mjs';
import { restoreHistory, timestamp } from './history.mjs';

export class Conflict extends Error {
  constructor(message) {
    super(message);
    this.name = 'Conflict';
    this.status = 409;
  }
}

function summary(record) {
  return {
    number: record.number,
    revision: record.revision,
    digest: record.packet.digest,
    title: record.document.title,
    pages: record.metrics.pages,
    cells: record.metrics.cells,
    issuedAt: record.issuedAt,
    withdrawn: record.withdrawn,
    sizes: { ...record.packet.sizes }
  };
}

export class Shelf {
  #records = new Map();
  #events = [];
  #current = null;
  #generation = 0;

  constructor(editionId, contractId, now) {
    this.editionId = editionId;
    this.contractId = contractId;
    this.now = now;
  }

  static restore(editionId, contractId, now, checkpoint, resolve) {
    const shelf = new Shelf(editionId, contractId, now);
    const history = restoreHistory(checkpoint, (revision, packet) => {
      const { reference, contract } = resolve(revision);
      const accepted = acceptPacket(contract, reference, packet);
      return {
        packet: {
          json: packet.json, html: packet.html, digest: packet.digest,
          sizes: { json: Buffer.byteLength(packet.json), html: Buffer.byteLength(packet.html) }
        },
        document: accepted.document,
        metrics: accepted.assessment.inventory
      };
    });
    shelf.#records = new Map(history.entries.map(record => [record.number, record]));
    shelf.#events = history.events;
    shelf.#current = history.current;
    shelf.#generation = history.generation;
    return shelf;
  }

  fork() {
    const copy = new Shelf(this.editionId, this.contractId, this.now);
    copy.#records = new Map([...this.#records].map(([number, record]) => [number, { ...record }]));
    copy.#events = [...this.#events];
    copy.#current = this.#current;
    copy.#generation = this.#generation;
    return copy;
  }

  checkpoint() {
    return {
      edition: this.editionId,
      contract: this.contractId,
      generation: this.#generation,
      current: this.#current,
      events: this.#events.map(event => ({ ...event })),
      issues: [...this.#records.values()].map(record => ({
        number: record.number,
        revision: record.revision,
        issuedAt: record.issuedAt,
        withdrawn: record.withdrawn,
        packet: structuredClone(record.packet)
      }))
    };
  }

  #assertGeneration(generation) {
    if (generation !== this.#generation) {
      throw new Conflict('版库已改变，请重新预检本期');
    }
  }

  #recordEvent(type, number, previous, at) {
    this.#generation += 1;
    this.#events.push({
      sequence: this.#generation,
      type,
      number,
      previous,
      current: this.#current,
      at
    });
  }

  inspect() {
    return {
      edition: this.editionId,
      contract: this.contractId,
      generation: this.#generation,
      current: this.#current,
      issues: [...this.#records.values()].map(summary).reverse(),
      events: this.#events.map(event => ({ ...event })).reverse()
    };
  }

  issue(edition, contract, reference, packet, generation) {
    this.#assertGeneration(generation);
    if (edition.id !== this.editionId || contract.id !== this.contractId) {
      throw new InputError('shelf', '稿件与版库不匹配');
    }
    const accepted = acceptPacket(contract, reference, packet);
    const current = this.#records.get(this.#current);
    if (current && current.revision === edition.revision && current.packet.digest === packet.digest) {
      return { issue: summary(current), reused: true, generation };
    }
    if (this.#records.size >= 200) {
      throw new Conflict('本合同的本机版库已满');
    }
    const now = timestamp(this.now(), 'issuedAt');
    const number = this.#records.size + 1;
    const entry = {
      number,
      revision: edition.revision,
      packet: structuredClone(packet),
      document: accepted.document,
      metrics: accepted.assessment.inventory,
      issuedAt: now,
      withdrawn: false
    };
    this.#records.set(number, entry);
    const previous = this.#current;
    this.#current = number;
    this.#recordEvent('issue', number, previous, now);
    return { issue: summary(entry), reused: false, generation: this.#generation };
  }

  withdraw(number, generation) {
    this.#assertGeneration(generation);
    const record = this.#records.get(number);
    if (!record || record.withdrawn || this.#current !== number) {
      throw new Conflict('只能撤回版库当前交付的期次');
    }
    const now = timestamp(this.now(), 'withdrawnAt');
    record.withdrawn = true;
    const eligible = [...this.#records.values()].filter(entry => !entry.withdrawn);
    this.#current = eligible.at(-1)?.number ?? null;
    this.#recordEvent('withdraw', number, number, now);
    return this.inspect();
  }

  read(number = this.#current) {
    const record = this.#records.get(number);
    if (!record || record.withdrawn) {
      const error = new Error('该期没有可交付的公开文件');
      error.status = 404;
      throw error;
    }
    return {
      issue: summary(record),
      packet: structuredClone(record.packet),
      document: structuredClone(record.document)
    };
  }
}
