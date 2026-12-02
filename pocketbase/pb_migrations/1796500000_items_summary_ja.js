/// <reference path="../pb_data/types.d.ts" />
// v0.7.24: a Japanese 2-line summary next to the English one (CEO, 2 Dec 22:43), kept in the price archive.
migrate(
  (app) => {
    const items = app.findCollectionByNameOrId('items');
    items.fields.add(new TextField({ name: 'summary_ja', max: 600 }));
    app.save(items);
  },
  (app) => {
    const items = app.findCollectionByNameOrId('items');
    items.fields.removeByName('summary_ja');
    app.save(items);
  }
);
