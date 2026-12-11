import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inferSeries, stripSeriesSuffix } from '../src/series.js';

const cases = [
  [['The Way of Kings', 'Book One of the Stormlight Archive'], { series: 'Stormlight Archive', sequence: '1' }],
  [['The Final Empire (Mistborn, Book 1)'], { series: 'Mistborn', sequence: '1' }],
  [['Leviathan Wakes (The Expanse #1)'], { series: 'The Expanse', sequence: '1' }],
  [['Caliban\'s War', 'Volume 2 in the Expanse series'], { series: 'Expanse', sequence: '2' }],
  [['Dune Messiah', 'The Second Book of the Dune Chronicles'], { series: 'Dune Chronicles', sequence: '2' }],
  [['Project Hail Mary', 'A Novel'], undefined],
  [['The Way of Kings', 'The first book of the breathtaking epic Stormlight Archive from the worldwide fantasy sensation'], undefined],
  [['Leviathan Wakes', 'Book 1 of the Expanse (now a Prime Original series)'], { series: 'Expanse', sequence: '1' }],
  [['Dune'], undefined],
];

for (const [[title, subtitle], expected] of cases) {
  test(`inferSeries: ${title} / ${subtitle ?? ''}`, () => {
    assert.deepEqual(inferSeries(title, subtitle), expected);
  });
}

test('stripSeriesSuffix', () => {
  assert.equal(stripSeriesSuffix('The Final Empire (Mistborn, Book 1)'), 'The Final Empire');
  assert.equal(stripSeriesSuffix('Leviathan Wakes (The Expanse #1)'), 'Leviathan Wakes');
  assert.equal(stripSeriesSuffix('Dune (Special Edition)'), 'Dune (Special Edition)');
});
