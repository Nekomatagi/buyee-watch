/// <reference path="../pb_data/types.d.ts" />
// v0.7.9: each customer's alert level (Low / Normal / All). Empty = Low.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users');
    users.fields.add(new SelectField({ name: 'alert_level', values: ['low', 'normal', 'all'], maxSelect: 1 }));
    app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId('users');
    users.fields.removeByName('alert_level');
    app.save(users);
  }
);
