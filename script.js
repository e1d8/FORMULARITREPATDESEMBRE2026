import { blockCount } from './scoring.js?v=1';
import { ConfigurationError, loadScoring, openFirestore } from './firestore-client.js?v=1';
import { openParticipantStore, WriteConflict } from './participant-store.js?v=5';

const byId = id => document.getElementById(id);
const formatNumber = new Intl.NumberFormat('ca-ES', { useGrouping: 'always' });
const formatPoints = (points, unit = 'punts') => formatNumber.format(points) + ' ' + unit;

const profileDialog = byId('profile-dialog');
const profileForm = byId('profile-form');
const profileFields = byId('profile-fields');
const dorsalInput = byId('dorsal');
const nameInput = byId('participant-name-input');
const categoryInputs = [...profileForm.querySelectorAll('input[name="category"]')];
const editProfile = byId('edit-profile');
const cancelProfile = byId('cancel-profile');
const profileError = byId('profile-error');
const saveProfileButton = byId('save-profile');
const eligibilityDialog = byId('eligibility-dialog');

const blockDialog = byId('block-dialog');
const blockForm = byId('block-form');
const blockFields = byId('block-fields');
const blockGrid = byId('block-grid');
const blockError = byId('block-error');
const saveBlockButton = byId('save-block');
const totalOutput = byId('total');

const parameters = new URLSearchParams(location.search);
const blockParameters = parameters.getAll('bloc');
const [blockParameter] = blockParameters;
const qrBlock = Number(blockParameter);
let pendingBlock = blockParameters.length === 1 && String(qrBlock) === blockParameter &&
  Number.isInteger(qrBlock) && qrBlock >= 1 && qrBlock <= blockCount ? qrBlock : null;

const cards = new Map();
const participants = new Map();
let store;
let scoring;
let snapshot;
let profileSnapshot;
let blockEdit;

function showMessage(element, message = '') {
  element.textContent = message;
  element.hidden = !message;
}

function statusFor(outcome) {
  if (!outcome) return 'Pendent';
  return scoring.flashEnabled && outcome === 'flash' ? 'Flaix' : 'Encadenat';
}

function visibleOutcome(outcome) {
  return outcome && !scoring.flashEnabled ? 'regular' : outcome;
}

function clearBlockRoute() {
  const url = new URL(location.href);
  url.searchParams.delete('bloc');
  history.replaceState(history.state, '', url);
  pendingBlock = null;
}

function updateSnapshot(value) {
  snapshot = value;
  if (value.participant) participants.set(value.participant.dorsal, value.participant);
  renderDashboard();
}

async function getParticipant(dorsal) {
  if (!participants.has(dorsal)) participants.set(dorsal, await store.getParticipant(dorsal));
  return participants.get(dorsal);
}

async function reloadSession() {
  const latest = await store.loadSession();
  participants.clear();
  updateSnapshot(latest);
}

function buildCards() {
  const template = byId('block-template');
  const fragment = document.createDocumentFragment();

  for (let block = 1; block <= blockCount; block += 1) {
    const button = template.content.firstElementChild.cloneNode(true);
    button.dataset.block = block;
    button.querySelector('.block-label').textContent = 'Bloc ' + block;
    cards.set(block, { button, status: button.querySelector('.block-status') });
    fragment.append(button);
  }

  blockGrid.replaceChildren(fragment);
}

function renderDashboard() {
  const participant = snapshot.participant;
  const results = participant?.results ?? {};
  showMessage(byId('participant-heading'), participant?.name ?? '');
  showMessage(byId('participant-bib'), participant ? '#' + participant.dorsal : '');
  byId('participant-details').textContent = participant?.category ?? '';
  editProfile.setAttribute('aria-label', participant ? 'Edita el perfil' : 'Registra’t');
  totalOutput.value = formatPoints(scoring.total(results));

  let completed = 0;
  for (const [block, { button, status }] of cards) {
    const outcome = results[block] ?? null;
    button.disabled = !participant;
    button.dataset.outcome = visibleOutcome(outcome) ?? 'pending';
    status.textContent = statusFor(outcome);
    if (outcome) completed += 1;
  }
  byId('completed-count').textContent = completed + ' de ' + blockCount + ' registrats';
}

function openPendingBlock() {
  if (pendingBlock !== null) openBlock(pendingBlock);
}

function fillProfile(participant) {
  dorsalInput.value = participant?.dorsal ?? '';
  nameInput.value = participant?.name ?? '';
  for (const input of categoryInputs) input.checked = input.value === participant?.category;
}

