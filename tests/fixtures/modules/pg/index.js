class Client {
  async connect() {}
  on() {}
  async query(sql, values = []) {
    if (/^SELECT /i.test(sql)) return { rows: [{ val: values[0] }] };
    if (/^INSERT INTO users /i.test(sql)) return { rows: [{ id: '12' }] };
    if (/^INSERT INTO app_sessions/i.test(sql)) return { rows: [{ affected: 1 }] };
    return { rows: [] };
  }
}
module.exports = { Client };
