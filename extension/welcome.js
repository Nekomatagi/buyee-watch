import { getAuth, signIn, signOut, pictureSaved, termsAccepted, acceptTerms, serverTerms } from './shared.js';

const $ = (id) => document.getElementById(id);
$('ver').textContent = chrome.runtime.getManifest().version;

// Terms first (v0.2.0): the sign-in button stays off until the box is ticked; accounts that were
// already signed in see the terms with an Accept button.
async function show() {
  const a = await getAuth();
  let ok = await termsAccepted();
  if (a && !ok) ok = Boolean((await serverTerms(a.token) || {}).accepted);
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
}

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
