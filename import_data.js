const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const db = require('./database');

const CSV_FILE = path.join(__dirname, 'internship-dataset.csv');

const rows = [];

fs.createReadStream(CSV_FILE)
  .pipe(csv())
  .on('data', (data) => rows.push(data))
  .on('end', () => {
    if (rows.length === 0) {
      console.error('No rows found. Add CSV headers and data to internship-dataset.csv.');
      return;
    }

    db.serialize(() => {
      const stmt = db.prepare(`
        INSERT INTO internships (title, description, stipend, location, type, recruiter_id)
        VALUES (?, ?, ?, ?, ?, ?)
      `);

      rows.forEach((row) => {
        stmt.run(
          row.internship_title || 'Intern',
          `Company: ${row.company_name || 'Partner Company'}`,
          row.stipend || 'Unpaid',
          row.location || 'Remote',
          row.duration || 'Flexible',
          1
        );
      });

      stmt.finalize((err) => {
        if (err) {
          console.error('Insertion error:', err.message);
        } else {
          console.log(`Success: ${rows.length} internships inserted into database.sqlite!`);
        }
      });
    });
  })
  .on('error', (err) => {
    console.error('CSV read error:', err.message);
  });