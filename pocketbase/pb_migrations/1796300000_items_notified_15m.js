/// <reference path="../pb_data/types.d.ts" />
// v0.7.15: "15 minutes left" email. Remembers which end time it was sent for (once per auction).
migrate(
  (app) => {
    const items = app.findCollectionByNameOrId('items');
    items.fields.add(new DateField({ name: 'notified_15m_for' }));
    app.save(items);
  },
  (app) => {
    const items = app.findCollectionByNameOrId('items');
    items.fields.removeByName('notified_15m_for');
    app.save(items);
  }
);
