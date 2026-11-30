import { orm } from '../shared/db/orm.js';
import { Mailer } from '../shared/mailer.js';
import { PuntoDeInteres } from '../puntoDeInteres/puntoDeInteres.entity.js';

export interface NewEventNotification {
  titulo: string;
  descripcion: string;
  horaDesde: string;
  horaHasta: string;
  puntoDeInteresId: number;
  tipo?: string;
  dias?: number[] | null;
  abreFeriado?: boolean | null;
  repiteHasta?: string | null;
}

const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'];

/** The lines that tell how an event repeats; none for a non periodic one. */
const repeticion = (evento: NewEventNotification): string[] => {
  if (evento.tipo === 'festividad') return ['Se repite todos los años.'];
  if (evento.tipo !== 'periodico' || !evento.dias?.length) return [];

  const dias = [...evento.dias].sort((a, b) => a - b).map((dia) => DIAS[dia - 1]);
  const lista = dias.length > 1 ? `${dias.slice(0, -1).join(', ')} y ${dias.at(-1)}` : dias[0];
  const hasta = evento.repiteHasta
    ? ` hasta el ${evento.repiteHasta.split('-').reverse().join('/')}`
    : '';
  const feriados =
    evento.abreFeriado == null
      ? []
      : [evento.abreFeriado ? 'Abre los feriados.' : 'No abre los feriados.'];
  return [`Se repite los ${lista}${hasta}.`, ...feriados];
};

const formatDateTime = (value: string) => {
  const date = new Date(value);
  const day = date.toLocaleDateString('es-AR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const time = date.toLocaleTimeString('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return `${day} a las ${time}`;
};

// Error messages may carry addresses or credentials, so only the codes are logged.
const errorCodes = (error: any) => ({
  code: error?.code ?? error?.name,
  responseCode: error?.responseCode,
});

export class EventoNotifier {
  constructor(private readonly mailer: Mailer) {}

  // Emails the users who have the event's point of interest in their favorites.
  // It never rejects, so callers can run it in the background.
  async notifyCreated(evento: NewEventNotification): Promise<void> {
    try {
      if (!this.mailer.isConfigured()) return;

      const pdi = await orm.em
        .fork()
        .findOne(PuntoDeInteres, { id: evento.puntoDeInteresId }, { populate: ['favoritoDe'] });
      if (!pdi) return;

      const subject = `Nuevo evento en ${pdi.nombre}: ${evento.titulo}`;
      const text = [
        'Hay un nuevo evento en uno de tus puntos de interés favoritos.',
        '',
        `Evento: ${evento.titulo}`,
        `Descripción: ${evento.descripcion}`,
        `Punto de interés: ${pdi.nombre}`,
        `Comienza: ${formatDateTime(evento.horaDesde)}`,
        `Termina: ${formatDateTime(evento.horaHasta)}`,
        ...repeticion(evento),
      ].join('\n');

      // One message per recipient, so users never see each other's address.
      for (const usuario of pdi.favoritoDe.getItems()) {
        try {
          await this.mailer.send({ to: usuario.gmail, subject, text });
        } catch (error) {
          console.error('Failed to send a new event email', errorCodes(error));
        }
      }
    } catch (error) {
      console.error('Failed to notify a new event', errorCodes(error));
    }
  }
}

export const eventoNotifier = new EventoNotifier(new Mailer());
