/** "25 min ago"-style age of an ISO time, for showing how old a cached copy is. */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  if (s < 90) return 'just now'
  if (s < 90 * 60) return `${Math.round(s / 60)} min ago`
  if (s < 36 * 3600) return `${(s / 3600).toFixed(1).replace(/\.0$/, '')} h ago`
  return `${Math.round(s / 86400)} days ago`
}

/** An OpenStreetMap link centred on a point, with a marker. */
export function mapHref(latitude: number, longitude: number, zoom = 11): string {
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=${zoom}/${latitude}/${longitude}`
}
