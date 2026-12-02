/// <reference path="../pb_data/types.d.ts" />
// v0.5.4: keep PocketBase's own request log (includes sign-ins) for 30 days instead of 5,
// and show the right name in the admin page.
migrate(
  (app) => {
    const settings = app.settings();
    settings.meta.appName = 'Buyee Watch';
    settings.logs.maxDays = 30;
    app.save(settings);
  },
  (app) => {
    const settings = app.settings();
    settings.logs.maxDays = 5;
    app.save(settings);
  }
);
