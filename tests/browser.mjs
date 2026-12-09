import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { listenLocal } from '../workbench/http.mjs';
import { sampleLibrary } from '../workbench/library.mjs';
import { samples } from './fixtures.mjs';

class Connection {
  #socket;
  #id = 0;
  #pending = new Map();
  events = [];

  constructor(socket) {
    this.#socket = socket;
    socket.addEventListener('message', event => {
      const incoming = JSON.parse(event.data);
      if (incoming.id) {
        const settle = this.#pending.get(incoming.id);
        if (!settle) {
          return;
        }
        this.#pending.delete(incoming.id);
        if (incoming.error) {
          settle.reject(new Error(incoming.error.message));
        } else {
          settle.resolve(incoming.result);
        }
      } else {
        this.events.push(incoming);
      }
    });
    socket.addEventListener('close', () => {
      for (const pending of this.#pending.values()) {
        pending.reject(new Error('Chromium 调试已关闭'));
      }
      this.#pending.clear();
    });
  }

  static async open(url) {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    return new Connection(socket);
  }

  call(method, params = {}, sessionId) {
    const id = ++this.#id;
    return new Promise((resolve, reject) => {
      const cancel = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(method + ' 逾时'));
      }, 5000);
      this.#pending.set(id, {
        resolve: result => {
          clearTimeout(cancel);
          resolve(result);
        },
        reject: error => {
          clearTimeout(cancel);
          reject(error);
        }
      });
      this.#socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  close() {
    this.#socket.close();
  }
}

async function until(check, label, timeout = 12000) {
  const start = performance.now();
  for (;;) {
    const result = await check();
    if (result) {
      return result;
    }
    if (performance.now() - start > timeout) {
      throw new Error('等待超时 · ' + label);
    }
    await delay(50);
  }
}

async function chromeEndpoint(profile, child) {
  return until(async () => {
    if (child.exitCode !== null) {
      throw new Error('Chromium 提前退出 · ' + child.exitCode);
    }
    try {
      const [port, endpoint] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\r?\n/);
      if (port && endpoint) {
        return 'ws://127.0.0.1:' + port + endpoint;
      }
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }
    return undefined;
  }, '本机 Chromium 调试端口');
}

