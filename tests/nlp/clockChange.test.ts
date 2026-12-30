import path from 'path';

// Reading TZ after the process has started is unreliable, so each zone gets its own process.
const script = `
  const { DateParser } = require('./src/nlp/DateParser');
  const day = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-');
  const at = (q, ...when) => day(new DateParser().parse(q, new Date(...when)).date);
  console.log(JSON.stringify([
    at('in 10 days', 2027, 9, 31, 0, 30), at('in 1 week', 2027, 10, 5, 0, 30),
    at('in 10 days', 2027, 2, 10, 23, 30), at('10 days ago', 2027, 10, 12, 23, 30),
  ]));`;

test('whole days and weeks stay on the right day when New York clocks change', () => {
  const run = Bun.spawnSync([process.execPath, '-e', script], {
    cwd: path.join(import.meta.dir, '../..'),
    env: { ...process.env, TZ: 'America/New_York' },
  });
  expect(run.stderr.toString()).toBe('');
  // Clocks go forward on March 14, 2027 and back on November 7, 2027
  expect(JSON.parse(run.stdout.toString())).toEqual(['2027-11-10', '2027-11-12', '2027-3-20', '2027-11-2']);
});
