/// <reference path="../pb_data/types.d.ts" />
// v0.7.40 (Sprint 2A): three priorities, Low / Normal / High. "low" becomes a valid value.
// Empty still means "follow the customer's default", and the server default is now Low.
migrate(
  (app) => {
    for (const name of ['users', 'items']) {
      const c = app.findCollectionByNameOrId(name);
      const f = c.fields.getByName('priority');
      f.values = ['low', 'normal', 'high'];
      app.save(c);
    }
  },
  (app) => {
    for (const name of ['users', 'items']) {
      const c = app.findCollectionByNameOrId(name);
      const f = c.fields.getByName('priority');
      f.values = ['normal', 'high'];
      app.save(c);
    }
  }
);
