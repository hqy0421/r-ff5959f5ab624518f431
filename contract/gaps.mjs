function prefixMatches(prefix, path) {
  return prefix.length <= path.length && prefix.every((part, index) => path[index] === part);
}

function groupEvidence(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.location, row.reason]);
    const previous = groups.get(key);
    if (previous) {
      previous.count += row.count;
    } else {
      groups.set(key, { ...row });
    }
  }
  return [...groups.values()].sort((left, right) => {
    if (left.count !== right.count) {
      return right.count - left.count;
    }
    return left.location.localeCompare(right.location);
  });
}

function missingSupply(check, journal, columns) {
  const rows = [];
  const names = new Map(journal.reasons.map(reason => [reason.code, reason.description]));
  for (const event of journal.events) {
    if (event.action !== 'hold') {
      continue;
    }
    if (!prefixMatches(event.path, check.path)) {
      continue;
    }
    rows.push({
      location: event.occurrence.join(' / ') || '封面',
      reason: names.get(event.reason) ?? event.reason,
      count: 1
    });
  }
  const column = columns.find(item => item.path.join('/') === check.path.join('/'));
  if (column) {
    for (const [kind, count] of Object.entries(column.kinds)) {
      if (kind !== check.kind) {
        rows.push({
          location: check.path.join(' / '),
          reason: '实收类型为 ' + kind,
          count
        });
      }
    }
  }
  return {
    explanation: '本栏目尚缺 ' + (check.limit - check.actual) + ' 个 ' + check.kind,
    evidence: groupEvidence(rows)
  };
}

function excessCells(check, inventory) {
  const rows = inventory.columns.map(column => ({
    location: column.path.join(' / '),
    reason: '公开格占用',
    count: column.occurrences
  }));
  return {
    explanation: '公开格数比合同多 ' + (check.actual - check.limit) + ' 个',
    evidence: groupEvidence(rows)
  };
}

function excessDepth(check, inventory) {
  const rows = [];
  for (const [depth, pages] of inventory.levels.entries()) {
    if (depth > check.limit && pages) {
      rows.push({
        location: '层级 ' + depth,
        reason: '位于约定深度之外的页',
        count: pages
      });
    }
  }
  return {
    explanation: '最深公开页超过约定 ' + (check.actual - check.limit) + ' 层',
    evidence: rows
  };
}

export function explainGaps(assessment, journal) {
  const output = [];
  for (const check of assessment.checks) {
    if (check.pass) {
      continue;
    }
    let detail;
    switch (check.type) {
      case 'supply':
        detail = missingSupply(check, journal, assessment.inventory.columns);
        break;
      case 'cells':
        detail = excessCells(check, assessment.inventory);
        break;
      case 'depth':
        detail = excessDepth(check, assessment.inventory);
        break;
      case 'nonempty':
        detail = {
          explanation: '没有可交付的栏目',
          evidence: journal.reasons.map(reason => ({
            location: '全刊', reason: reason.description, count: reason.count
          }))
        };
        break;
      default:
        detail = {
          explanation: String(check.actual) + ' 与 ' + String(check.limit) + ' 不符',
          evidence: []
        };
    }
    output.push({ label: check.label, type: check.type, ...detail });
  }
  return output;
}
