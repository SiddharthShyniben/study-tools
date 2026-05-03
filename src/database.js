import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { JSONFilePreset } from 'lowdb/node';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export const questionDB = await JSONFilePreset(join(__dirname, '..', 'data.json'), { books: [], realChapters: [] });
export const historyDB = await JSONFilePreset(join(__dirname, '..', 'history.json'), { books: [], lastTestQuestionIDs: [] });