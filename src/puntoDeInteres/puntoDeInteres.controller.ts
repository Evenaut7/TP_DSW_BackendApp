import { Request, Response } from 'express';
import { orm } from '../shared/db/orm.js';
import { PuntoDeInteres } from './puntoDeInteres.entity.js';
import { rolActual } from '../shared/middleware/rolActual.js';
import { recomendar } from './puntoDeInteres.recomendador.js';
import { Usuario } from '../usuario/usuario.entity.js';
import { EntityManager } from '@mikro-orm/mysql';
import { wrap } from '@mikro-orm/core';
import { Tag } from '../tag/tag.entity.js';

const em = orm.em as EntityManager;

const DUENO_INVALIDO = 'El dueño de un punto de interés debe ser un creador';

// Only creators manage points of interest.
async function esCreador(usuarioId: number) {
  return (await rolActual(usuarioId)) === 'creador';
}

export class PuntoDeInteresController {
  async findAll(req: Request, res: Response) {
    try {
      const puntosDeInteres = await em.find(
        PuntoDeInteres,
        {},
        { populate: ['localidad.nombre', 'eventos', 'tags', 'valoraciones'] }
      );
      res.status(200).json({ message: 'Found all Puntos De Interes', data: puntosDeInteres });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  async add(req: Request, res: Response) {
    try {
      if (!(await esCreador(req.body.usuario))) {
        res.status(400).json({ message: DUENO_INVALIDO });
        return;
      }

      const newPuntoDeInteres = em.create(PuntoDeInteres, req.body);
      await em.flush();
      res
        .status(201)
        .json({ message: 'Punto De Interes created successfully', data: newPuntoDeInteres });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  async findOne(req: Request, res: Response) {
    try {
      const id = Number.parseInt(req.params.id);

      const pdi = await em.findOneOrFail(
        PuntoDeInteres,
        { id },
        {
          populate: [
            'eventos',
            'eventos.tags',
            'tags',
            'valoraciones',
            'localidad',
            'localidad.provincia',
            'historias',
          ],
        }
      );

      const promedioVal = await em
        .createQueryBuilder(PuntoDeInteres, 'pdi')
        .select('avg(valoracion.cant_estrellas) as promedio')
        .leftJoin('pdi.valoraciones', 'valoracion')
        .where({ id })
        .execute('get');

      const findedPuntoDeInteres = {
        ...wrap(pdi).toObject(),
        promedio: Number((promedioVal as any)?.promedio ?? 0),
      };

      res
        .status(200)
        .json({ message: 'Punto De Interes finded successfully', data: findedPuntoDeInteres });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  async update(req: Request, res: Response) {
    try {
      const id = Number.parseInt(req.params.id);
      const puntoDeInteresToUpdate = await em.findOneOrFail(
        PuntoDeInteres,
        id,
        { populate: ['tags'] } // necesario para que MikroORM sepa el estado actual
      );

      const { tags, ...rest } = req.body;

      const cambiaDueno =
        rest.usuario !== undefined && rest.usuario !== puntoDeInteresToUpdate.usuario.id;
      if (cambiaDueno && !(await esCreador(rest.usuario))) {
        res.status(400).json({ message: DUENO_INVALIDO });
        return;
      }
      em.assign(puntoDeInteresToUpdate, rest);

      // Sincronizar ManyToMany manualmente — em.assign no toca colecciones
      if (Array.isArray(tags)) {
        puntoDeInteresToUpdate.tags.set(tags.map((tagId: number) => em.getReference(Tag, tagId)));
      }

      await em.flush();
      res.status(200).json({
        message: 'Punto De Interes Updated successfully',
        data: puntoDeInteresToUpdate,
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }
  async remove(req: Request, res: Response) {
    try {
      const id = Number.parseInt(req.params.id);
      const puntoDeInteresToRemove = em.getReference(PuntoDeInteres, id);
      await em.removeAndFlush(puntoDeInteresToRemove);
      res
        .status(200)
        .json({ message: 'Punto De Interes removed successfully', data: puntoDeInteresToRemove });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  async filtro(req: Request, res: Response) {
    try {
      const { localidad, tags, busqueda } = req.body;

      // Only PDI columns are selected (tags are populated below): MySQL's only_full_group_by
      // rejects joined tag columns next to the groupBy.
      const qb = em.createQueryBuilder(PuntoDeInteres, 'pdi').select('pdi.*');

      if (localidad) {
        qb.where({ 'pdi.localidad': localidad });
      }

      if (busqueda) {
        qb.andWhere({ 'pdi.nombre': { $like: `%${busqueda}%` } });
      }

      if (tags && tags.length > 0) {
        // A PDI matches when it has at least one of the tags; groupBy keeps one row per PDI.
        qb.leftJoin('pdi.tags', 'tag_filter')
          .andWhere({ 'tag_filter.id': { $in: tags } })
          .groupBy('pdi.id');
      }

      const puntosFiltrados = await qb.getResultList();
      await em.populate(puntosFiltrados, ['tags']);

      res.status(200).json({ message: 'Filtered Puntos De Interes', data: puntosFiltrados });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  async getAllFromUsuarioLogeado(req: Request, res: Response) {
    try {
      const usuarioId = req.user?.id;
      const usuarioTipo = req.user?.tipo;

      if (!usuarioId) {
        res.status(401).json({ message: 'Usuario no autenticado' });
        return;
      }
      if (usuarioTipo === 'usuario') {
        res
          .status(403)
          .json({ message: 'Acceso denegado: usuario no es del tipo admin o creador' });
        return;
      }

      const puntosDeInteres = await em.find(
        PuntoDeInteres,
        { usuario: usuarioId },
        { populate: ['tags'] }
      );

      res.status(200).json({
        message: 'Puntos de interés del usuario logeado',
        data: puntosDeInteres,
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  async esFavorito(req: Request, res: Response) {
    try {
      const usuarioId = req.user?.id;
      const puntoDeInteresId = Number.parseInt(req.params.id);
      if (!usuarioId) {
        res.status(401).json({ message: 'Usuario no autenticado' });
        return;
      }
      const puntoDeInteres = await em.findOneOrFail(
        PuntoDeInteres,
        { id: puntoDeInteresId },
        { populate: ['favoritoDe'] }
      );
      const esFavorito = puntoDeInteres.favoritoDe.getItems().some((user) => user.id === usuarioId);
      res.status(200).json({ message: 'Chequeo de favorito realizado', data: { esFavorito } });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  async addToFavoritos(req: Request, res: Response) {
    try {
      const usuarioId = req.user?.id;
      const puntoDeInteresId = req.body.id;
      if (!usuarioId) {
        res.status(401).json({ message: 'Usuario no autenticado' });
        return;
      }
      const puntoDeInteres = await em.findOneOrFail(
        PuntoDeInteres,
        { id: puntoDeInteresId },
        { populate: ['favoritoDe'] }
      );
      const yaEsFavorito = puntoDeInteres.favoritoDe
        .getItems()
        .some((user) => user.id === usuarioId);
      if (yaEsFavorito) {
        res.status(400).json({ message: 'El punto de interés ya está en favoritos' });
        return;
      }
      const usuario = await em.findOneOrFail(Usuario, usuarioId);
      puntoDeInteres.favoritoDe.add(usuario);
      await em.flush();
      res
        .status(200)
        .json({ message: 'Punto de interés añadido a favoritos', data: puntoDeInteres });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  async sacarDeFavoritos(req: Request, res: Response) {
    try {
      const usuarioId = req.user?.id;
      const puntoDeInteresId = req.body.id;

      if (!usuarioId) {
        res.status(401).json({ message: 'Usuario no autenticado' });
        return;
      }

      const usuario = await em.findOneOrFail(
        Usuario,
        { id: usuarioId },
        { populate: ['favoritos'] }
      );

      const puntoDeInteres = await em.findOneOrFail(PuntoDeInteres, { id: puntoDeInteresId });

      if (!usuario.favoritos.contains(puntoDeInteres)) {
        res.status(400).json({ message: 'El punto de interés no está en favoritos' });
        return;
      }
      usuario.favoritos.remove(puntoDeInteres);
      await em.flush();

      res.status(200).json({
        message: 'Punto de interés eliminado de favoritos',
        data: puntoDeInteres.id,
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  async getFavoritos(req: Request, res: Response) {
    try {
      const usuarioId = req.user?.id;

      if (!usuarioId) {
        res.status(401).json({ message: 'Usuario no autenticado' });
        return;
      }

      const usuario = await em.findOneOrFail(
        Usuario,
        { id: usuarioId },
        { populate: ['favoritos', 'favoritos.tags'] }
      );

      res.status(200).json({
        message: 'Puntos de interés favoritos del usuario',
        data: usuario.favoritos.getItems(),
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }

  async getRecomendados(req: Request, res: Response) {
    try {
      const usuarioId = req.user?.id;

      if (!usuarioId) {
        res.status(401).json({ message: 'Usuario no autenticado' });
        return;
      }

      const usuario = await em.findOneOrFail(
        Usuario,
        { id: usuarioId },
        {
          populate: [
            'localidad',
            'favoritos',
            'favoritos.tags',
            'agendaEvento',
            'agendaEvento.tags',
          ],
        }
      );
      const localidad = usuario.localidad
        ? { id: usuario.localidad.id!, nombre: usuario.localidad.nombre }
        : null;
      const favoritos = usuario.favoritos.getItems();
      const agendados = usuario.agendaEvento.getItems();

      // The reason explains an empty list, so the user knows what is missing.
      const responder = (motivo: string | null, recomendados: ReturnType<typeof recomendar> = []) =>
        res.status(200).json({
          message: 'Puntos de interés recomendados',
          data: { motivo, localidad, recomendados },
        });

      if (!localidad) {
        responder('SIN_LOCALIDAD');
        return;
      }
      if (favoritos.length === 0 && agendados.length === 0) {
        responder('SIN_INTERESES');
        return;
      }

      const candidatos = await em.find(
        PuntoDeInteres,
        { localidad: localidad.id },
        { populate: ['tags', 'valoraciones'] }
      );
      const recomendados = recomendar(candidatos, favoritos, agendados, usuarioId);
      responder(recomendados.length ? null : 'SIN_COINCIDENCIAS', recomendados);
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  }
}
