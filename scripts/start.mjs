import { fileURLToPath } from 'node:url';
import { sampleLibrary } from '../workbench/library.mjs';
import { listenLocal } from '../workbench/http.mjs';
import { FileSession } from '../workbench/session.mjs';

const port = Number(process.env.PORT ?? 4179);
const library = await sampleLibrary(new URL('../samples/', import.meta.url));
const file = process.env.DISCLOSURE_SESSION ?? fileURLToPath(
  new URL('../.runtime/session.json', import.meta.url)
);
const session = await FileSession.load(file, library);
const service = await listenLocal(library, port, session);
console.log('发布校样室 ' + service.url);
