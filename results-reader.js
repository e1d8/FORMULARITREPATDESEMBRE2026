import { loadScoring, openFirestore } from './firestore-client.js?v=1';
import { eventId } from './scoring.js?v=1';

export async function readClassification(client) {
  client ??= await openFirestore();
  const scoring = await loadScoring(client);
  const { db, sdk } = client;
  const snapshot = await sdk.getDocs(sdk.collection(db, 'events', eventId, 'participants'));

  return snapshot.docs.map(document => {
    const { dorsal, name, category, results } = document.data();
    return { dorsal, name, category, results, total: scoring.total(results) };
  }).sort((left, right) => right.total - left.total ||
    left.dorsal.length - right.dorsal.length || left.dorsal.localeCompare(right.dorsal));
}
