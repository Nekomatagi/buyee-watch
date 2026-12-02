/// <reference path="../pb_data/types.d.ts" />
// v0.5.2 fix: a visitor who is not signed in could see items with no owner
// (empty owner = empty sign-in). Now a sign-in is always required.

migrate(
  (app) => {
    const mine = "@request.auth.id != '' && owner = @request.auth.id";
    const items = app.findCollectionByNameOrId('items');
    items.listRule = mine;
    items.viewRule = mine;
    items.deleteRule = mine;
    items.updateRule = mine + ' && (@request.body.owner:isset = false || @request.body.owner = @request.auth.id)';
    app.save(items);

    const history = app.findCollectionByNameOrId('history');
    history.listRule = "@request.auth.id != '' && item.owner = @request.auth.id";
    history.viewRule = history.listRule;
    app.save(history);
  },
  (app) => {
    const items = app.findCollectionByNameOrId('items');
    items.listRule = 'owner = @request.auth.id';
    items.viewRule = 'owner = @request.auth.id';
    items.deleteRule = 'owner = @request.auth.id';
    items.updateRule = 'owner = @request.auth.id && (@request.body.owner:isset = false || @request.body.owner = @request.auth.id)';
    app.save(items);
    const history = app.findCollectionByNameOrId('history');
    history.listRule = 'item.owner = @request.auth.id';
    history.viewRule = history.listRule;
    app.save(history);
  }
);
