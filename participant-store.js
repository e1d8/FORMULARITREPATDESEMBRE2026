import { eventId } from './scoring.js?v=1';

const SESSION_KEY = 'active';
const EMPTY_SESSION = { dorsal: null, revision: 0 };

export class WriteConflict extends Error {}

function openDatabase(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('session');
      request.result.createObjectStore('participants', { keyPath: 'dorsal' });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

// La resposta del repositori sempre representa una transacció confirmada.
function transact(database, mode, action) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(['session', 'participants'], mode);
    const sessionStore = transaction.objectStore('session');
    const participants = transaction.objectStore('participants');
    let result;
    let failure;

    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(failure || transaction.error || new Error('Guardat interromput.'));

    function run(callback, value) {
      try {
        callback(value);
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    }

    function read(store, key, callback) {
      const request = store.get(key);
      request.onsuccess = () => run(callback, request.result);
    }

    const finish = value => { result = value; };
    run(() => action({ sessionStore, participants, read, finish }));
  });
}

export async function openParticipantStore({ db, sdk }) {
  const databaseName = 'trepat-firestore-' + db.app.options.projectId + '-' + eventId;
  const database = await openDatabase(databaseName);
  const reference = dorsal => sdk.doc(db, 'events', eventId, 'participants', dorsal);

  function withSessionLock(action) {
    return globalThis.navigator?.locks?.request(databaseName, action) ?? action();
  }

  function readSession() {
    return transact(database, 'readonly', ({ sessionStore, read, finish }) => {
      read(sessionStore, SESSION_KEY, (session = EMPTY_SESSION) => finish(session));
    });
  }

  function assertSession(session, revision, dorsal = session.dorsal) {
    if (session.revision !== revision || session.dorsal !== dorsal) throw new WriteConflict();
  }

  function remember(session, participant) {
    return transact(database, 'readwrite', ({ sessionStore, participants, read, finish }) => {
      read(sessionStore, SESSION_KEY, (current = EMPTY_SESSION) => {
        assertSession(current, session.revision, session.dorsal);
        const dorsal = participant?.dorsal ?? null;
        if (dorsal !== session.dorsal) {
          session = { dorsal, revision: session.revision + 1 };
          sessionStore.put(session, SESSION_KEY);
        }
        if (participant) participants.put(participant);
        finish({ session, participant });
      });
    });
  }

  async function getParticipant(dorsal) {
    const snapshot = await sdk.getDoc(reference(dorsal));
    return snapshot.data() ?? null;
  }

  async function runParticipantTransaction(dorsal, isStale, write) {
    try {
      return await sdk.runTransaction(db, write);
    } catch (error) {
      if (error.code === 'permission-denied') {
        // Firestore pot avaluar les regles contra la revisió nova abans del reintent.
        const latest = await getParticipant(dorsal).catch(() => undefined);
        if (latest !== undefined && isStale(latest)) throw new WriteConflict();
      }
      throw error;
    }
  }

  function loadSession() {
    return withSessionLock(async () => {
      const session = await readSession();
      if (session.dorsal === null) return { session, participant: null };
      const participant = await getParticipant(session.dorsal);
      return remember(session, participant);
    });
  }

  function saveProfile(profile, { sessionRevision, profileRevision }) {
    return withSessionLock(async () => {
      const session = await readSession();
      assertSession(session, sessionRevision);
      const ref = reference(profile.dorsal);

      let expectedRevision = profileRevision;
      const isStale = current => expectedRevision != null && (current?.profileRevision ?? 0) !== expectedRevision;
      const participant = await runParticipantTransaction(profile.dorsal, isStale, async transaction => {
        const current = (await transaction.get(ref)).data();
        const revision = current?.profileRevision ?? 0;
        expectedRevision ??= revision;
        if (isStale(current)) throw new WriteConflict();

        if (!current) {
          const created = { ...profile, results: {}, blockRevisions: {}, profileRevision: 1 };
          transaction.set(ref, created);
          return created;
        }
        if (current.name === profile.name && current.category === profile.category) return current;

        const changes = { name: profile.name, category: profile.category, profileRevision: revision + 1 };
        transaction.update(ref, changes);
        return { ...current, ...changes };
      });
      return remember(session, participant);
    });
  }

  function saveBlock(dorsal, block, outcome, { sessionRevision, blockRevision }) {
    return withSessionLock(async () => {
      const session = await readSession();
      assertSession(session, sessionRevision, dorsal);
      const ref = reference(dorsal);
      const key = String(block);

      const isStale = current => !current || (current.blockRevisions[key] ?? 0) !== blockRevision;
      const participant = await runParticipantTransaction(dorsal, isStale, async transaction => {
        const current = (await transaction.get(ref)).data();
        if (isStale(current)) throw new WriteConflict();
        if ((current.results[key] ?? null) === outcome) return current;

        transaction.update(ref,
          new sdk.FieldPath('results', key), outcome === null ? sdk.deleteField() : outcome,
          new sdk.FieldPath('blockRevisions', key), blockRevision + 1);

        const results = { ...current.results };
        if (outcome === null) delete results[key];
        else results[key] = outcome;
        return { ...current, results, blockRevisions: { ...current.blockRevisions, [key]: blockRevision + 1 } };
      });
      return remember(session, participant);
    });
  }

  return { loadSession, getParticipant, saveProfile, saveBlock };
}
