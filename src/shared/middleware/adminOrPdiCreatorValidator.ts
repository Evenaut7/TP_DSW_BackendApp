import { NextFunction, Request, Response } from 'express';
import { orm } from '../db/orm.js';
import { PuntoDeInteres } from '../../puntoDeInteres/puntoDeInteres.entity.js';
import { esMunicipalDe, usuarioActual } from './rolActual.js';

const em = orm.em;

// Admins may create in any point of interest; creators only in public ones or their own.
export async function adminOrPdiCreatorValidator(req: Request, res: Response, next: NextFunction) {
  try {
    const usuario = req.user;

    if (!usuario) {
      res.status(401).json({ message: 'No autenticado' });
      return;
    }

    // Kept out of the identity map so the point is not serialized into the controller's response.
    const pdi = await em.findOne(
      PuntoDeInteres,
      { id: req.body.puntoDeInteres },
      { disableIdentityMap: true }
    );

    if (!pdi) {
      res.status(404).json({ message: 'Punto de interés no encontrado' });
      return;
    }

    const solicitante = await usuarioActual(usuario.id!);
    const rol = solicitante?.tipo;
    const localidadId = pdi.localidad?.id;
    res.locals.rol = rol;
    res.locals.localidadId = localidadId;
    const esAdmin = rol === 'admin';

    // Festivities may use any point of the locality, public or private.
    if (req.body.tipo === 'festividad') {
      if (esAdmin || esMunicipalDe(solicitante, localidadId)) {
        next();
        return;
      }
      res.status(403).json({
        message:
          'No autorizado: las festividades las crea el creador municipal de la localidad del punto',
      });
      return;
    }

    const esCreadorHabilitado =
      rol === 'creador' && (!pdi.privado || pdi.usuario.id === usuario.id);

    if (esAdmin || esCreadorHabilitado) {
      next();
      return;
    }

    res.status(403).json({
      message: 'No autorizado: solo podés crear eventos en puntos de interés públicos o propios',
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
}
