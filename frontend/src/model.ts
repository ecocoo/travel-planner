export const today = () => {
  const d = new Date()
  return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
export const addDays = (s: string, n: number) =>
  new Date(Date.parse(s) + n * 86400000).toISOString().slice(0, 10)
export const countDays = (a: string, b: string) => 1 + (Date.parse(b) - Date.parse(a)) / 86400000
export function date(s: string, year = false) {
  return new Date(s.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: year ? 'numeric' : undefined,
    timeZone: 'UTC',
  })
}
export const period = (a: string, b: string) =>
  a === b
    ? date(a, true)
    : (a.slice(0, 7) === b.slice(0, 7) ? Number(a.slice(8)) : date(a, a.slice(0, 4) !== b.slice(0, 4))) +
      '–' +
      date(b, true)
export function count(n: number, forms: string[]) {
  return (
    n +
    ' ' +
    forms[n % 100 >= 11 && n % 100 <= 14 ? 2 : n % 10 === 1 ? 0 : n % 10 >= 2 && n % 10 <= 4 ? 1 : 2]
  )
}
export const days = (n: number) => count(n, ['день', 'дня', 'дней'])
export const stops = (n: number) => count(n, ['остановка', 'остановки', 'остановок'])
export const initials = (s: string) =>
  s
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
export const homeCity = 'yekaterinburg'
export function safeUrl(url?: string | null) {
  try {
    const parsed = new URL(url ?? '')
    return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : ''
  } catch {
    return ''
  }
}
