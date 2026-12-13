/** Naive timestamps are compared as store-local wall time. Explicit offsets
 * are normalized to UTC. Unknown values fall back to stable roster order. */
export function registrationTime(raw: string): number | undefined {
  const s = raw.trim()
  if (/^\d{5}(?:\.\d+)?$/.test(s) && Number(s) >= 25569 && Number(s) < 73051)
    return Math.round((Number(s) - 25569) * 86400000)
  const match = /^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(am|pm)?\s*(Z|[+-]\d\d:?\d\d)?)?$/i.exec(s)
  if (!match) return
  const parts = match[1].split(/[-/]/).map(Number)
  const [year,month,day] = parts[0] >= 1000 ? parts : [parts[2],parts[0],parts[1]]
  const hour = Number(match[2] ?? 0), minute = Number(match[3] ?? 0), second = Number(match[4] ?? 0)
  if (year < 1970 || year > 2200 || hour > 23 || minute > 59 || second > 59 || (match[6] && (hour < 1 || hour > 12))) return
  const h = match[6] ? hour % 12 + (/pm/i.test(match[6]) ? 12 : 0) : hour
  const date = new Date(Date.UTC(year,month-1,day,h,minute,second,Number(((match[5] ?? '')+'000').slice(0,3))))
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return
  const ms = match[7] ? Date.parse(date.toISOString().slice(0,-1) + match[7]) : date.getTime()
  return Number.isFinite(ms) ? ms : undefined
}
