import { blockCount } from './scoring.js';

const flashEnabled = true;

const officialBlocksByLevel = {
  3: [12, 16, 21, 23, 25, 26, 27],
  4: [5, 8, 9, 13, 17, 18, 22, 28, 30],
  5: [1, 3, 7, 11, 29],
  6: [2, 4, 6, 10, 19],
  7: [14, 15, 20, 24]
};

const levels = {
  3: { count: 7, regular: 10, flash: 15 },
  4: { count: 9, regular: 20, flash: 25 },
  5: { count: 5, regular: 30, flash: 40 },
  6: { count: 5, regular: 50, flash: 65 },
  7: { count: 4, regular: 75, flash: 100 }
};

export function buildScoringConfig(blocksByLevel = officialBlocksByLevel, bonusEnabled = flashEnabled) {
  const invalidConfig = 'Cal indicar el repartiment oficial dels 30 blocs en competition-config.js.';
  if (!blocksByLevel || Object.keys(blocksByLevel).length !== Object.keys(levels).length) {
    throw new Error(invalidConfig);
  }

  const blocks = new Array(blockCount);
  for (const [level, { count, regular, flash }] of Object.entries(levels)) {
    const group = blocksByLevel[level];
    if (!Array.isArray(group) || group.length !== count) throw new Error(invalidConfig);

    for (const block of group) {
      if (!Number.isInteger(block) || block < 1 || block > blockCount || blocks[block - 1]) {
        throw new Error(invalidConfig);
      }
      blocks[block - 1] = [regular, flash];
    }
  }

  return { flashEnabled: bonusEnabled, blocks };
}
