import { buildScoringConfig } from '../competition-config.js';
import { createScoring } from '../scoring.js';

try {
  const json = JSON.stringify(buildScoringConfig());
  createScoring(json);
  console.log(json);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
