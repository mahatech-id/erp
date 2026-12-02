'use strict';
const { AsyncLocalStorage } = require('node:async_hooks');
const storage = new AsyncLocalStorage();
function validSchema(schema) { return typeof schema === 'string' && /^(public|maha_branch_[1-9][0-9]*)$/.test(schema); }
function runBranch(schema, fn) { if (!validSchema(schema)) throw new Error('Invalid branch schema'); return storage.run(Object.freeze({schema}), fn); }
function branchSchema() { return storage.getStore()?.schema || 'public'; }
module.exports = { runBranch, branchSchema, validSchema };
