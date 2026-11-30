// Argentina has been three hours behind UTC all year round, with no daylight saving time.
const ARGENTINA_OFFSET = 3 * 60 * 60 * 1000;
const UN_DIA = 24 * 60 * 60 * 1000;

type Programado = {
  tipo?: string;
  horaDesde: Date | string;
  horaHasta: Date | string;
  /** Weekdays of a periodic event, from 1 (Monday) to 7 (Sunday). */
  dias?: number[] | null;
  /** Last date, as YYYY-MM-DD, on which a periodic event happens; none repeats forever. */
  repiteHasta?: string | null;
};

/** The next time a periodic event happens: its first time sets the date, the hour and the length. */
function proximaSemanal(evento: Programado, desde: Date, duracion: number, ahora: Date) {
  const reloj = (instante: number) => instante - ARGENTINA_OFFSET;
  const medianoche = (instante: number) => Math.floor(reloj(instante) / UN_DIA) * UN_DIA;
  const primerDia = medianoche(desde.getTime());
  const hora = reloj(desde.getTime()) - primerDia;
  // Yesterday's occurrence may still be running; a week ahead always holds the next one.
  const inicial = Math.max(primerDia, medianoche(ahora.getTime()) - UN_DIA);

  for (let dia = inicial; dia <= inicial + 8 * UN_DIA; dia += UN_DIA) {
    if (evento.repiteHasta && new Date(dia).toISOString().slice(0, 10) > evento.repiteHasta) break;
    const diaDeSemana = new Date(dia).getUTCDay() || 7;
    if (!evento.dias?.includes(diaDeSemana)) continue;
    const inicio = dia + hora + ARGENTINA_OFFSET;
    if (inicio + duracion > ahora.getTime()) {
      return { desde: new Date(inicio), hasta: new Date(inicio + duracion) };
    }
  }
  return null;
}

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
 * `horaDesde` and `horaHasta` are the first time; a festivity repeats them every year and a
 * periodic event on its weekdays.
 */
export function proximaOcurrencia(evento: Programado, ahora: Date) {
  const desde = new Date(evento.horaDesde);
  const hasta = new Date(evento.horaHasta);

  if (evento.tipo === 'periodico') {
    return proximaSemanal(evento, desde, hasta.getTime() - desde.getTime(), ahora);
  }
  if (evento.tipo !== 'festividad') {
    return hasta > ahora ? { desde, hasta } : null;
  }

  const anioDe = (fecha: Date) => new Date(fecha.getTime() - ARGENTINA_OFFSET).getUTCFullYear();
  // Both ends keep their date: an edition may cross the new year.
  const cruce = anioDe(hasta) - anioDe(desde);
  const edicion = (anio: number) => {
    const inicio = enElAnio(desde, anio);
    const fin = enElAnio(hasta, anio + cruce);
    // Moving a 29 February end to the 28th could put it before the start: keep the length then.
    const largo = hasta.getTime() - desde.getTime();
    return { inicio, fin: fin > inicio ? fin : inicio + largo };
  };
  // Last year's edition may still be running if it crosses the new year.
  let anio = Math.max(anioDe(desde), anioDe(ahora) - 1);
  while (edicion(anio).fin <= ahora.getTime()) {
    anio += 1;
  }

  const { inicio, fin } = edicion(anio);
  return { desde: new Date(inicio), hasta: new Date(fin) };
}
