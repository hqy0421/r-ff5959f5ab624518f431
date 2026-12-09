import {
  InputError, integerAt, listAt, memberAt, objectAt
} from '../catalog/shape.mjs';

function issueNumber(raw, location, entries, optional = false) {
  if (raw === null && optional) {
    return null;
  }
  return integerAt(raw, location, 1, entries.length);
}

function chronology(raw, entries) {
  const events = listAt(raw, 'history.events', entries.length * 2);
  const active = [];
  const withdrawn = new Set();
  let issued = 0;
  const out = [];
  for (const [index, rawEvent] of events.entries()) {
    const location = 'history.events[' + index + ']';
    const event = objectAt(rawEvent, location);
    const sequence = integerAt(event.sequence, location + '.sequence', index + 1, index + 1);
    const type = memberAt(event.type, ['issue', 'withdraw'], location + '.type');
    const number = issueNumber(event.number, location + '.number', entries);
    const previous = issueNumber(event.previous, location + '.previous', entries, true);
    const current = issueNumber(event.current, location + '.current', entries, true);
    const at = timestamp(event.at, location + '.at');
    if (previous !== (active.at(-1) ?? null)) {
      throw new InputError(location, '上一步在刊指针与操作前记录不同');
    }
    if (type === 'issue') {
      issued += 1;
      if (number !== issued || at !== entries[number - 1].issuedAt) {
        throw new InputError(location, '签发顺序或时间不匹配');
      }
      active.push(number);
    } else {
      if (number !== active.at(-1)) {
        throw new InputError(location, '撤回记录不是操作前在刊期次');
      }
      withdrawn.add(active.pop());
    }
    if (current !== (active.at(-1) ?? null)) {
      throw new InputError(location, '在刊指针与期次历史不同');
    }
    out.push({ sequence, type, number, previous, current, at });
  }
  if (issued !== entries.length) {
    throw new InputError('history.events', '有期次缺少签发记录');
  }
  for (const entry of entries) {
    if (entry.withdrawn !== withdrawn.has(entry.number)) {
      throw new InputError('history.issues', '撤回标记与交付历史不同');
    }
  }
  return out;
}

export function timestamp(raw, location) {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(raw)) {
    throw new InputError(location, '发行时间不是 UTC 时间');
  }
  const parsed = new Date(raw);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString() !== raw) {
    throw new InputError(location, '发行时间无效');
  }
  return raw;
}

export function restoreHistory(input, acceptIssue) {
  const raw = objectAt(input, 'history');
  const entries = listAt(raw.issues, 'history.issues', 200).map((item, index) => {
    const location = 'history.issues[' + index + ']';
    const row = objectAt(item, location);
    const number = integerAt(row.number, location + '.number', index + 1, index + 1);
    const revision = integerAt(row.revision, location + '.revision', 1, 1000000);
    const issuedAt = timestamp(row.issuedAt, location + '.issuedAt');
    const withdrawn = memberAt(row.withdrawn, [true, false], location + '.withdrawn');
    const { packet, document, metrics } = acceptIssue(revision, objectAt(row.packet, location + '.packet'));
    return { number, revision, issuedAt, withdrawn, packet, document, metrics };
  });
  const events = chronology(raw.events, entries);
  const generation = integerAt(raw.generation, 'history.generation', events.length, events.length);
  const current = issueNumber(raw.current, 'history.current', entries, true);
  if (current !== (events.at(-1)?.current ?? null)) {
    throw new InputError('history.current', '在刊指针与最后一次操作不同');
  }
  return { entries, events, generation, current };
}
