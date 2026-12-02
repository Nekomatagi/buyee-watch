/// <reference path="../pb_data/types.d.ts" />
// v0.7.21: two priorities, Normal and High (CEO, 2 Dec).
//   users.priority  = the customer's default for all their items (empty = Normal)
//   items.priority  = this item's own choice (empty = follow the customer's default)
//   items.jump_email_at = when the last price-jump email went out (Normal: at most one a day)
// The old users.alert_level stays, so older versions still run after a rollback.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users');
    users.fields.add(new SelectField({ name: 'priority', values: ['normal', 'high'], maxSelect: 1 }));
    app.save(users);
    const items = app.findCollectionByNameOrId('items');
    items.fields.add(new SelectField({ name: 'priority', values: ['normal', 'high'], maxSelect: 1 }));
    items.fields.add(new DateField({ name: 'jump_email_at' }));
    app.save(items);
  },
  (app) => {
    const users = app.findCollectionByNameOrId('users');
    users.fields.removeByName('priority');
    app.save(users);
    const items = app.findCollectionByNameOrId('items');
    items.fields.removeByName('priority');
    items.fields.removeByName('jump_email_at');
    app.save(items);
  }
);
