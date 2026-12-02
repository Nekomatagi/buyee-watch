'use strict';
// Replaced by google-keys.js (installs, tests and rotates both Google keys). Kept so old shortcuts work.
require('./google-keys.js').main().catch((e) => {
  console.log('Error: ' + e.message);
  process.exitCode = 1;
});
