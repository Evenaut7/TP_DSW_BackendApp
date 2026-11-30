import { NextFunction, Request, Response } from 'express';
import { orm } from '../db/orm.js';
import { Evento } from '../../evento/evento.entity.js';
import { rolActual } from './rolActual.js';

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

    const rol = await rolActual(usuario.id!);
    const pdi = evento.puntoDeInteres;
    const esOwner = pdi.usuario.id === usuario.id;
    const esAdmin = rol === 'admin';
    // On a public point, each creator also manages the events they created.
    const esPropio = rol === 'creador' && !pdi.privado && evento.creador?.id === usuario.id;

    if (esOwner || esAdmin || esPropio) {
      res.locals.rol = rol;
      next();
      return;
    }

    res.status(403).json({
      message: 'No autorizado: debe ser el creador del evento, el dueño del punto o un admin',
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
}
