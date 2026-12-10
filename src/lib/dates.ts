/** Todo el sistema trabaja en hora de Buenos Aires, sin importar la zona de la PC. */
export const TZ = 'America/Argentina/Buenos_Aires'

const hourFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: TZ })

/** Hora (0-23) en Buenos Aires. */
export const arHour = (d: Date = new Date()): number => Number(hourFmt.format(d))

/** Saludo según la hora de Buenos Aires. */
export const greeting = (d: Date = new Date()): string => {
  const h = arHour(d)
  return h < 12 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches'
}

/** "jueves, 10 de diciembre" */
export const formatLongDate = (d: Date = new Date()): string =>
  d.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ })

/** "10/12 14:35" */
export const formatShortDateTime = (iso: string | Date): string =>
  new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: TZ })

/** Fecha calendario (YYYY-MM-DD) en Buenos Aires. */
export const arDate = (d: Date = new Date()): string => d.toLocaleDateString('en-CA', { timeZone: TZ })
