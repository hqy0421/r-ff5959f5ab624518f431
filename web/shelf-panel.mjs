import {
  button, element, externalLink, heading, paragraph,
  resource, stat, statusBadge, table
} from './dom.mjs';
import { currentPageLinks } from './inspection.mjs';
import { renderDelivery } from './delivery-panel.mjs';

const changeNames = {
  added: '新增',
  removed: '撤下',
  edited: '改值',
  retyped: '改型',
  relabeled: '改栏名',
  same: '相同'
};

function comparePanel(difference) {
  const section = element('section', 'card');
  section.append(heading(3, '相对当前版的读者差异'));
  if (!difference) {
    section.append(paragraph('版库尚无在刊版本。', 'empty'));
    return section;
  }
  const metrics = element('dl', 'stats small');
  for (const [key, value] of Object.entries(difference.totals)) {
    metrics.append(stat(changeNames[key], value));
  }
  const rows = difference.changes.map(change => [
    change.address,
    changeNames[change.type],
    change.before?.text ?? '—',
    change.after?.text ?? '—'
  ]);
  section.append(metrics, table(['页位栏目', '变化', '在刊', '待签'], rows, '校样与在刊版的所有栏目一致。'));
  return section;
}

function editionsPanel(timeline, selection) {
  const section = element('section', 'card');
  section.append(heading(3, '已签期次'));
  const rows = timeline.issues.map(issue => {
    const isCurrent = issue.number === timeline.current;
    const state = issue.withdrawn ? '已撤回' : isCurrent ? '当前交付' : '归档';
    const access = element('div', 'actions');
    if (!issue.withdrawn) {
      for (const format of ['html', 'json']) {
        const url = resource('/read/edition', selection, { number: issue.number, format });
        access.append(externalLink(format.toUpperCase(), url));
      }
    } else {
      access.append(element('span', 'muted', '已停止交付'));
    }
    return [
      issue.number, 'r' + issue.revision, state,
      issue.pages + ' 页 / ' + issue.cells + ' 栏', access
    ];
  });
  section.append(table(['期次', '修次', '发行状态', '内容', '读者文件'], rows, '尚无期次。'));
  return section;
}

function eventPanel(timeline) {
  const section = element('section', 'card');
  section.append(heading(3, '版库操作记录'));
  const rows = timeline.events.map(event => [
    event.sequence,
    event.type === 'issue' ? '签发' : '撤回',
    event.number,
    event.current ?? '空',
    new Date(event.at).toLocaleString('zh-CN')
  ]);
  section.append(table(['序号', '操作', '期次', '操作后在刊', '时间'], rows, '本会话没有版库操作。'));
  return section;
}

export function renderShelf(review, selection, change, busy) {
  const panel = element('div', 'stack');
  const control = element('section', 'summary');
  const title = element('div', 'section-title');
  title.append(
    heading(2, '签发与交付'),
    statusBadge(review.assessment.eligible, '合同已满足', '合同待处理')
  );
  const actions = element('div', 'actions');
  const issue = button('签发本版', () => change('issue', { token: review.token }), 'primary');
  issue.id = 'issue';
  issue.disabled = busy || !review.assessment.eligible;
  actions.append(issue);
  const timeline = review.timeline;
  if (timeline.current !== null) {
    const withdraw = button('撤回第 ' + timeline.current + ' 期', () => {
      change('withdraw', {
        number: timeline.current,
        generation: timeline.generation
      });
    });
    withdraw.id = 'withdraw';
    withdraw.disabled = busy;
    actions.append(withdraw);
    actions.append(externalLink('阅读当前版', resource('/read/edition', selection)));
  }
  control.append(title, actions);
  panel.append(
    control,
    comparePanel(review.difference),
    editionsPanel(timeline, selection),
    renderDelivery(review, selection),
    currentPageLinks(review, selection),
    eventPanel(timeline)
  );
  return panel;
}
