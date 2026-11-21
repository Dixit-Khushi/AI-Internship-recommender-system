// db/index.js
// Database adapter selector.
//
// • No DATABASE_URL  → SQLite (development / prototyping)
// • DATABASE_URL set → PostgreSQL (production)
//
// Both adapters expose the same callback-style API:
//   db.get(sql, params, callback)
//   db.all(sql, params, callback)
//   db.run(sql, params, callback)
//
// To migrate:
//   1. Set DATABASE_URL in .env
//   2. Run  scripts/migrate_to_postgres.sql  to create the schema
//   3. Run  node scripts/migrate_sqlite_to_pg.js  to copy existing data

if (process.env.DATABASE_URL) {
    module.exports = require('./postgres');
} else {
    module.exports = require('./sqlite');
}
