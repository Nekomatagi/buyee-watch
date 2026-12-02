/// <reference path="../pb_data/types.d.ts" />
// v0.5.1: one watch list per person.
// - items.owner = the signed-in user (from the Chrome extension)
// - people can only see and change their own items and history
// - new accounts only through Google sign-in (no password sign-up)

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users');
    const items = app.findCollectionByNameOrId('items');
    const history = app.findCollectionByNameOrId('history');

    items.fields.add(new RelationField({ name: 'owner', collectionId: users.id, maxSelect: 1, cascadeDelete: true }));
    items.indexes = [
      'CREATE INDEX idx_items_status_end ON items (status, end_time)',
      // One record per person per auction. Old items have no owner; they stay unique by auction.
      "CREATE UNIQUE INDEX idx_items_owner_auction ON items (owner, auction_id) WHERE auction_id != ''",
    ];
    const mine = 'owner = @request.auth.id';
    items.listRule = mine;
    items.viewRule = mine;
    items.updateRule = mine + ' && (@request.body.owner:isset = false || @request.body.owner = @request.auth.id)';
    items.deleteRule = mine;
    items.createRule = "@request.auth.id != '' && @request.body.owner = @request.auth.id";
    app.save(items);

    history.listRule = 'item.owner = @request.auth.id';
    history.viewRule = 'item.owner = @request.auth.id';
    app.save(history);

    users.createRule = '@request.context = "oauth2"';
    app.save(users);
  },
  (app) => {
    const signedIn = "@request.auth.id != ''";
    const items = app.findCollectionByNameOrId('items');
    items.fields.removeByName('owner');
    items.indexes = [
      'CREATE INDEX idx_items_status_end ON items (status, end_time)',
      "CREATE UNIQUE INDEX idx_items_auction ON items (auction_id) WHERE auction_id != ''",
    ];
    items.listRule = signedIn;
    items.viewRule = signedIn;
    items.createRule = signedIn;
    items.updateRule = signedIn;
    items.deleteRule = signedIn;
    app.save(items);
    const history = app.findCollectionByNameOrId('history');
    history.listRule = signedIn;
    history.viewRule = signedIn;
    app.save(history);
    const users = app.findCollectionByNameOrId('users');
    users.createRule = null;
    app.save(users);
  }
);
