import { getAuth, signIn, signOut } from './shared.js';

const $ = (id) => document.getElementById(id);
$('ver').textContent = chrome.runtime.getManifest().version;

async function show() {
  const a = await getAuth();
  $('signedOut').hidden = Boolean(a);
  $('signedIn').hidden = !a;
  if (a) $('email').textContent = a.email;
}

function say(text, cls) {
  $('msg').textContent = text;
  $('msg').className = cls || '';
}

$('signIn').addEventListener('click', async () => {
  say('Opening Google…');
  try {
    const email = await signIn();
    say('Done. Signed in as ' + email + '.', 'ok');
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
