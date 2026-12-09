import {
  element, externalLink, heading, paragraph, pathLabel, resource,
  stat, statusBadge, table
} from './dom.mjs';

function overview(review, selection) {
  const section = element('section', 'summary');
  const title = element('div', 'section-title');
  title.append(
    heading(2, review.contract.label),
    statusBadge(review.assessment.eligible, '可签发', '暂缓签发')
  );
  const stats = element('dl', 'stats');
  const inventory = review.assessment.inventory;
  stats.append(
    stat('公开页面', inventory.pages),
    stat('已披露字段', inventory.cells),
    stat('已隔离或省略', review.journal.withheld),
    stat('最深层级', inventory.depth)
  );
  const proof = externalLink('打开静态校样', resource('/api/proof', selection));
  section.append(title, stats, proof);
  return section;
}

function checkTable(review) {
  const section = element('section', 'card');
  section.append(heading(3, '合同核对'));
  const rows = review.assessment.checks.map(check => {
    let term = check.limit;
    if (check.type === 'supply' || check.type === 'nonempty') {
      term = '至少 ' + check.limit;
    } else if (check.type === 'cells' || check.type === 'depth') {
      term = '至多 ' + check.limit;
    }
    return [check.label, term, check.actual, statusBadge(check.pass)];
  });
  section.append(table(['合同条款', '约定', '本版', '结果'], rows, '没有核对项目。'));
  return section;
}

function packetInfo(review) {
  const section = element('section', 'card');
  section.append(heading(3, '读者文件复核'));
  const rows = review.packet.checks.map(check => [
    check.label, statusBadge(check.pass, '已核对', '不一致')
  ]);
  section.append(table(['检查项', '结果'], rows, '无文件复核记录。'));
  const footer = element('dl', 'metadata');
  footer.append(
    stat('JSON 字节', review.packet.sizes.json),
    stat('HTML 字节', review.packet.sizes.html),
    stat('内容指纹', review.packet.digest)
  );
  section.append(footer);
  return section;
}

function rangeInfo(review) {
  const section = element('section', 'card');
  section.append(heading(3, '展区公开票值区间'));
  const clauses = review.ranges ?? [];
  if (!clauses.length) {
    section.append(paragraph('本合同未约定展区票值区间，读者文件照常交付逐件票值栏目。', 'empty'));
    return section;
  }
  for (const clause of clauses) {
    section.append(heading(4, clause.label + '（起刊 ' + clause.minimum + ' 件独立展品）'));
    const rows = (clause.wings ?? []).map(wing => [
      wing.wingTitle,
      wing.count,
      (wing.values ?? []).join('、') || '—',
      wing.published && wing.interval ? wing.interval[0] + '–' + wing.interval[1] : '未刊出',
      statusBadge(wing.published, '刊出区间', '未达起刊数')
    ]);
    section.append(table(
      ['展区', '独立展品数', '获准公开票值', '刊出区间', '结论'],
      rows,
      '该条款视图下没有可核算的公开展区。'
    ));
    section.append(paragraph(
      '同件展品在同一展区重复陈列只贡献一次；零票同样计为一份供给。' +
      '读者文件只交付本区区间，参加计算的逐件票值不随刊，区间也不替代合同要求的展品明细。',
      'muted'
    ));
  }
  return section;
}

function columnInfo(review) {
  const section = element('section', 'card');
  section.append(heading(3, '实收栏目'));
  const rows = review.assessment.inventory.columns.map(column => [
    pathLabel(column.path),
    column.labels.join('、'),
    Object.entries(column.kinds).map(([kind, n]) => kind + ' × ' + n).join('、'),
    column.occurrences
  ]);
  section.append(table(['路径', '读者栏名', '值类型', '出现次数'], rows, '没有实收栏目。'));
  return section;
}

export function renderReview(review, selection) {
  const panel = element('div', 'stack');
  panel.append(
    overview(review, selection),
    checkTable(review),
    rangeInfo(review),
    columnInfo(review),
    packetInfo(review)
  );
  return panel;
}

export function renderLayout(review) {
  const section = element('section', 'card');
  section.append(heading(2, '视图装订'));
  const rows = review.layout.map(entry => {
    let detail = entry.reason ?? '';
    if (entry.type === 'branch') {
      detail = '装入 ' + entry.target;
    }
    if (entry.type === 'field') {
      detail = entry.kind
        ? entry.kind + ' · ' + entry.permission
        : entry.definition;
    }
    return [
      pathLabel(entry.path),
      entry.view,
      entry.field ?? entry.target ?? '—',
      entry.ambiguous ? '名称冲突' : detail
    ];
  });
  section.append(table(['装订位置', '所属视图', '来源', '声明'], rows, '未找到视图声明。'));
  return section;
}

export function renderGaps(review) {
  const panel = element('section', 'card');
  panel.append(heading(3, '待处理条款'));
  if (!review.gaps.length) {
    panel.append(paragraph('本次预检的全部条款均已满足。', 'empty'));
    return panel;
  }
  for (const gap of review.gaps) {
    const group = element('details', 'gap');
    const title = element('summary', '', gap.label + ' · ' + gap.explanation);
    group.append(title);
    const evidence = gap.evidence.map(item => [
      item.location, item.reason, item.count
    ]);
    group.append(table(['位置', '核对依据', '数量'], evidence, '没有可归属到本条的记录。'));
    panel.append(group);
  }
  return panel;
}
