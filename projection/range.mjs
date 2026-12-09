import { authorizeField, authorizeLinks, authorizePage } from '../policy/access.mjs';

export const RANGE_KIND = 'range';
export const DEFAULT_RANGE_LABEL = '展区公开票值区间';

/**
 * 合同约定的票值区间条款。合同可以用 `ranges` 数组声明多条，
 * 也兼容单条 `range` 对象。每条条款的 path 指向读者树里的票值栏目：
 * 前若干段是展区/作品分组的 as 名，最后一段是票值单元格的 as 名，
 * 例如 ["sections", "works", "units"]。
 */
export function rangeClauses(contract) {
  if (Array.isArray(contract?.ranges)) {
    return contract.ranges;
  }
  if (contract?.range && typeof contract.range === 'object') {
    return [contract.range];
  }
  return [];
}

function bindingByAs(view, as, type) {
  const list = type === 'field' ? view.fields : view.children;
  return list.find(item => item.as === as);
}

function uniqueAs(view, as) {
  return [...view.fields, ...view.children].filter(item => item.as === as).length === 1;
}

function summarize(values) {
  if (!values.length) {
    return { count: 0, total: 0, low: null, high: null, interval: null };
  }
  let low = values[0];
  let high = values[0];
  let total = 0;
  for (const value of values) {
    if (value < low) {
      low = value;
    }
    if (value > high) {
      high = value;
    }
    total += value;
  }
  return { count: values.length, total, low, high, interval: [low, high] };
}

function wingTitle(edition, view, node) {
  const binding = view.fields.find(item => item.as === 'title');
  if (binding) {
    const decision = authorizeField(edition, node, binding);
    if (decision.allowed && typeof decision.cell.value === 'string') {
      return decision.cell.value;
    }
  }
  return node.id;
}

/**
 * 沿合同视图做与 composeDocument 同口径的授权遍历，收集一个展区内
 * 各独立展品的获准公开票值。同一展品节点在本展区内只贡献一次；
 * 值为 0 的票值同样计入供给份数。
 */
function readHostValues(edition, node, view, path, segment, kind) {
  const cellSegment = path.length - 1;
  if (segment === cellSegment) {
    const binding = bindingByAs(view, path[cellSegment], 'field');
    if (!binding || !uniqueAs(view, path[cellSegment])) {
      return [];
    }
    const decision = authorizeField(edition, node, binding);
    if (!decision.allowed || decision.cell.kind !== kind) {
      return [];
    }
    return [{ nodeId: node.id, value: decision.cell.value }];
  }
  const as = path[segment];
  const binding = bindingByAs(view, as, 'branch');
  if (!binding || !uniqueAs(view, as)) {
    return [];
  }
  const collected = [];
  const seenNodes = new Set();
  for (const link of authorizeLinks(node, binding)) {
    if (!link.allowed) {
      continue;
    }
    const page = authorizePage(edition, link.target, binding.view);
    if (!page.allowed) {
      continue;
    }
    // 同一件展品在同一展区内重复陈列时只贡献一次。
    if (seenNodes.has(page.node.id)) {
      continue;
    }
    seenNodes.add(page.node.id);
    collected.push(...readHostValues(
      edition, page.node, page.view, path, segment + 1, kind
    ));
  }
  return collected;
}

/**
 * 以底稿身份为准核算每条区间条款下每个展区的独立展品数、票值清单与区间。
 * 这是编辑预检/审查使用的依据；读者投影只使用其中的刊出结论。
 */
export function collectWingRanges(edition, contract) {
  const clauses = rangeClauses(contract);
  const rootNode = edition.node(edition.root);
  const rootView = edition.view(contract.view);
  return clauses.map(clause => {
    const wings = [];
    if (rootNode.status === 'found' && rootView.status === 'found') {
      const binding = bindingByAs(rootView.item, clause.path[0], 'branch');
      if (binding && uniqueAs(rootView.item, clause.path[0])) {
        const seenWings = new Set();
        for (const link of authorizeLinks(rootNode.item, binding)) {
          if (!link.allowed) {
            continue;
          }
          const page = authorizePage(edition, link.target, binding.view);
          if (!page.allowed) {
            continue;
          }
          if (seenWings.has(page.node.id)) {
            continue;
          }
          seenWings.add(page.node.id);
          const hosts = readHostValues(
            edition, page.node, page.view, clause.path, 1, clause.kind
          );
          const byWork = new Map();
          for (const host of hosts) {
            if (!byWork.has(host.nodeId)) {
              byWork.set(host.nodeId, host.value);
            }
          }
          const values = [...byWork.values()];
          const stats = summarize(values);
          wings.push({
            wingNodeId: page.node.id,
            wingTitle: wingTitle(edition, page.view, page.node),
            index: wings.length,
            count: byWork.size,
            values,
            total: stats.total,
            interval: stats.interval,
            minimum: clause.minimum,
            published: byWork.size >= clause.minimum
          });
        }
      }
    }
    return { ...clause, wings };
  });
}

