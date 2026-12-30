// Both the engine and the release list use three decimal numbers, with up to six digits each.
export function version(text: string | undefined) {
  if (typeof text === 'string' && /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(text)) return text.split('.').map(Number)
}

export function newer(candidate: string, current: string | undefined) {
  const a = version(candidate), b = version(current)
  if (!a || !b) return false
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}
