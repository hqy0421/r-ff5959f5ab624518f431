import { button, element, heading, paragraph, resource } from './dom.mjs';

function bytes(length) {
  return length < 1024 ? length + ' B' : (length / 1024).toFixed(1) + ' KiB';
}

function formatDescription(issue) {
  const details = element('dl', 'metadata');
  for (const [key, label] of [['html', '静态读者页'], ['json', '读者 JSON']]) {
    const item = element('div', 'stat');
    item.append(
      element('dt', '', label),
      element('dd', '', bytes(issue.sizes[key]))
    );
    details.append(item);
  }
  return details;
}

function saveBundle(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = element('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderDelivery(review, selection) {
  const panel = element('section', 'card');
  panel.append(heading(3, '离线交付'));
  const number = review.timeline.current;
  if (number === null) {
    panel.append(paragraph('签发一期后即可下载它的读者文件。', 'empty'));
    return panel;
  }
  const issue = review.timeline.issues.find(entry => entry.number === number);
  const feedback = paragraph('');
  feedback.setAttribute('aria-live', 'polite');
  const link = resource('/read/handoff', selection, { number });
  const download = button('下载第 ' + number + ' 期交付文件', async () => {
    download.disabled = true;
    feedback.textContent = '正在核对在刊内容…';
    try {
      const response = await fetch(link, { cache: 'no-store' });
      if (!response.ok) {
        const failure = await response.json();
        throw new Error(failure.error);
      }
      if (response.headers.get('X-Document-Digest') !== issue.digest) {
        throw new Error('期次内容已改变，请重新打开当前版库。');
      }
      const name = selection.key.split('@')[0] + '-' + selection.contract + '-' + number + '.disclosure.json';
      saveBundle(await response.blob(), name);
      feedback.textContent = '已准备第 ' + number + ' 期。';
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      download.disabled = false;
    }
  });
  panel.append(formatDescription(issue), download, feedback);
  return panel;
}