function descendHostPages(wingPage, middleKeys) {
  let pages = [wingPage];
  for (const key of middleKeys) {
    const next = [];
    for (const page of pages) {
      const group = page.groups.find(entry => entry.key === key);
      if (group) {
        next.push(...group.pages);
      }
    }
    pages = next;
  }
  return pages;
}

function removeTicketCells(page, cellKey, kind) {
  const values = [];
  const kept = [];
  for (const cell of page.cells) {
    if (cell.key === cellKey && cell.kind === kind) {
      values.push(cell.value);
    } else {
      kept.push(cell);
    }
  }
  page.cells = kept;
  return values;
}

function pruneEmptyPages(page) {
  for (const group of page.groups) {
    group.pages = group.pages.map(pruneEmptyPages).filter(Boolean);
  }
  page.groups = page.groups.filter(group => group.pages.length > 0);
  return page.cells.length > 0 || page.groups.length > 0 ? page : null;
}

function rangeCell(clause, values) {
  const stats = summarize(values);
  return {
    key: clause.key,
    label: clause.label,
    kind: RANGE_KIND,
    value: [stats.low, stats.high]
  };
}

function reportForWing(clause, wingKey, wingIndex, wingPage, values) {
  const stats = summarize(values);
  const published = stats.count >= clause.minimum;
  return {
    key: clause.key,
    label: clause.label,
    path: [...clause.path],
    wingKey,
    wingIndex,
    wingTitle: wingPage?.cells.find(cell => cell.key === 'title')?.value ?? wingKey,
    count: stats.count,
    values,
    total: stats.total,
    minimum: clause.minimum,
    published,
    interval: published ? stats.interval : null
  };
}

/**
 * 生成读者文件投影：删除参加区间计算的逐件票值单元格，
 * 仅在达到起刊数的展区页上补一个区间单元格。未达起刊数的展区
 * 既不刊区间，也不保留逐件票值。其它栏目原样保留。
 */
export function projectReaderDocument(document, contract) {
  if (!document || !document.root) {
    return { document, ranges: [] };
  }
  const doc = structuredClone(document);
  const ranges = [];
  for (const clause of rangeClauses(contract)) {
    if (clause.path.length === 1) {
      const values = removeTicketCells(doc.root, clause.path[0], clause.kind);
      const report = reportForWing(clause, '', -1, doc.root, values);
      if (report.published) {
        doc.root.cells.push(rangeCell(clause, values));
      }
      ranges.push(report);
      continue;
    }
    const wingKey = clause.path[0];
    const cellKey = clause.path[clause.path.length - 1];
    const middleKeys = clause.path.slice(1, -1);
    const wingGroup = doc.root.groups.find(group => group.key === wingKey);
    if (!wingGroup) {
      continue;
    }
    wingGroup.pages.forEach((wingPage, wingIndex) => {
      const hosts = middleKeys.length ? descendHostPages(wingPage, middleKeys) : [wingPage];
      const values = [];
      for (const host of hosts) {
        values.push(...removeTicketCells(host, cellKey, clause.kind));
      }
      const report = reportForWing(clause, wingKey, wingIndex, wingPage, values);
      if (report.published) {
        wingPage.cells.push(rangeCell(clause, values));
      }
      ranges.push(report);
    });
  }
  doc.root = pruneEmptyPages(doc.root);
  return { document: doc, ranges };
}

/** 装订 + 区间核算 + 读者投影的一站式入口。 */
export function buildReaderDocument(edition, contract, composed) {
  const plan = collectWingRanges(edition, contract);
  const projected = projectReaderDocument(composed.document, contract);
  return { document: projected.document, ranges: projected.ranges, plan };
}

// 便于按不同命名习惯引用同一套核算入口。
export const buildRanges = collectWingRanges;
export const computeWingRanges = collectWingRanges;
export const computeRangePlan = collectWingRanges;
export const planRanges = collectWingRanges;
export const rangePlan = collectWingRanges;
export const summarizeWingRanges = collectWingRanges;
export const applyRangeProjection = projectReaderDocument;
export const applyReaderProjection = projectReaderDocument;
export const projectRanges = projectReaderDocument;
export const projectReader = projectReaderDocument;
export const readerProjection = projectReaderDocument;
export const formatTicketRange = value => summarize(value).interval;