function openProfile() {
  profileSnapshot = snapshot;
  fillProfile(snapshot.participant);
  clearProfileError();
  cancelProfile.hidden = !snapshot.participant;
  profileDialog.showModal();
}

function clearProfileError() {
  showMessage(profileError);
  for (const input of [dorsalInput, nameInput, ...categoryInputs]) input.removeAttribute('aria-invalid');
}

function rejectProfile(input, message) {
  input.setAttribute('aria-invalid', 'true');
  showMessage(profileError, message);
  input.focus();
}

function readProfile() {
  const rawDorsal = dorsalInput.value.trim();
  const dorsal = rawDorsal.replace(/^0+/, '');
  const name = nameInput.value.trim();
  const category = profileForm.elements.category.value;

  if (!/^[0-9]{1,20}$/.test(rawDorsal) || !dorsal) {
    rejectProfile(dorsalInput, 'Introdueix un número major que zero.');
    return null;
  }
  if (!name || name.length > nameInput.maxLength) {
    rejectProfile(nameInput, 'Introdueix un nom d’entre 1 i 30 caràcters.');
    return null;
  }
  if (!category) {
    rejectProfile(categoryInputs[0], 'Tria una categoria.');
    return null;
  }
  return { dorsal, name, category };
}

async function recoverProfileConflict(dorsal) {
  await reloadSession();
  const target = await getParticipant(dorsal);
  profileSnapshot = snapshot;
  cancelProfile.hidden = !snapshot.participant;
  const current = target ? ' El perfil actual és ' + target.name + ' (' + target.category + ').' : '';
  showMessage(profileError, 'Les dades han canviat en una altra sessió.' + current + ' Revisa els canvis abans de guardar.');
}

profileForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (profileFields.disabled) return;

  clearProfileError();
  const profile = readProfile();
  if (!profile) return;

  const original = profileSnapshot;
  profileFields.disabled = true;
  saveProfileButton.textContent = 'Guardant…';
  let saved = false;
  try {
    const target = original.participant?.dorsal === profile.dorsal ?
      original.participant : participants.get(profile.dorsal);
    const value = await store.saveProfile(profile, {
      sessionRevision: original.session.revision,
      profileRevision: target?.profileRevision ?? (participants.has(profile.dorsal) ? 0 : undefined)
    });
    updateSnapshot(value);
    saved = true;
  } catch (error) {
    try {
      if (!(error instanceof WriteConflict)) throw error;
      await recoverProfileConflict(profile.dorsal);
    } catch {
      showMessage(profileError, 'No s’han pogut guardar les dades. Torna-ho a provar.');
    }
  } finally {
    profileFields.disabled = false;
    saveProfileButton.textContent = 'Guarda';
  }

  if (saved) {
    profileDialog.close();
    if (pendingBlock !== null) openPendingBlock();
    else editProfile.focus({ preventScroll: true });
  } else {
    saveProfileButton.focus({ preventScroll: true });
  }
});

dorsalInput.addEventListener('beforeinput', event => {
  if (event.inputType === 'insertText' && /\D/.test(event.data ?? '')) event.preventDefault();
});

dorsalInput.addEventListener('input', () => {
  const { value, selectionStart } = dorsalInput;
  const digits = value.replace(/\D/g, '');
  if (digits === value) return;

  const cursor = value.slice(0, selectionStart).replace(/\D/g, '').length;
  dorsalInput.value = digits;
  dorsalInput.setSelectionRange(cursor, cursor);
});

profileForm.addEventListener('input', clearProfileError);
for (const eventType of ['click', 'change']) {
  profileForm.addEventListener(eventType, event => {
    if (event.target.name === 'category' && event.target.value === 'Altre' && !eligibilityDialog.open) {
      eligibilityDialog.showModal();
    }
  });
}
profileDialog.addEventListener('cancel', event => {
  if (!snapshot.participant || profileFields.disabled) event.preventDefault();
});
cancelProfile.addEventListener('click', () => profileDialog.close());
editProfile.addEventListener('click', openProfile);

function openBlock(block) {
  if (!snapshot.participant) return;
  fillBlock(block);
  blockDialog.showModal();
  byId('block-title').focus({ preventScroll: true });
}

function fillBlock(block) {
  const { participant, session } = snapshot;
  const outcome = participant.results[block] ?? null;
  blockEdit = {
    block,
    dorsal: participant.dorsal,
    sessionRevision: session.revision,
    blockRevision: participant.blockRevisions[block] ?? 0,
    outcome
  };

  byId('block-title').textContent = 'Bloc ' + block;
  byId('flash-points').textContent = formatPoints(scoring.pointsFor(block, 'flash'), 'pts');
  byId('regular-points').textContent = formatPoints(scoring.pointsFor(block, 'regular'), 'pts');
  byId('not-completed-option').hidden = !outcome;
  byId('not-completed-outcome').disabled = !outcome;
  blockForm.elements.outcome.value = visibleOutcome(outcome) ?? '';
  if (!outcome) blockForm.reset();
  showMessage(blockError);
  syncBlockSave();
}

