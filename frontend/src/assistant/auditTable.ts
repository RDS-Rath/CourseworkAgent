export function auditTable(input: string, delimiter: "," | "\t") {
  const records: string[][] = [];
  let row: string[] = [];
  let field = "", quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char === '"' && quoted && input[i + 1] === '"') { field += '"'; i++; continue; }
    if (char === '"' && (quoted || !field)) { quoted = !quoted; continue; }
    if (quoted || (char !== delimiter && char !== "\n" && char !== "\r")) { field += char; continue; }
    row.push(field); field = "";
    if (char === delimiter) continue;
    if (char === "\r" && input[i + 1] === "\n") i++;
    if (row.some(Boolean) || row.length > 1) records.push(row);
    row = [];
  }
  if (quoted) throw new Error("Unclosed quoted field.");
  if (row.length || field) records.push([...row, field]);
  if (!records.length) throw new Error("The dataset is empty.");
  const [header, ...data] = records;
  if (header.some(name => !name.trim())) throw new Error("A column header is empty.");
  const failures = data.flatMap((line, index) => line.length === header.length ? [] : [index + 2]);
  return { columns: header.length, rows: data.length, failures };
}
