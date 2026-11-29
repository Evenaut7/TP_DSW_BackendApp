import { Response, Request } from 'express';
import { RequiredEntityData } from '@mikro-orm/core';
import { orm } from '../shared/db/orm.js';

import { Valoracion } from './valoracion.entity.js';
import { PuntoDeInteres } from '../puntoDeInteres/puntoDeInteres.entity.js';
import {
  valoracionQuerySchema,
  valoracionSchema,
  valoracionUpdateSchema,
} from './valoracion.schema.js';

const em = orm.em;

// Reviews are public: the author is reduced to what the page shows.
const toResponse = (valoracion: any) => ({
  id: valoracion.id,
  comentario: valoracion.comentario,
  cantEstrellas: valoracion.cantEstrellas,
  fechaHora: valoracion.fechaHora,
  puntoDeInteres: valoracion.puntoDeInteres.id,
  usuario: { id: valoracion.usuario.id, nombre: valoracion.usuario.nombre },
});

export class ValoracionController {
  findAll = async (req: Request, res: Response) => {
    try {
      const filtro = valoracionQuerySchema.safeParse(req.query);
      if (!filtro.success) {
        res.status(400).json({ message: 'puntoDeInteres debe ser un número positivo' });
        return;
      }
      const { puntoDeInteres } = filtro.data;
      const valoraciones = await em.find(Valoracion, puntoDeInteres ? { puntoDeInteres } : {}, {
        populate: ['usuario'],
        orderBy: { fechaHora: 'desc', id: 'desc' },
      });
      res.status(200).json({ message: 'Valoraciones found', data: valoraciones.map(toResponse) });
    } catch (error: any) {
      res.status(500).json({ message: 'Error fetching valoraciones', error: error.message });
    }
  };

  findOne = async (req: Request, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id);
      const valoracion = await em.findOne(Valoracion, { id }, { populate: ['usuario'] });
      if (!valoracion) {
        res.status(404).json({ message: 'Reseña no encontrada' });
        return;
      }
      res.status(200).json({ message: 'Valoracion found', data: toResponse(valoracion) });
    } catch (error: any) {
      res.status(500).json({ message: 'Error fetching valoracion', error: error.message });
    }
  };

  add = async (req: Request, res: Response) => {
    try {
      // schemaValidator does not strip the body: parsing drops fields such as `usuario`.
      const datos = valoracionSchema.shape.body.parse(req.body);
      const usuario = req.user!.id;
      const { puntoDeInteres } = datos;

      // Kept out of the identity map: it is only an existence check.
      const pdi = await em.findOne(
        PuntoDeInteres,
        { id: puntoDeInteres },
        { disableIdentityMap: true }
      );
      if (!pdi) {
        res.status(404).json({ message: 'Punto de interés no encontrado' });
        return;
      }
      if (await em.findOne(Valoracion, { puntoDeInteres, usuario })) {
        res.status(409).json({ message: 'Ya dejaste una reseña en este punto de interés' });
        return;
      }

      const newValoracion = em.create(Valoracion, {
        ...datos,
        usuario,
        fechaHora: new Date(),
      } as unknown as RequiredEntityData<Valoracion>);
      await em.flush();
      res
        .status(201)
        .json({ message: 'Valoracion added successfully', data: toResponse(newValoracion) });
    } catch (error: any) {
      res.status(500).json({ message: 'Error adding valoracion', error: error.message });
    }
  };

  update = async (req: Request, res: Response) => {
    try {
      const datos = valoracionUpdateSchema.shape.body.parse(req.body);
      const id = Number.parseInt(req.params.id);
      const valoracion = await em.findOneOrFail(Valoracion, { id }, { populate: ['usuario'] });
      em.assign(valoracion, datos);
      await em.flush();
      res
        .status(200)
        .json({ message: 'Valoracion updated successfully', data: toResponse(valoracion) });
    } catch (error: any) {
      res.status(500).json({ message: 'Error updating valoracion', error: error.message });
    }
  };

  delete = async (req: Request, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id);
      const valoracionToRemove = em.getReference(Valoracion, id);
      await em.removeAndFlush(valoracionToRemove);
      res
        .status(200)
        .json({ message: 'Valoracion removed  successfully', data: valoracionToRemove });
    } catch (error: any) {
      res.status(500).json({ message: 'Error removing valoracion', error: error.message });
    }
  };
}
