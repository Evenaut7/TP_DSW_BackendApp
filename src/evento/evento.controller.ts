import { Request, Response } from 'express';
import { RequiredEntityData, UniqueConstraintViolationException } from '@mikro-orm/core';
import { orm } from '../shared/db/orm.js';
import { EntityManager } from '@mikro-orm/mysql';
import { Evento } from './evento.entity.js';
import { Usuario } from '../usuario/usuario.entity.js';
import { eventoSchema, eventoUpdateSchema } from './evento.schema.js';
import { eventoNotifier } from './evento.notifier.js';
import { proximaOcurrencia } from './evento.ocurrencia.js';
import {
  esMunicipalDe,
  municipalDe,
  rolActual,
  usuarioActual,
} from '../shared/middleware/rolActual.js';

const em = orm.em as EntityManager;

const UN_DIA = 24 * 60 * 60 * 1000;
const DURACION_MAXIMA_FESTIVIDAD = 365 * UN_DIA;
const SOLO_FESTIVIDADES = 'Solo las festividades llevan imagen';
const FESTIVIDAD_LARGA = 'Una festividad debe durar menos de un año';

const duraDemasiado = (desde: Date | string, hasta: Date | string) =>
  new Date(hasta).getTime() - new Date(desde).getTime() >= DURACION_MAXIMA_FESTIVIDAD;

type Repeticion = {
  tipo?: string;
  horaDesde: Date | string;
  horaHasta: Date | string;
  dias?: number[] | null;
  repiteHasta?: string | null;
};

/** Why the repetition of a periodic event, as it would be saved, is not acceptable; or null. */
function errorDePeriodico(evento: Repeticion): string | null {
  if (!evento.dias?.length) return 'Un evento periódico necesita al menos un día';
  const desde = new Date(evento.horaDesde);
  if (new Date(evento.horaHasta).getTime() - desde.getTime() > UN_DIA) {
    return 'Cada fecha de un evento periódico dura como máximo 24 horas';
  }
  // Asked from just before the first date: there must be at least one occurrence.
  if (!proximaOcurrencia(evento, new Date(desde.getTime() - 1))) {
    return 'No hay ninguna fecha de repetición en ese período';
  }
  return null;
}

/** Whether the request sets any field that only periodic events have. */
const traeRepeticion = (datos: {
  dias?: number[] | null;
  abreFeriado?: boolean | null;
  repiteHasta?: string | null;
}) => Boolean(datos.dias?.length || datos.repiteHasta || datos.abreFeriado != null);

const SOLO_PERIODICOS = 'Solo los eventos periódicos se repiten por días';

export class EventoController {
  findAll = async (req: Request, res: Response) => {
    try {
      const eventos = await em.find(Evento, {}, { populate: ['tags'] });
      res.status(200).json({ message: 'Found all Eventos', data: eventos });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  };

  findOne = async (req: Request, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id);
      const evento = await em.findOneOrFail(Evento, { id }, { populate: ['tags'] });
      res.status(200).json({ message: 'Evento found successfully', data: evento });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  };

  add = async (req: Request, res: Response) => {
    try {
      // schemaValidator does not strip the body: parsing drops extra fields such as `usuarios`.
      const { creador: _ignorado, ...datos } = eventoSchema.shape.body.parse(req.body);
      const { titulo, descripcion, puntoDeInteres, horaDesde, horaHasta } = datos;

      if (horaDesde >= horaHasta) {
        res.status(400).json({
          message: 'El horario de inicio no puede ser superior al horario de finalización',
        });
        return;
      }

      const esFestividad = datos.tipo === 'festividad';
      if (!esFestividad && datos.imagen) {
        res.status(400).json({ message: SOLO_FESTIVIDADES });
        return;
      }
      if (esFestividad && duraDemasiado(horaDesde, horaHasta)) {
        res.status(400).json({ message: FESTIVIDAD_LARGA });
        return;
      }

      const errorRepeticion =
        datos.tipo === 'periodico'
          ? errorDePeriodico(datos)
          : traeRepeticion(datos)
            ? SOLO_PERIODICOS
            : null;
      if (errorRepeticion) {
        res.status(400).json({ message: errorRepeticion });
        return;
      }

      // A festivity created by an admin is still the one of the locality's municipal creator.
      let creador = req.user!.id!;
      if (esFestividad && res.locals.rol === 'admin') {
        const municipal = await municipalDe(res.locals.localidadId);
        if (!municipal) {
          res.status(400).json({ message: 'La localidad del punto no tiene un creador municipal' });
          return;
        }
        creador = municipal.id!;
      }

      const existe = await em.findOne(Evento, { titulo, puntoDeInteres });
      if (existe) {
        res
          .status(409)
          .json({ message: `Ya existe un evento '${titulo}' en ese punto de interés` });
        return;
      }

      const newEvento = em.create(Evento, {
        ...datos,
        creador,
      } as unknown as RequiredEntityData<Evento>);
      await em.flush();
      res.status(201).json({ message: 'Evento created successfully', data: newEvento });

      // Not awaited: sending emails must not delay or fail the creation.
      void eventoNotifier.notifyCreated({
        titulo,
        descripcion,
        horaDesde,
        horaHasta,
        puntoDeInteresId: puntoDeInteres,
        ...(datos.tipo && { tipo: datos.tipo }),
        ...(datos.tipo === 'periodico' && {
          dias: datos.dias,
          abreFeriado: datos.abreFeriado,
          repiteHasta: datos.repiteHasta,
        }),
      });
    } catch (error: any) {
      if (error instanceof UniqueConstraintViolationException) {
        res
          .status(409)
          .json({ message: `Ya existe un evento '${req.body.titulo}' en ese punto de interés` });
        return;
      }
      res.status(500).json({ message: error.message });
    }
  };

