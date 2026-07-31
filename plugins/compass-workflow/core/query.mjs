function normalize(value) {
  return String(value || "").trim().toLowerCase();
}

function values(value) {
  if (Array.isArray(value)) return value.flatMap(values);
  return value === undefined || value === null ? [] : [String(value)];
}

export function matchesRecordQuery(record, query, extraValues = []) {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const searchable = normalize([
    record.id,
    record.title,
    record.content,
    record.scope?.modules,
    record.scope?.paths,
    extraValues,
  ].flatMap(values).join(" "));
  return terms.every((term) => searchable.includes(term));
}
