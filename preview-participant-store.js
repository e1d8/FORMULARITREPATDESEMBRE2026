import { WriteConflict } from './participant-store.js?v=5';

export function openPreviewParticipantStore() {
  const participants = new Map();
  let session = { dorsal: null, revision: 0 };

  function getParticipant(dorsal) {
    return participants.get(dorsal) ?? null;
  }

  function loadSession() {
    return { session, participant: getParticipant(session.dorsal) };
  }

  function saveProfile(profile, { sessionRevision, profileRevision }) {
    const stored = getParticipant(profile.dorsal);
    const revision = stored?.profileRevision ?? 0;
    if (session.revision !== sessionRevision || (profileRevision != null && revision !== profileRevision)) {
      throw new WriteConflict();
    }

    const changed = !stored || stored.name !== profile.name || stored.category !== profile.category;
    const participant = changed ? {
      results: {},
      blockRevisions: {},
      ...stored,
      ...profile,
      profileRevision: revision + 1
    } : stored;
    participants.set(profile.dorsal, participant);
    if (session.dorsal !== profile.dorsal) {
      session = { dorsal: profile.dorsal, revision: session.revision + 1 };
    }
    return { session, participant };
  }

  function saveBlock(dorsal, block, outcome, { sessionRevision, blockRevision }) {
    const stored = getParticipant(dorsal);
    if (!stored || session.dorsal !== dorsal || session.revision !== sessionRevision ||
        (stored.blockRevisions[block] ?? 0) !== blockRevision) {
      throw new WriteConflict();
    }
    if ((stored.results[block] ?? null) === outcome) return { session, participant: stored };

    const results = { ...stored.results };
    if (outcome === null) delete results[block];
    else results[block] = outcome;

    const participant = { ...stored, results, blockRevisions: { ...stored.blockRevisions, [block]: blockRevision + 1 } };
    participants.set(dorsal, participant);
    return { session, participant };
  }

  return { loadSession, getParticipant, saveProfile, saveBlock };
}
