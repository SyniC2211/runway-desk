// Grades the saved answers again after a change to a check, with no request to any model. Cases graded by the board's
// state keep their result, since the board is not saved.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { sampleDesk } from '../src/app.ts';
import { CASES } from './cases.ts';

const folder = new URL('./results/', import.meta.url);
for (const file of (await readdir(folder)).filter((name) => name.endsWith('.json'))) {
  const rows = JSON.parse(await readFile(new URL(file, folder), 'utf8'));
  for (const row of rows) {
    const item = CASES.find((entry) => entry.id === row.id);
    if (!item || row.provider || item.approve || !row.answer) {
      continue;
    }
    row.answer = row.answer.replaceAll('\u2019', "'");
    const failure = item.check({ desk: item.desk?.() ?? sampleDesk(), answer: row.answer, calls: row.calls });
    if (failure !== row.failure) {
      console.log(`${row.model} ${row.id}: ${row.failure ?? 'pass'} -> ${failure ?? 'pass'}`);
      row.failure = failure;
    }
  }
  await writeFile(new URL(file, folder), `${JSON.stringify(rows, null, 1)}\n`);
}
