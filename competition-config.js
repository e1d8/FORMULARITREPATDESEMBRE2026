import { blockCount } from './scoring.js';

const flashEnabled = true;

// Quan l'organització confirme el repartiment, substitueix null per un objecte
// amb les claus 3, 4, 5, 6 i 7 i els números dels blocs de cada nivell.
const officialBlocksByLevel = {
     3: [1, 2, 3, 4, 5, 6, 7],
     4: [8, 9, 10, 11, 12, 13, 14],
     5: [15, 16, 17, 18, 19, 20],
     6: [21, 22, 23, 24, 25],
     7: [26, 27, 28, 29, 30]
   };

const levels = {
  3: { count: 7, regular: 10, flash: 15 },
  4: { count: 7, regular: 20, flash: 25 },
  5: { count: 6, regular: 30, flash: 40 },
  6: { count: 5, regular: 50, flash: 65 },
  7: { count: 5, regular: 75, flash: 100 }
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
