import { Evento } from '../evento/evento.entity.js';
import { PuntoDeInteres } from './puntoDeInteres.entity.js';

export const MAXIMO_RECOMENDADOS = 6;

/**
 * Points sharing at least one tag with the user's favorites or scheduled events.
 * A tag weighs one point per favorite and per scheduled event that has it: the
 * heaviest sum of shared tags comes first, then the better average rating.
 * Favorites and the user's own points are never suggested. Only public data of
 * each point is returned.
 */
export function recomendar(
  candidatos: PuntoDeInteres[],
  favoritos: PuntoDeInteres[],
  agendados: Evento[],
  usuarioId: number
) {
  const favoritosIds = new Set(favoritos.map((favorito) => favorito.id));
  const pesos = new Map<number | undefined, number>();
  for (const interes of [...favoritos, ...agendados]) {
    // Iterated directly: events declare their tags as an array and points as a collection.
    for (const tag of interes.tags) {
      pesos.set(tag.id, (pesos.get(tag.id) ?? 0) + 1);
    }
  }
  const peso = (tag: { id?: number }) => pesos.get(tag.id) ?? 0;

  return (
    candidatos
      .filter((pdi) => !favoritosIds.has(pdi.id) && pdi.usuario.id !== usuarioId)
      .map((pdi) => {
        const estrellas = pdi.valoraciones.getItems().map((valoracion) => valoracion.cantEstrellas);
        const total = estrellas.reduce((suma, cantidad) => suma + cantidad, 0);
        const compartidos = pdi.tags
          .getItems()
          .filter((tag) => peso(tag) > 0)
          .sort((a, b) => peso(b) - peso(a));

        return {
          puntaje: compartidos.reduce((suma, tag) => suma + peso(tag), 0),
          id: pdi.id,
          nombre: pdi.nombre,
          descripcion: pdi.descripcion,
          imagen: pdi.imagen,
          calle: pdi.calle,
          altura: pdi.altura,
          promedio: estrellas.length ? total / estrellas.length : 0,
          tagsEnComun: compartidos.map(({ id, nombre }) => ({ id, nombre })),
        };
      })
      .filter((pdi) => pdi.tagsEnComun.length > 0)
      .sort(
        (a, b) =>
          b.puntaje - a.puntaje || b.promedio - a.promedio || a.nombre.localeCompare(b.nombre)
      )
      .slice(0, MAXIMO_RECOMENDADOS)
      // The score only orders the list.
      .map(({ puntaje, ...pdi }) => pdi)
  );
}