  update = async (req: Request, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id);
      // Tags are loaded first: emptying a collection that was never loaded is not saved.
      const eventoActual = await em.findOneOrFail(Evento, id, { populate: ['tags'] });
      // schemaValidator does not strip the body: parsing drops fields such as `usuarios`.
      const { puntoDeInteres, tipo, creador, ...datos } = eventoUpdateSchema.shape.body.parse(
        req.body
      );

      if (puntoDeInteres !== undefined && puntoDeInteres !== eventoActual.puntoDeInteres.id) {
        res.status(400).json({ message: 'No se puede cambiar el punto de interés de un evento' });
        return;
      }

      const esFestividad = eventoActual.tipo === 'festividad';
      if (tipo !== undefined && tipo !== (eventoActual.tipo ?? 'noPeriodico')) {
        res.status(400).json({ message: 'No se puede cambiar el tipo de un evento' });
        return;
      }
      if (!esFestividad && datos.imagen) {
        res.status(400).json({ message: SOLO_FESTIVIDADES });
        return;
      }

      const cambiaCreador = creador !== undefined && creador !== eventoActual.creador?.id;
      if (cambiaCreador) {
        if (res.locals.rol !== 'admin') {
          res
            .status(403)
            .json({ message: 'Solo un administrador puede cambiar el creador de un evento' });
          return;
        }
        if (esFestividad) {
          if (!esMunicipalDe(await usuarioActual(creador), res.locals.localidadId)) {
            res.status(400).json({
              message:
                'El creador de una festividad debe ser el municipal de la localidad del punto',
            });
            return;
          }
        } else if ((await rolActual(creador)) !== 'creador') {
          res.status(400).json({ message: 'El creador de un evento debe ser un usuario creador' });
          return;
        }
      }

      // Compared as dates: the stored values are not strings.
      const horaDesde = datos.horaDesde ?? eventoActual.horaDesde;
      const horaHasta = datos.horaHasta ?? eventoActual.horaHasta;
      if (new Date(horaDesde) >= new Date(horaHasta)) {
        res.status(400).json({
          message: 'El horario de inicio no puede ser superior o igual al horario de finalización',
        });
        return;
      }

      if (esFestividad && duraDemasiado(horaDesde, horaHasta)) {
        res.status(400).json({ message: FESTIVIDAD_LARGA });
        return;
      }

      const errorRepeticion =
        eventoActual.tipo === 'periodico'
          ? errorDePeriodico({
              tipo: 'periodico',
              horaDesde,
              horaHasta,
              dias: datos.dias === undefined ? eventoActual.dias : datos.dias,
              repiteHasta:
                datos.repiteHasta === undefined ? eventoActual.repiteHasta : datos.repiteHasta,
            })
          : traeRepeticion(datos)
            ? SOLO_PERIODICOS
            : null;
      if (errorRepeticion) {
        res.status(400).json({ message: errorRepeticion });
        return;
      }

      if (datos.titulo) {
        const existe = await em.findOne(Evento, {
          titulo: datos.titulo,
          puntoDeInteres: eventoActual.puntoDeInteres.id,
        });
        if (existe && existe.id !== id) {
          res
            .status(409)
            .json({ message: `Ya existe un evento '${datos.titulo}' en ese punto de interés` });
          return;
        }
      }

