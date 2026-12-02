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

export async function openParticipantStore(databaseName) {
  const database = await openDatabase(databaseName);

  function loadSession() {
    return transact(database, 'readonly', ({ sessionStore, participants, read, finish }) => {
      read(sessionStore, SESSION_KEY, (session = EMPTY_SESSION) => {
        if (session.dorsal === null) {
          finish({ session, participant: null });
          return;
        }
        read(participants, session.dorsal, participant => finish({ session, participant: participant || null }));
      });
    });
  }

  function getParticipant(dorsal) {
    return transact(database, 'readonly', ({ participants, read, finish }) => {
      read(participants, dorsal, participant => finish(participant || null));
    });
  }

  function saveProfile(profile, { sessionRevision, profileRevision }) {
    return transact(database, 'readwrite', ({ sessionStore, participants, read, finish }) => {
      read(sessionStore, SESSION_KEY, (session = EMPTY_SESSION) => {
        if (session.revision !== sessionRevision) throw new WriteConflict();

        read(participants, profile.dorsal, current => {
          if ((current?.profileRevision ?? 0) !== profileRevision) throw new WriteConflict();

          let participant = current;
          if (!current || current.name !== profile.name || current.category !== profile.category) {
            participant = {
              results: {},
              blockRevisions: {},
              ...current,
              ...profile,
              profileRevision: profileRevision + 1
            };
            participants.put(participant);
          }

          if (session.dorsal !== profile.dorsal) {
            session = { dorsal: profile.dorsal, revision: session.revision + 1 };
            sessionStore.put(session, SESSION_KEY);
          }

          finish({ session, participant });
        });
      });
    });
  }

  function saveBlock(dorsal, block, outcome, { sessionRevision, blockRevision }) {
    return transact(database, 'readwrite', ({ sessionStore, participants, read, finish }) => {
      read(sessionStore, SESSION_KEY, (session = EMPTY_SESSION) => {
        if (session.dorsal !== dorsal || session.revision !== sessionRevision) throw new WriteConflict();

        read(participants, dorsal, participant => {
          if (!participant || (participant.blockRevisions[block] ?? 0) !== blockRevision) {
            throw new WriteConflict();
          }

          if ((participant.results[block] ?? null) !== outcome) {
            if (outcome === null) delete participant.results[block];
            else participant.results[block] = outcome;

            participant.blockRevisions[block] = blockRevision + 1;
            participants.put(participant);
          }

          finish({ session, participant });
        });
      });
    });
  }

  return { loadSession, getParticipant, saveProfile, saveBlock };
}
