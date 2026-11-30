// Argentina has been three hours behind UTC all year round, with no daylight saving time.
const ARGENTINA_OFFSET = 3 * 60 * 60 * 1000;

type Programado = {
  tipo?: string;
  horaDesde: Date | string;
  horaHasta: Date | string;
};

/** The same day and time of `base` (Argentine clock) in another year; 29 February falls on the 28th. */
function enElAnio(base: Date, anio: number): number {
  const reloj = new Date(base.getTime() - ARGENTINA_OFFSET);
  const mes = reloj.getUTCMonth();
  const ultimoDia = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();

  return (
    Date.UTC(
      anio,
      mes,
      Math.min(reloj.getUTCDate(), ultimoDia),
      reloj.getUTCHours(),
      reloj.getUTCMinutes(),
      reloj.getUTCSeconds()
    ) + ARGENTINA_OFFSET
  );
}

/**
 * Start and end of the current or next time an event happens, or null once it is history.
 * `horaDesde` and `horaHasta` are the first time; a festivity repeats them every year.
 */
export function proximaOcurrencia(evento: Programado, ahora: Date) {
  const desde = new Date(evento.horaDesde);
  const hasta = new Date(evento.horaHasta);

  if (evento.tipo !== 'festividad') {
    return hasta > ahora ? { desde, hasta } : null;
  }

  const duracion = hasta.getTime() - desde.getTime();
  const anioActual = new Date(ahora.getTime() - ARGENTINA_OFFSET).getUTCFullYear();
  // Last year's edition may still be running if it crosses the new year.
  let anio = Math.max(
    new Date(desde.getTime() - ARGENTINA_OFFSET).getUTCFullYear(),
    anioActual - 1
  );
  let inicio = enElAnio(desde, anio);
  while (inicio + duracion <= ahora.getTime()) {
    anio += 1;
    inicio = enElAnio(desde, anio);
  }

  return { desde: new Date(inicio), hasta: new Date(inicio + duracion) };
}
