import { getAuth, signIn, signOut, pictureSaved, termsAccepted, acceptTerms, serverTerms, isTester, startTester, stopTester, rememberError, isStoreCopy } from './shared.js';
import { wireReport } from './report.js';

const $ = (id) => document.getElementById(id);
$('ver').textContent = chrome.runtime.getManifest().version;
$('zipNote').hidden = isStoreCopy();

// Terms first (v0.2.0): the sign-in button stays off until the box is ticked; accounts that were
// already signed in see the terms with an Accept button.
async function show() {
  const a = await getAuth();
  let ok = await termsAccepted();
  if (a && !ok) ok = Boolean((await serverTerms(a.token) || {}).accepted);
  const tester = await isTester();
  $('intro').hidden = Boolean(a);
  $('testerChip').hidden = !tester;
  $('testerOff').hidden = Boolean(a) || tester;
  $('testerOn').hidden = !tester;
  $('termsBox').hidden = ok;
  $('acceptOnly').hidden = !a || ok;
  $('signedOut').hidden = Boolean(a);
  $('signedIn').hidden = !a || !ok;
  if (a) $('email').textContent = a.email;
  $('picRow').hidden = !a || !ok || (await pictureSaved());
  $('signIn').disabled = !$('agree').checked;
  $('acceptOnly').disabled = !$('agree').checked;
}

function say(text, cls) {
  $('msg').textContent = text;
  $('msg').className = cls || '';
  if (cls === 'err') rememberError(text);
}

// Tester mode (v0.2.2). The button blinks until the browser has saved the change.
async function toggleTester(btn, change, text) {
  btn.classList.add('blink');
  await change();
  await show();
  btn.classList.remove('blink');
  say(text, 'ok');
}
$('startTester').addEventListener('click', (e) => toggleTester(e.currentTarget, startTester, 'Tester mode is on.'));
$('stopTester').addEventListener('click', (e) => toggleTester(e.currentTarget, stopTester, 'Tester mode is off. The test list is empty.'));
wireReport();

$('agree').addEventListener('change', show);

$('signIn').addEventListener('click', async () => {
  if (!$('agree').checked) return;
  say('Opening Google…');
  try {
    const email = await signIn();
    const a = await getAuth();
    await acceptTerms(a.token);
    say('Done. Signed in as ' + email + '. Terms accepted.', 'ok');
  } catch (e) {
    // Not invited, or the terms could not be saved: do not stay half signed in.
    await signOut();
    say(e.message, 'err');
  }
  show();
});

$('acceptOnly').addEventListener('click', async () => {
  if (!$('agree').checked) return;
  try {
    const a = await getAuth();
    await acceptTerms(a.token);
    say('Thank you. Terms accepted.', 'ok');
  } catch (e) {
    say(e.message, 'err');
  }
  show();
});

$('addPic').addEventListener('click', async () => {
  const a = await getAuth();
  say('Opening Google…');
  try {
    await signIn({ expectUserId: a && a.userId });
    say((await pictureSaved()) ? 'Done. Your picture is on the server.' : 'Signed in, but the server could not save the picture.', (await pictureSaved()) ? 'ok' : 'err');
  } catch (e) {
    say(e.message, 'err');
  }
  show();
});

$('signOut').addEventListener('click', async () => {
  await signOut();
  say('Signed out.');
  show();
});

show();
