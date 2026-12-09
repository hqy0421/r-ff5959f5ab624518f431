import {
  InputError, identifier, integerAt, kindAt, memberAt, objectAt, pathAt,
  plainText, readRows
} from './shape.mjs';

function readMinimum(row, location) {
  return {
    path: pathAt(row.path, location + '.path'),
    kind: kindAt(row.kind, location + '.kind'),
    minimum: integerAt(row.minimum, location + '.minimum', 1, 5000)
  };
}

export const DEFAULT_RANGE_LABEL = '展区公开票值区间';

export function readRangeClause(row, location) {
  objectAt(row, location);
  const path = pathAt(row.path ?? row.column, location + '.path');
  const minimum = integerAt(
    row.minimum ?? row.threshold ?? row.startMinimum,
    location + '.minimum',
    1,
    5000
  );
  const label = row.label === undefined
    ? DEFAULT_RANGE_LABEL
    : plainText(row.label, location + '.label', 100);
  const keySource = row.key ?? row.as ?? row.output;
  const key = keySource === undefined
    ? path[path.length - 1] + '-range'
    : identifier(keySource, location + '.key');
  const kind = kindAt(row.kind ?? 'number', location + '.kind');
  const mode = row.mode === undefined
    ? 'span'
    : memberAt(row.mode, ['span', 'sum'], location + '.mode');
  return { path, minimum, label, key, kind, mode };
}

export function readRangeClauses(contract, location) {
  const raw = contract.ranges ?? contract.range;
  if (raw === undefined) {
    return [];
  }
  const clauses = Array.isArray(raw)
    ? readRows(raw, location + '.ranges', readRangeClause, 40)
    : [readRangeClause(raw, location + '.ranges[0]')];
  const keys = new Set();
  for (const clause of clauses) {
    if (keys.has(clause.key)) {
      throw new InputError(location + '.ranges', '区间栏目标识不能重复');
    }
    keys.add(clause.key);
  }
  return clauses;
}

export function readContracts(raw) {
  return readRows(raw, 'contracts', (row, location) => {
    const limits = objectAt(row.limits, location + '.limits');
    const requirements = readRows(
      row.requirements, location + '.requirements', readMinimum, 80
    );
    const paths = new Set();
    for (const rule of requirements) {
      const key = rule.path.join('/');
      if (paths.has(key)) {
        throw new InputError(location, '同一栏目不能有两项独立最低数量');
      }
      paths.add(key);
    }
    return {
      id: identifier(row.id, location + '.id'),
      label: plainText(row.label, location + '.label', 100),
      view: identifier(row.view, location + '.view'),
      requirements,
      ranges: readRangeClauses(row, location),
      limits: {
        cells: integerAt(limits.cells, location + '.limits.cells', 1, 5000),
        depth: integerAt(limits.depth, location + '.limits.depth', 0, 15)
      }
    };
  }, 100);
}

export function describeContract(contract) {
  return {
    id: contract.id,
    label: contract.label,
    view: contract.view,
    limits: { ...contract.limits },
    requirements: contract.requirements.map(rule => ({
      path: [...rule.path],
      kind: rule.kind,
      minimum: rule.minimum
    })),
    ranges: (contract.ranges ?? []).map(clause => ({
      path: [...clause.path],
      minimum: clause.minimum,
      label: clause.label,
      key: clause.key,
      kind: clause.kind,
      mode: clause.mode
    }))
  };
}
