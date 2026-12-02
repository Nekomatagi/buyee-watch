/// <reference path="../pb_data/types.d.ts" />
// Watch tab database: items (one per watched auction) + history (one row per hourly check).
// Only signed-in users (the app) and the server (superuser) can read or write.

migrate(
  (app) => {
    const signedIn = "@request.auth.id != ''";

    const items = new Collection({
      type: 'base',
      name: 'items',
      listRule: signedIn,
      viewRule: signedIn,
      createRule: signedIn,
      updateRule: signedIn,
      deleteRule: signedIn,
      fields: [
        { type: 'text', name: 'auction_id', max: 20 },
        { type: 'url', name: 'url' },
        { type: 'select', name: 'status', values: ['new', 'running', 'ended', 'error'], maxSelect: 1, required: true },
        { type: 'text', name: 'error', max: 300 },
        { type: 'text', name: 'title_ja', max: 300 },
        { type: 'text', name: 'title_en', max: 300 },
        { type: 'text', name: 'summary_en', max: 600 },
        { type: 'number', name: 'summary_tries', onlyInt: true },
        { type: 'url', name: 'image_url' },
        { type: 'text', name: 'condition', max: 100 },
        { type: 'number', name: 'start_price' },
        { type: 'number', name: 'price' },
        { type: 'number', name: 'bids', onlyInt: true },
        { type: 'number', name: 'final_price' },
        { type: 'date', name: 'end_time' },
        { type: 'bool', name: 'auto_extend' },
        { type: 'bool', name: 'alert_5m' },
        { type: 'bool', name: 'alert_1h' },
        { type: 'bool', name: 'alert_jump' },
        { type: 'date', name: 'notified_1h_for' },
        { type: 'date', name: 'notified_5m_for' },
        { type: 'number', name: 'extension_emails', onlyInt: true },
        { type: 'date', name: 'last_checked' },
        { type: 'autodate', name: 'created', onCreate: true, onUpdate: false },
        { type: 'autodate', name: 'updated', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_items_status_end ON items (status, end_time)',
        // One record per auction (empty IDs allowed while a link is still "new").
        "CREATE UNIQUE INDEX idx_items_auction ON items (auction_id) WHERE auction_id != ''",
      ],
    });
    app.save(items);

    const history = new Collection({
      type: 'base',
      name: 'history',
      listRule: signedIn,
      viewRule: signedIn,
      createRule: null, // server only
      updateRule: null,
      deleteRule: null,
      fields: [
        { type: 'relation', name: 'item', collectionId: items.id, cascadeDelete: true, maxSelect: 1, required: true },
        { type: 'date', name: 'checked_at', required: true },
        { type: 'number', name: 'price' },
        { type: 'number', name: 'bids', onlyInt: true },
      ],
      indexes: ['CREATE INDEX idx_history_item ON history (item, checked_at)'],
    });
    app.save(history);

    // No public sign-up: only the owner creates the app's user account.
    const users = app.findCollectionByNameOrId('users');
    users.createRule = null;
    app.save(users);
  },
  (app) => {
    app.delete(app.findCollectionByNameOrId('history'));
    app.delete(app.findCollectionByNameOrId('items'));
  }
);