const chrome = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const evidence = process.argv[2];
const distribution = process.env.DISCLOSURE_BUILD === '1';
const moduleAt = path => new URL('../dist/' + path, import.meta.url);
const app = distribution ? await import(moduleAt('workbench/http.mjs')) : { listenLocal };
const catalog = distribution ? await import(moduleAt('workbench/library.mjs')) : { sampleLibrary };
const library = await catalog.sampleLibrary(distribution ? moduleAt('samples/') : samples);
const local = await app.listenLocal(library);
const runtime = resolve(fileURLToPath(new URL('../.runtime/', import.meta.url)));
await mkdir(runtime, { recursive: true });
const profile = await mkdtemp(join(runtime, 'chromium-'));
const browser = spawn(chrome, [
  '--headless=new',
  '--no-first-run',
  '--disable-background-networking',
  '--no-default-browser-check',
  '--remote-debugging-port=0',
  '--user-data-dir=' + profile,
  'about:blank'
], { stdio: 'ignore', windowsHide: true });
let failedToStart;
browser.once('error', error => { failedToStart = error; });
let cdp;
try {
  const endpoint = await Promise.race([
    chromeEndpoint(profile, browser),
    new Promise((resolve, reject) => browser.once('error', reject))
  ]);
  cdp = await Connection.open(endpoint);
  const version = await cdp.call('Browser.getVersion');
  const targets = await cdp.call('Target.getTargets');
  const target = targets.targetInfos.find(target => target.type === 'page');
  const { sessionId } = await cdp.call('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const command = (method, params) => cdp.call(method, params, sessionId);
  await Promise.all(['Network.enable', 'Page.enable', 'Runtime.enable'].map(method => command(method)));
  const evaluate = async expression => {
    const reply = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (reply.exceptionDetails) {
      throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
    }
    return reply.result.value;
  };
  const waitDom = (expression, label) => until(() => evaluate(expression), label);
  const selection = (label, value) => evaluate(
    '(() => { const select = document.querySelector(' + JSON.stringify('select[aria-label="' + label + '"]') +
    '); select.value = ' + JSON.stringify(value) + '; select.dispatchEvent(new Event("change",{bubbles:true})); return true; })()'
  );
  const click = selector => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');

  await command('Page.navigate', { url: local.url + '/' });
  await waitDom('document.documentElement.dataset.ready === "1"', '编辑首屏预检');
  await waitDom('performance.getEntriesByType("navigation")[0]?.loadEventEnd > 0', '编辑资源完成');
  const dashboard = await evaluate(`
    (() => {
      const nav = performance.getEntriesByType('navigation')[0];
      return {
        readyAtMs: performance.now(),
        domContentLoadedMs: nav.domContentLoadedEventEnd,
        loadMs: nav.loadEventEnd,
        resources: performance.getEntriesByType('resource').map(e => ({
          path: new URL(e.name).pathname,
          initiator: e.initiatorType,
          startMs: e.startTime,
          endMs: e.responseEnd,
          bytes: e.decodedBodySize
        }))
      };
    })()
  `);
  assert.ok(dashboard.resources.some(entry => entry.path === '/api/review' && entry.bytes > 0));
  assert.ok(dashboard.resources.some(entry => entry.path === '/app.mjs' && entry.endMs >= entry.startMs));

  const rangeCard = await evaluate(`
    (() => {
      const text = document.querySelector('#panel').innerText;
      return {
        heading: text.includes('展区公开票值区间'),
        threshold: text.includes('起刊 2 件独立展品'),
        west: text.includes('水面') && text.includes('0–3'),
        east: text.includes('岸边') && text.includes('0–1'),
        publishedBadges: (text.match(/刊出区间/g) || []).length
      };
    })()
  `);
  assert.deepEqual(rangeCard, {
    heading: true, threshold: true, west: true, east: true, publishedBadges: 3
  });

  await click('#tab-pages');
  await waitDom('document.querySelector("#panel").textContent.includes("河岸校样室")', '公开封面');
  await selection('页位', 'sections@0/works@0');
  await waitDom('document.querySelector("#panel").textContent.includes("回收玻璃")', '合法分页内容');
  const pageEvidence = await evaluate(`
    (() => {
      const panel = document.querySelector('#panel').innerText;
      return {
        permitted: panel.includes('磨砂边缘'),
        internal: panel.includes('纸灯入柜'),
        pageResource: performance.getEntriesByType('resource').filter(e => new URL(e.name).pathname === '/api/page')
          .map(e => ({ query: new URL(e.name).search, endMs: e.responseEnd, bytes: e.decodedBodySize }))
      };
    })()
  `);
  assert.equal(pageEvidence.permitted, true);
  assert.equal(pageEvidence.internal, false);
  assert.equal(pageEvidence.pageResource.length, 2);

  await click('#tab-shelf');
  await click('#issue');
  await waitDom('document.querySelector("#messages").textContent.includes("第 1 期")', '签发已经提交');
  const handoff = await evaluate(`
    (async () => {
      const query = new URLSearchParams({ edition: 'river-light@1', contract: 'catalog', number: 1 });
      const response = await fetch('/read/handoff?' + query);
      const bundle = await response.json();
      return {
        status: response.status,
        number: bundle.manifest.number,
        digestMatches: response.headers.get('X-Document-Digest') === bundle.manifest.digest,
        names: bundle.files.map(file => file.name),
        internalMarker: bundle.files.some(file => file.text.includes('内部记事'))
      };
    })()
  `);
  assert.deepEqual(handoff, {
    status: 200, number: 1, digestMatches: true,
    names: ['index.html', 'edition.json'], internalMarker: false
  });
  await selection('编辑底稿', 'river-light@3');
  await waitDom('document.querySelector("#issue")?.disabled === true && document.querySelector("#panel").textContent.includes("合同待处理")', '修次三不可签');
  const blocked = await evaluate(`
    ({ disabled: document.querySelector('#issue').disabled,
       stillReading: document.querySelector('#panel').textContent.includes('当前交付') })
  `);
  assert.deepEqual(blocked, { disabled: true, stillReading: true });

  const editorUrl = local.url + '/';
  const readerUrl = await evaluate(`
    [...document.querySelectorAll('#panel a')].find(a => a.textContent === '阅读当前版').href
  `);
  await command('Page.navigate', { url: readerUrl });
  await waitDom('location.pathname === "/read/edition" && document.readyState === "complete"', '静态读者版');
  const reader = await evaluate(`
    (() => {
      const navigation = performance.getEntriesByType('navigation')[0];
      const html = document.documentElement.outerHTML;
      return {
        issuedNote: document.body.innerText.includes('石面纹理'),
        publishedEntries: document.querySelectorAll('[data-column]').length,
        rangeColumns: document.querySelectorAll('[data-column="units-range"]').length,
        unitColumns: document.querySelectorAll('[data-column="units"]').length,
        intervalWest: document.body.innerText.includes('0–3'),
        intervalEast: document.body.innerText.includes('0–1'),
        rangeLabel: document.body.innerText.includes('展区公开票值区间'),
        internalMarker: html.includes('内部记事') || html.includes('资料准备室'),
        scriptElements: document.scripts.length,
        resources: performance.getEntriesByType('resource').map(e => new URL(e.name).pathname),
        responseEndMs: navigation.responseEnd,
        domContentLoadedMs: navigation.domContentLoadedEventEnd,
        loadMs: navigation.loadEventEnd,
        documentBytes: navigation.decodedBodySize
      };
    })()
  `);
  assert.equal(reader.issuedNote, true);
  assert.equal(reader.publishedEntries, 26);
  assert.equal(reader.rangeColumns, 2);
  assert.equal(reader.unitColumns, 0);
  assert.equal(reader.intervalWest, true);
  assert.equal(reader.intervalEast, true);
  assert.equal(reader.rangeLabel, true);
  assert.equal(reader.internalMarker, false);
  assert.equal(reader.scriptElements, 0);
  assert.ok(reader.documentBytes > 0);

  await command('Page.navigate', { url: editorUrl });
  await waitDom('document.documentElement.dataset.ready === "1" && location.pathname === "/"', '重新打开编辑版');
  await click('#tab-shelf');
  await click('#withdraw');
  await waitDom('document.querySelector("#messages").textContent.includes("已撤回")', '撤回已经提交');
  const withdrawn = await evaluate('fetch(' + JSON.stringify(readerUrl) + ').then(r => r.status)');
  assert.equal(withdrawn, 404);
  const network = cdp.events.filter(event => event.method === 'Network.responseReceived').map(event => {
    const response = event.params.response;
    const url = new URL(response.url);
    return { path: url.pathname, query: url.search, status: response.status, type: event.params.type };
  }).filter(entry => entry.path.startsWith('/') && !entry.path.endsWith('favicon.ico'));
  assert.ok(network.some(entry => entry.path === '/api/issue' && entry.status === 201));
  assert.ok(network.some(entry => entry.path === '/api/withdraw' && entry.status === 200));
  assert.ok(network.some(entry => entry.path === '/read/edition' && entry.status === 200 && entry.type === 'Document'));
  assert.equal(cdp.events.filter(event => event.method === 'Runtime.exceptionThrown').length, 0);
  const result = {
    capturedAt: new Date().toISOString(),
    platform: process.platform,
    browser: version.product,
    engine: version.jsVersion,
    entry: distribution ? 'dist' : 'source',
    origin: local.url,
    dashboard,
    page: pageEvidence,
    blocked,
    handoff,
    reader,
    withdrawn,
    network
  };
  const output = JSON.stringify(result, null, 2) + '\n';
  if (evidence) {
    await writeFile(evidence, output);
  }
  process.stdout.write(output);
} finally {
  if (cdp) {
    await cdp.call('Browser.close').catch(() => {});
    cdp.close();
  }
  if (!failedToStart && browser.exitCode === null && browser.signalCode === null) {
    if (!cdp) {
      browser.kill();
    }
    await Promise.race([
      new Promise(resolve => browser.once('exit', resolve)),
      delay(3000, undefined, { ref: false })
    ]);
    if (browser.exitCode === null && browser.signalCode === null) {
      browser.kill();
    }
  }
  await local.close();
  assert.equal(dirname(profile), runtime);
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
