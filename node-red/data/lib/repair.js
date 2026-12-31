'use strict';
// One-time repair (v0.7.68). In December 2026 the server closed these 12 auctions while the PC had no
// internet, and saved the last price it saw as the final price. Here they are only opened again: the
// normal scheduler then reads each one on Yahoo, politely, and does what it always does:
//   Yahoo shows the end      -> the real final price and the photo replace the wrong line in the archive
//   it was listed again      -> it is watched again; the old line stays until the new round ends
//   Yahoo only gives errors  -> the old price stays, marked "last seen"
const fs = require('node:fs');

const WRONG = ['b1255570127', 'd1217353859', 'd1254558215', 'l1254566723', 't1254557426', 'j1254570570', 'j1251872571', 'h1254578792', 'o1226410563', '1247802741', 's1247823013', '1247810413'];

function createRepair({ pb, archive, file, ids = WRONG, logger, retryMs = 5 * 60 * 1000, now = () => new Date() }) {
  // Returns the number of items opened again. Runs once: the file says it is done.
  async function run() {
    if (fs.existsSync(file)) return 0;
    try {
      let opened = 0;
      const missing = [];
      for (const id of ids) {
        const rows = (await pb.list('items', { filter: 'status = "ended" && auction_id = "' + id + '"', fields: 'id,auction_id,status' })).filter((i) => i.auction_id === id && i.status === 'ended');
        if (!rows.length) {
          missing.push(id); // nobody has it on a list any more: the archive line stays as it is
          continue;
        }
        archive.reopen(id);
        for (const r of rows) {
          await pb.update('items', r.id, { status: 'running', next_check_at: '', final_price: 0, error: '' });
          opened++;
        }
      }
      fs.writeFileSync(file, JSON.stringify({ at: now().toISOString(), opened, missing }));
      logger.info('repair.opened', { opened, auctions: ids.length - missing.length, missing: missing.length });
      return opened;
    } catch (e) {
      // The database is not ready yet: items already opened are "running" now and are not touched twice.
      logger.warn('repair.waiting', { error: e });
      setTimeout(run, retryMs).unref();
      return 0;
    }
  }
  return { run };
}

module.exports = { createRepair, WRONG };
