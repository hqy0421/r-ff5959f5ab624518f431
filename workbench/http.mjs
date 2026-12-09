import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { InputError } from '../catalog/shape.mjs';
import { pageAt } from '../projection/walk.mjs';
import { renderStatic } from '../publication/static.mjs';
import { downloadName } from '../publication/delivery.mjs';
import { MemorySession } from './session.mjs';
import {
  deliverEdition, deliverHandoff, issueEdition, prepareEdition, previewPage, reviewEdition
} from './review.mjs';
import {
  editionQuery, readChange, readFormat, readNumber, readPosition, readWithdrawal
} from './query.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.mjs', ['app.mjs', 'text/javascript']],
  ['/dom.mjs', ['dom.mjs', 'text/javascript']],
  ['/review-panel.mjs', ['review-panel.mjs', 'text/javascript']],
  ['/shelf-panel.mjs', ['shelf-panel.mjs', 'text/javascript']],
  ['/inspection.mjs', ['inspection.mjs', 'text/javascript']],
  ['/delivery-panel.mjs', ['delivery-panel.mjs', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']]
]);

function respond(response, status, type, content, headers = {}) {
  response.writeHead(status, {
    'Content-Type': type + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...headers
  });
  response.end(content);
}

function json(response, status, result) {
  respond(response, status, 'application/json', JSON.stringify(result));
}

async function requestBody(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new InputError('request', '编辑操作需要 JSON');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > 1500000) {
      throw new InputError('request', '一次只可接收一份小型底稿');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new InputError('request', '未能读取 JSON 请求');
  }
}

async function asset(response, pathname) {
  const [name, type] = assets.get(pathname);
  const content = await readFile(new URL('../web/' + name, import.meta.url));
  respond(response, 200, type, content);
}

function showDelivery(library, res, url, key, contractId) {
  const number = readNumber(url.searchParams);
  const type = readFormat(url.searchParams);
  const file = deliverEdition(library, key, contractId, type, number);
  respond(res, 200, file.type, file.content, {
    'X-Issue-Number': String(file.number),
    'X-Document-Digest': file.digest
  });
}

function showReaderPage(library, res, url, key, contractId) {
  const edition = library.get(key);
  const shelf = library.shelf(edition, contractId);
  const record = shelf.read(readNumber(url.searchParams));
  const position = readPosition(url.searchParams);
  const page = pageAt(record.document, position);
  if (!page) {
    return json(res, 404, { error: '当前读者版本中没有此页' });
  }
  const content = renderStatic({ ...record.document, root: page });
  respond(res, 200, 'text/html', content, {
    'X-Issue-Number': String(record.issue.number)
  });
}

async function route(session, req, res) {
  const library = session.read();
  const address = '127.0.0.1:' + req.socket.localPort;
  if (req.headers.host !== address || (req.headers.origin && req.headers.origin !== 'http://' + address)) {
    return json(res, 403, { error: '仅允许本机编辑会话' });
  }
  const url = new URL(req.url, 'http://' + address);
  if (req.method === 'GET' && assets.has(url.pathname)) {
    return asset(res, url.pathname);
  }
  if (req.method === 'GET' && url.pathname === '/api/library') {
    return json(res, 200, library.list());
  }
  if (req.method === 'POST' && url.pathname === '/api/library') {
    const body = await requestBody(req);
    const result = await session.mutate(candidate => candidate.add(body));
    return json(res, 201, result);
  }
  if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/read/')) {
    return json(res, 404, { error: '没有此资源' });
  }
  const { key, contractId } = editionQuery(url.searchParams);
  if (req.method === 'GET') {
    switch (url.pathname) {
      case '/api/review':
        return json(res, 200, reviewEdition(library, key, contractId));
      case '/api/page':
        return json(res, 200, previewPage(library, key, contractId, readPosition(url.searchParams)));
      case '/api/proof': {
        const state = prepareEdition(library, key, contractId);
        return respond(res, 200, 'text/html', state.packet.html);
      }
      case '/read/edition':
        return showDelivery(library, res, url, key, contractId);
      case '/read/page':
        return showReaderPage(library, res, url, key, contractId);
      case '/read/handoff': {
        const bundle = deliverHandoff(library, key, contractId, readNumber(url.searchParams));
        return respond(res, 200, 'application/json', JSON.stringify(bundle), {
          'X-Document-Digest': bundle.manifest.digest,
          'Content-Disposition': 'attachment; filename="' + downloadName(bundle) + '"'
        });
      }
    }
  }
  if (req.method === 'POST') {
    if (url.pathname === '/api/issue') {
      const token = readChange(await requestBody(req));
      const issued = await session.mutate(candidate => issueEdition(candidate, key, contractId, token));
      return json(res, issued.reused ? 200 : 201, issued);
    }
    if (url.pathname === '/api/withdraw') {
      const change = readWithdrawal(await requestBody(req));
      const result = await session.mutate(candidate => {
        const shelf = candidate.shelf(candidate.get(key), contractId);
        return shelf.withdraw(change.number, change.generation);
      });
      return json(res, 200, result);
    }
  }
  return json(res, 404, { error: '没有此项操作' });
}

export function createWorkbench(library, session = new MemorySession(library)) {
  return createServer((req, res) => {
    route(session, req, res).catch(error => {
      const status = error.status ?? 500;
      const message = status === 500 ? '本机工作台未完成这次操作' : error.message;
      if (status === 500) {
        console.error(error);
      }
      json(res, status, { error: message, checks: error.checks });
    });
  });
}

export async function listenLocal(library, port = 0, session) {
  const server = createWorkbench(library, session);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    })
  };
}
