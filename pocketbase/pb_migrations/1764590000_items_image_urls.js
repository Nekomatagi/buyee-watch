/// <reference path="../pb_data/types.d.ts" />
// Adds image_urls: links to all listing photos (photos stay on Yahoo; nothing is stored).
migrate(
  (app) => {
    const items = app.findCollectionByNameOrId('items');
    items.fields.add(new JSONField({ name: 'image_urls', maxSize: 20000 }));
    app.save(items);
  },
  (app) => {
    const items = app.findCollectionByNameOrId('items');
    items.fields.removeByName('image_urls');
    app.save(items);
  }
);
