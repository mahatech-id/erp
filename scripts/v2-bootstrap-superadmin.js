'use strict';
const { db } = require('../src/db');
const bcrypt = require('bcryptjs');
const password = process.env.MAHA_SUPERADMIN_PASSWORD;
if (process.env.MAHA_V2_STAGING !== '1' || !password || password.length < 16) throw new Error('Staging flag and password >=16 chars required.');
db.transaction(()=>{
  const role = db.prepare("SELECT id FROM roles WHERE name='SUPERADMIN'").get();
  if (!role) throw new Error('Run 01_registry.sql first');
  if (db.prepare("SELECT id FROM users WHERE username='superadmin'").get()) throw new Error('SUPERADMIN already exists; no password overwritten');
  db.prepare("INSERT INTO users(username,password_hash,role_id,active) VALUES('superadmin',?,?,1)").run(bcrypt.hashSync(password,12),role.id);
})();
console.log('SUPERADMIN created. Remove MAHA_SUPERADMIN_PASSWORD from shell.');
