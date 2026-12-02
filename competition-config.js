// Canvia flashEnabled quan l'organització confirme el bonus.
const flashEnabled = true;
const practiceMode = true;

const pointsByLevel = {
  3: { flash: 15, regular: 10 },
  4: { flash: 25, regular: 20 },
  5: { flash: 40, regular: 30 },
  6: { flash: 65, regular: 50 },
  7: { flash: 100, regular: 75 }
};

const practiceBlocksByLevel = {
  3: [1, 2, 3, 4, 5, 6, 7],
  4: [8, 9, 10, 11, 12, 13, 14],
  5: [15, 16, 17, 18, 19, 20],
  6: [21, 22, 23, 24, 25],
  7: [26, 27, 28, 29, 30]
};

// Ompli este repartiment abans de canviar practiceMode a false.
const officialBlocksByLevel = null;
const blockCounts = { 3: 7, 4: 7, 5: 6, 6: 5, 7: 5 };

export const competition = {
  flashEnabled,
  practiceMode,
  blockCount: 30,
  databaseName: practiceMode ? 'trepat-open-2026-practice' : 'trepat-open-2026'
};

export function createScoring(
  blocksByLevel = practiceMode ? practiceBlocksByLevel : officialBlocksByLevel,
  bonusEnabled = flashEnabled
) {
  const pointsByBlock = new Map();
  const invalidConfig = 'Cal configurar el repartiment i els punts dels 30 blocs.';

  if (!blocksByLevel || Object.keys(blocksByLevel).length !== Object.keys(blockCounts).length) {
    throw new Error(invalidConfig);
  }

  for (const [level, count] of Object.entries(blockCounts)) {
    const blocks = blocksByLevel[level];
    const points = pointsByLevel[level];
    if (!Array.isArray(blocks) || blocks.length !== count ||
        !Number.isSafeInteger(points?.regular) || !Number.isSafeInteger(points?.flash) ||
        points.regular <= 0 || points.flash < points.regular) {
      throw new Error(invalidConfig);
    }

    for (const block of blocks) {
      if (!Number.isInteger(block) || block < 1 || block > competition.blockCount || pointsByBlock.has(block)) {
        throw new Error(invalidConfig);
      }
      pointsByBlock.set(block, points);
    }
  }

  function pointsFor(block, outcome) {
    if (!outcome) return 0;
    const points = pointsByBlock.get(block);
    return bonusEnabled && outcome === 'flash' ? points.flash : points.regular;
  }

  function total(results) {
    let sum = 0;
    for (const block of pointsByBlock.keys()) {
      sum += pointsFor(block, results[block]);
    }
    return sum;
  }

  return { pointsFor, total };
}
