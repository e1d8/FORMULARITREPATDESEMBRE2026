import { firebaseConfig } from '../firebase-config.js';
import { blockCount, eventId } from '../scoring.js';

const namesByCategory = {
  Femení: [
    'Aina Ferrer', 'Mar Esteve', 'Laia Peris', 'Neus Giner', 'Júlia Soler',
    'Mireia Navarro', 'Núria Vives', 'Llúcia Fuster', 'Teresa Miralles', 'Amàlia Pons',
    'Maria Calabuig', 'Clara Orts', 'Carme Sanchis', 'Àngels Castelló', 'Anna Boronat',
    'Mercè Puig', 'Berta Bellver', 'Dolors Llorens', 'Rosa Balaguer', 'Irene Benavent',
    'Martina Penadés', 'Vicenta Cardona', 'Gemma Torregrosa', 'Elvira Sanç', 'Noèlia Alcover',
    'Beatriu Seguí', 'Joana Bataller', 'Lídia Ferrandis', 'Isabel Amorós', 'Caterina Ripoll'
  ],
  Masculí: [
    'Pau Arnau', 'Àlex Guillem', 'Guillem Morant', 'Marc Mahiques', 'Josep Miret',
    'Jordi Moliner', 'Vicent Aparisi', 'Joan Ferrús', 'Ferran Pasqual', 'Lluís Gisbert',
    'Enric Marí', 'Miquel Terol', 'Ximo Climent', 'Carles Boix', 'Arnau Silvestre',
    'Toni Barberà', 'Jaume Belda', 'Andreu Escrivà', 'Bernat Ros', 'Dídac Verdú',
    'Òscar Monzó', 'Raül Jover', 'Roger Asensi', 'Adrià Ribes', 'Martí Devesa',
    'Eloi Galiana', 'Francesc Mellado', 'Àlvar Sempere', 'Pere Berenguer', 'Salvador Lledó'
  ]
};

const firstDorsal = 901;
const blockNumbers = Array.from({ length: blockCount }, (_, index) => index + 1);
const participants = Object.entries(namesByCategory)
  .flatMap(([category, names]) => names.map(name => ({ name, category })))
  .map((participant, index) => {
    const dorsal = String(firstDorsal + index);
    return { dorsal, ...participant, results: simulateResults(Number(dorsal)) };
  });

function simulateResults(seed) {
  let state = seed * 1009;
  const random = () => {
    state = state * 16807 % 2147483647;
    return state / 2147483647;
  };

  const shuffled = [...blockNumbers];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
  }

  const completed = 6 + Math.floor(random() * 23);
  const flashChance = 0.1 + completed / 70;
  return Object.fromEntries(shuffled.slice(0, completed).map(block =>
    [block, random() < flashChance ? 'flash' : 'regular']));
}

function showPreview() {
  console.table(participants.map(({ results, ...profile }) => {
    const outcomes = Object.values(results);
    const flaixos = outcomes.filter(outcome => outcome === 'flash').length;
    return { ...profile, flaixos, encadenats: outcomes.length - flaixos };
  }));
}

async function importParticipants(database, apiKey) {
  async function request(operation, payload) {
    const response = await fetch(`https://firestore.googleapis.com/v1/${database}/documents:${operation}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000)
    });
    const data = await response.json();
    if (!response.ok) {
      const status = data.error?.status ?? response.status;
      throw new Error(`Firestore ha rebutjat l’operació (${status}). Comprova l’esdeveniment i torna a executar la importació si hi ha hagut canvis simultanis.`);
    }
    return data;
  }

  const entries = participants.map(participant => ({
    ...participant,
    document: `${database}/documents/events/${eventId}/participants/${participant.dorsal}`
  }));
  const snapshots = await request('batchGet', { documents: entries.map(entry => entry.document) });
  const existing = new Map(snapshots.filter(snapshot => snapshot.found)
    .map(({ found }) => [found.name.split('/').at(-1), found]));

  for (const entry of entries) {
    const document = existing.get(entry.dorsal);
    if (!document) continue;
    const { fields } = document;
    if (fields.dorsal?.stringValue !== entry.dorsal || fields.name?.stringValue !== entry.name ||
        fields.category?.stringValue !== entry.category) {
      throw new Error(`El dorçal ${entry.dorsal} està ocupat per un perfil diferent. S’ha cancel·lat la importació.`);
    }
  }

  async function commit(writes) {
    if (!writes.length) return;
    const { writeResults } = await request('commit', { writes });
    writes.forEach(({ update }, index) => {
      const dorsal = update.name.split('/').at(-1);
      existing.set(dorsal, { fields: update.fields, updateTime: writeResults[index].updateTime });
    });
  }

  const newProfiles = entries.filter(entry => !existing.has(entry.dorsal));
  await commit(newProfiles.map(({ document, dorsal, name, category }) => ({
    update: {
      name: document,
      fields: {
        dorsal: { stringValue: dorsal },
        name: { stringValue: name },
        category: { stringValue: category },
        results: { mapValue: {} },
        blockRevisions: { mapValue: {} },
        profileRevision: { integerValue: '1' }
      }
    },
    currentDocument: { exists: false }
  })));

  let newResults = 0;
  for (const block of blockNumbers) {
    const writes = [];
    for (const { document, dorsal, results } of entries) {
      const outcome = results[block];
      const { fields, updateTime } = existing.get(dorsal);
      const scores = fields.results?.mapValue.fields ?? {};
      const revisions = fields.blockRevisions?.mapValue.fields ?? {};
      if (!outcome || Object.hasOwn(scores, block) || Object.hasOwn(revisions, block)) continue;

      writes.push({
        update: {
          name: document,
          fields: {
            results: { mapValue: { fields: { ...scores, [block]: { stringValue: outcome } } } },
            blockRevisions: { mapValue: { fields: { ...revisions, [block]: { integerValue: '1' } } } }
          }
        },
        updateMask: { fieldPaths: ['results', 'blockRevisions'] },
        currentDocument: { updateTime }
      });
    }
    // Cada escriptura actualitza un sol bloc, tal com exigixen les regles del formulari.
    await commit(writes);
    newResults += writes.length;
  }

  console.log(`${newProfiles.length} perfils creats i ${newResults} resultats simulats afegits.`);
}

try {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--importa')) {
    throw new Error('Ús: node scripts/importa-participants-exemple.mjs [--importa]');
  }
  const { projectId, apiKey } = firebaseConfig;
  console.log(`Projecte ${projectId} · Esdeveniment ${eventId}`);
  if (args.length === 0) {
    showPreview();
  } else {
    await importParticipants(`projects/${projectId}/databases/(default)`, apiKey);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
