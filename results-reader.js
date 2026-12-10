import { openFirestore } from './firestore-client.js?v=1';
import { readPublicResults } from './public-results.js?v=1';

let classification;

export async function readClassification(client) {
  if (client) return loadClassification(client);
  classification ??= openFirestore().then(loadClassification);
  return classification;
}

async function loadClassification(client) {
  const dashboard = await readPublicResults(client);
  return dashboard?.participants.map(({ dorsal, name, category, results, total }) =>
    ({ dorsal, name, category, results, total })) ?? [];
}
