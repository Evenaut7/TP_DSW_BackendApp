import { NextFunction, Request, Response } from 'express';
import { orm } from '../db/orm.js';
import { Evento } from '../../evento/evento.entity.js';
import { esMunicipalDe, usuarioActual } from './rolActual.js';

const em = orm.em;

export async function adminOrEventoOwnerValidator(req: Request, res: Response, next: NextFunction) {
  try {
    const id = Number.parseInt(req.params.id);
    const evento = await em.findOneOrFail(Evento, { id }, { populate: ['puntoDeInteres.usuario'] });

    const usuario = req.user;

    if (!usuario) {
      res.status(401).json({ message: 'No autenticado' });
      return;
    }

    const solicitante = await usuarioActual(usuario.id!);
    const rol = solicitante?.tipo;
    const pdi = evento.puntoDeInteres;
    const localidadId = pdi.localidad?.id;
    const esAdmin = rol === 'admin';
    // A festivity belongs to the municipal office of its locality, whoever holds it today.
    // Other events: the point's owner, and on a public point also whoever created them.
    const permitido =
      evento.tipo === 'festividad'
        ? esAdmin || esMunicipalDe(solicitante, localidadId)
        : esAdmin ||
          pdi.usuario.id === usuario.id ||
          (rol === 'creador' && !pdi.privado && evento.creador?.id === usuario.id);

    if (permitido) {
      res.locals.rol = rol;
      res.locals.localidadId = localidadId;
      next();
      return;
    }

    res.status(403).json({
      message:
        evento.tipo === 'festividad'
          ? 'No autorizado: las festividades las gestiona el creador municipal de su localidad'
          : 'No autorizado: debe ser el creador del evento, el dueño del punto o un admin',
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
}