function syncBlockSave() {
  const selected = blockForm.elements.outcome.value;
  saveBlockButton.disabled = !selected || selected === visibleOutcome(blockEdit.outcome);
}

async function recoverBlockConflict(edit, outcome) {
  await reloadSession();
  if (snapshot.participant?.dorsal !== edit.dorsal) {
    blockDialog.close();
    showMessage(byId('dashboard-message'), 'El dorçal actiu ha canviat en una altra pestanya. Torna a obrir el bloc per a continuar.');
    if (!snapshot.participant) openProfile();
    return;
  }
  fillBlock(edit.block);
  if (visibleOutcome(blockEdit.outcome) === outcome) {
    showMessage(blockError, 'El resultat que has triat ja està guardat.');
    return;
  }
  blockForm.elements.outcome.value = outcome ?? 'not-completed';
  showMessage(blockError, 'El resultat actual és «' + statusFor(blockEdit.outcome) + '». Revisa el canvi abans de guardar.');
}

async function persistBlock(outcome) {
  if (!blockEdit || blockFields.disabled) return;
  const edit = blockEdit;

  showMessage(blockError);
  blockFields.disabled = true;
  saveBlockButton.textContent = 'Guardant…';
  let saved = false;
  try {
    const value = await store.saveBlock(edit.dorsal, edit.block, outcome, edit);
    updateSnapshot(value);
    saved = true;
  } catch (error) {
    try {
      if (!(error instanceof WriteConflict)) throw error;
      await recoverBlockConflict(edit, outcome);
    } catch {
      showMessage(blockError, 'No s’ha pogut guardar el resultat. Torna-ho a provar.');
    }
  } finally {
    blockFields.disabled = false;
    saveBlockButton.textContent = 'Guarda';
  }

  if (saved) blockDialog.close();
  else if (blockDialog.open) {
    syncBlockSave();
    byId('block-title').focus({ preventScroll: true });
  }
}

blockGrid.addEventListener('click', event => {
  const button = event.target.closest('button[data-block]');
  if (button) openBlock(Number(button.dataset.block));
});
blockForm.addEventListener('change', () => {
  showMessage(blockError);
  syncBlockSave();
});
blockForm.addEventListener('submit', event => {
  event.preventDefault();
  if (saveBlockButton.disabled) return;
  const outcome = blockForm.elements.outcome.value;
  if (outcome === 'not-completed' && blockEdit?.outcome) {
    persistBlock(null);
  } else if (outcome === 'regular' || (scoring.flashEnabled && outcome === 'flash')) {
    persistBlock(outcome);
  }
});
byId('cancel-block').addEventListener('click', () => blockDialog.close());
blockDialog.addEventListener('cancel', event => {
  if (blockFields.disabled) event.preventDefault();
});
blockDialog.addEventListener('close', () => {
  if (pendingBlock !== null) clearBlockRoute();
  if (blockEdit && snapshot.participant && !profileDialog.open) {
    cards.get(blockEdit.block).button.focus({ preventScroll: true });
  }
  blockEdit = null;
});

async function start() {
  const message = byId('startup-message');
  const retry = byId('startup-retry');
  retry.hidden = true;
  showMessage(message, 'S’està carregant el formulari…');
  try {
    const client = await openFirestore();
    scoring = await loadScoring(client);
    store ??= await openParticipantStore(client);
    buildCards();
    await reloadSession();
  } catch (error) {
    const text = error instanceof ConfigurationError ? error.message :
      'No s’han pogut carregar les dades. Comprova la connexió i torna-ho a provar.';
    showMessage(message, text);
    retry.hidden = false;
    return;
  }

  byId('flash-option').hidden = !scoring.flashEnabled;
  byId('flash-outcome').disabled = !scoring.flashEnabled;
  byId('scoring-explainer').hidden = !scoring.flashEnabled;

  if (blockParameters.length && pendingBlock === null) {
    clearBlockRoute();
    showMessage(byId('dashboard-message'), 'L’enllaç no identifica cap bloc. Tria’l en la graella.');
  }
  byId('startup').hidden = true;
  byId('dashboard').hidden = false;

  if (!snapshot.participant) openProfile();
  else openPendingBlock();
}

byId('startup-retry').addEventListener('click', start);
start();