      em.assign(eventoActual, {
        ...datos,
        ...(cambiaCreador && { creador }),
      } as unknown as Partial<Evento>);
      await em.flush();
      res.status(200).json({ message: 'Evento updated successfully', data: eventoActual });
    } catch (error: any) {
      if (error instanceof UniqueConstraintViolationException) {
        res
          .status(409)
          .json({ message: `Ya existe un evento '${req.body.titulo}' en ese punto de interés` });
        return;
      }
      res.status(500).json({ message: error.message });
    }
  };

  remove = async (req: Request, res: Response) => {
    try {
      const id = Number.parseInt(req.params.id);
      const eventoToRemove = em.getReference(Evento, id);
      await em.removeAndFlush(eventoToRemove);
      res.status(200).json({ message: 'Evento removed successfully', data: eventoToRemove });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  };

  estaAgendado = async (req: Request, res: Response) => {
    try {
      const usuarioId = req.user?.id;
      const eventoId = Number.parseInt(req.params.id);
      if (!usuarioId) {
        res.status(401).json({ message: 'Usuario no autenticado' });
        return;
      }
      const evento = await em.findOneOrFail(Evento, { id: eventoId }, { populate: ['usuarios'] });
      const estaAgendado = evento.usuarios.getItems().some((user) => user.id === usuarioId);
      res.status(200).json({ message: 'Chequeo de agenda realizado', data: { estaAgendado } });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  };

  addEventoToUsuarioAgenda = async (req: Request, res: Response) => {
    try {
      const usuarioId = req.user?.id;
      const eventoId = req.body.id;
      if (!usuarioId) {
        res.status(401).json({ message: 'Usuario no autenticado' });
        return;
      }
      const evento = await em.findOneOrFail(Evento, { id: eventoId }, { populate: ['usuarios'] });
      const yaEstaAgendado = evento.usuarios.getItems().some((user) => user.id === usuarioId);
      if (yaEstaAgendado) {
        res.status(400).json({ message: 'El evento ya está en la agenda del usuario' });
        return;
      }
      const usuario = await em.findOneOrFail(Usuario, usuarioId);
      evento.usuarios.add(usuario);
      await em.flush();
      res.status(200).json({ message: 'Evento añadido a la agenda del usuario', data: evento });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  };

  sacarDeAgenda = async (req: Request, res: Response) => {
    try {
      const usuarioId = req.user?.id;
      const eventoId = req.body.id;
      if (!usuarioId) {
        res.status(401).json({ message: 'Usuario no autenticado' });
        return;
      }
      const usuario = await em.findOneOrFail(
        Usuario,
        { id: usuarioId },
        { populate: ['agendaEvento'] }
      );
      const evento = await em.findOneOrFail(Evento, { id: eventoId });
      if (!usuario.agendaEvento.contains(evento)) {
        res.status(400).json({ message: 'El evento no está en la agenda del usuario' });
        return;
      }
      usuario.agendaEvento.remove(evento);
      await em.flush();
      res
        .status(200)
        .json({ message: 'Evento eliminado de la agenda del usuario', data: evento.id });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  };

  getAgenda = async (req: Request, res: Response) => {
    try {
      const usuarioId = req.user?.id;
      if (!usuarioId) {
        res.status(401).json({ message: 'Usuario no autenticado' });
        return;
      }
      const usuario = await em.findOneOrFail(
        Usuario,
        { id: usuarioId },
        { populate: ['agendaEvento', 'agendaEvento.tags'] }
      );
      res.status(200).json({
        message: 'Eventos en la agenda del usuario',
        data: usuario.agendaEvento.getItems(),
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  };

  filtro = async (req: Request, res: Response) => {
    try {
      const { pdi, tags, busqueda } = req.body;

      if (!tags || tags.length === 0) {
        const eventosFiltrados = await em
          .createQueryBuilder(Evento, 'evento')
          .select('evento.*')
          .leftJoinAndSelect('evento.tags', 'tag')
          .where({ puntoDeInteres: pdi })
          .andWhere({ titulo: { $like: `%${busqueda}%` } })
          .getResultList();
        res.status(200).json({ message: 'Filtered Eventos', data: eventosFiltrados });
        return;
      }

      const eventosFiltrados = await em
        .createQueryBuilder(Evento, 'evento')
        .select('evento.*')
        .leftJoin('evento.tags', 'tag')
        .where({ 'evento.puntoDeInteres': pdi })
        .andWhere({ 'evento.titulo': { $like: `%${busqueda}%` } })
        .andWhere({ 'tag.id': { $in: tags } })
        .groupBy('evento.id')
        .having(`COUNT(DISTINCT tag.id) = ${tags.length}`)
        .getResultList();

      await em.populate(eventosFiltrados, ['tags']);
      res.status(200).json({ message: 'Filtered Eventos', data: eventosFiltrados });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  };
}
