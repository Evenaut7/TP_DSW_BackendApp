import { Request, Response } from 'express';
import { RequiredEntityData } from '@mikro-orm/core';
import { Historia } from './historia.entity.js';
import { orm } from '../shared/db/orm.js';
import { PuntoDeInteres } from '../puntoDeInteres/puntoDeInteres.entity.js';
import { historiaSchema, historiaUpdateSchema } from './historia.schema.js';

const em = orm.em;

export class HistoriaControler {
  findAll = async (req: Request, res: Response) => {
    try {
      const historias = await em.find(Historia, {}, { populate: ['puntoDeInteres'] });
      res.status(200).json({ message: 'Historias found', data: historias });
    } catch (error: any) {
      res.status(500).json({ message: 'Error fetching historias', error: error.message });
    }
  };

  findOne = async (req: Request, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id);
      const historia = await em.findOneOrFail(Historia, id, { populate: ['puntoDeInteres'] });
      res.status(200).json({ message: 'Historia found', data: historia });
    } catch (error: any) {
      res.status(500).json({ message: 'Error fetching historia', error: error.message });
    }
  };

  add = async (req: Request, res: Response) => {
    try {
      // schemaValidator does not strip the body: parsing drops extra fields such as `id`.
      const datos = historiaSchema.shape.body.parse(req.body);
      const { fechaDesde, fechaHasta, puntoDeInteres } = datos;
      const pdi = await em.findOneOrFail(PuntoDeInteres, { id: puntoDeInteres });
      const owner = pdi.usuario;
      if (!owner) {
        res.status(400).json({ message: 'El Punto De Interes no tiene un dueño asignado' });
        return;
      }
      if (owner.id !== req.user?.id && req.user?.tipo !== 'admin') {
        res
          .status(403)
          .json({ message: 'No autorizado: debe ser dueño del PDI o admin para crear un evento' });
        return;
      }
      if (fechaHasta && fechaDesde >= fechaHasta) {
        res.status(400).json({
          message: 'La fecha de inicio no puede ser superior a la fecha de finalización',
        });
        return;
      }
      const newHistoria = em.create(Historia, datos as unknown as RequiredEntityData<Historia>);
      await em.flush();
      res.status(201).json({ message: 'Historia added successfully', data: newHistoria });
    } catch (error: any) {
      res.status(500).json({ message: 'Error adding historia', error: error.message });
    }
  };

  update = async (req: Request, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id);
      const historia = await em.findOneOrFail(Historia, id);

      const { puntoDeInteres, ...datos } = historiaUpdateSchema.shape.body.parse(req.body);
      if (puntoDeInteres !== undefined && puntoDeInteres !== historia.puntoDeInteres.id) {
        res
          .status(400)
          .json({ message: 'No se puede cambiar el punto de interés de una historia' });
        return;
      }
      const fechaDesde = datos.fechaDesde ?? historia.fechaDesde;
      const fechaHasta = datos.fechaHasta === undefined ? historia.fechaHasta : datos.fechaHasta;
      // Compared as dates: the stored values are not strings.
      if (fechaHasta && new Date(fechaDesde) >= new Date(fechaHasta)) {
        res.status(400).json({
          message: 'La fecha de inicio no puede ser superior a la fecha de finalización',
        });
        return;
      }

      em.assign(historia, datos as unknown as Partial<Historia>);
      await em.flush();
      res.status(200).json({ message: 'Historia updated successfully', data: historia });
    } catch (error: any) {
      res.status(500).json({ message: 'Error updating historia', error: error.message });
    }
  };

  delete = async (req: Request, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id);
      const historiaToRemove = em.getReference(Historia, id);
      await em.removeAndFlush(historiaToRemove);
      res.status(200).json({ message: 'Historia removed successfully', data: historiaToRemove });
    } catch (error: any) {
      res.status(500).json({ message: 'Error removing historia', error: error.message });
    }
  };
}
