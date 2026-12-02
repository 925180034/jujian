export function hasFields(value: unknown, names: readonly string[]): value is Record<string, unknown> {
  return !!value && Object.prototype.toString.call(value) === '[object Object]' &&
    Object.keys(value).every(key => names.includes(key));
}
export function validLivingTimestamp(value:unknown): value is string {
  if (typeof value !== 'string') return false;
  const parts = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,3})?)?(Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)$/.exec(value);
  if (!parts || !Number.isFinite(Date.parse(value))) return false;
  const [, year, month, day] = parts;
  const date = new Date(year+'-'+month+'-'+day+'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === year+'-'+month+'-'+day;
}
