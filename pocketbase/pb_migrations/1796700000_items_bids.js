/// <reference path="../pb_data/types.d.ts" />
// v0.7.58 (Sprint 3 story 1): your bid on an item. Kind "bid" or "snipe", your maximum in yen,
// when Buyee fires the snipe, when you set it, and the max we already warned about.
migrate(
  (app) => {
    const items = app.findCollectionByNameOrId('items');
    items.fields.add(new TextField({ name: 'bid_kind', max: 10 }));
    items.fields.add(new NumberField({ name: 'bid_max', min: 0 }));
    items.fields.add(new DateField({ name: 'bid_at' }));
    items.fields.add(new DateField({ name: 'bid_set_at' }));
    items.fields.add(new TextField({ name: 'bid_warned', max: 20 }));
    app.save(items);
  },
  (app) => {
    const items = app.findCollectionByNameOrId('items');
    for (const n of ['bid_kind', 'bid_max', 'bid_at', 'bid_set_at', 'bid_warned']) items.fields.removeByName(n);
    app.save(items);
  }
);
