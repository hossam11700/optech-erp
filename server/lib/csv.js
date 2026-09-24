// Encodes a value as a CSV cell, neutralising spreadsheet formula injection.
function csvCell(v) {
  if (v === null || v === undefined) return '""';
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r\n]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

module.exports = { csvCell };