/// <reference path="../pb_data/types.d.ts" />
// Sprint 2 (v0.7.0): one scheduler. Each item keeps its own next check time;
// history rows also keep the end time, so auto-extends show in the history.
migrate(
  (app) => {
    const items = app.findCollectionByNameOrId('items');
    items.fields.add(new DateField({ name: 'next_check_at' }));
    items.fields.add(new NumberField({ name: 'check_every', onlyInt: true }));
    items.fields.add(new NumberField({ name: 'jump_base' }));
    items.fields.add(new DateField({ name: 'jump_base_at' }));
    items.addIndex('idx_items_due', false, 'status, next_check_at', '');
    app.save(items);

    const history = app.findCollectionByNameOrId('history');
    history.fields.add(new DateField({ name: 'end_time' }));
    app.save(history);
  },
  (app) => {
    const items = app.findCollectionByNameOrId('items');
    items.removeIndex('idx_items_due');
    for (const f of ['next_check_at', 'check_every', 'jump_base', 'jump_base_at']) items.fields.removeByName(f);
    app.save(items);
    const history = app.findCollectionByNameOrId('history');
    history.fields.removeByName('end_time');
    app.save(history);
  }
);
