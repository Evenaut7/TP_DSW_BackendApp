import { orm } from '../db/orm.js';
import { Usuario } from '../../usuario/usuario.entity.js';

// These reads are kept out of the identity map so that no user is serialized into a response.
const SIN_IDENTITY_MAP = { disableIdentityMap: true };

/** The user as stored today. */
export async function usuarioActual(usuarioId: number) {
  return orm.em.findOne(Usuario, { id: usuarioId }, SIN_IDENTITY_MAP);
}

/**
 * The user's type as stored today. A session token keeps the type it was issued with for
 * days, so permissions that a role change must revoke at once read it from the database.
 */
export async function rolActual(usuarioId: number): Promise<string | undefined> {
  return (await usuarioActual(usuarioId))?.tipo;
}

/** Whether the user holds the municipal office of a locality, which manages its festivities. */
export function esMunicipalDe(usuario: Usuario | null, localidadId: number | undefined) {
  return (
    usuario?.tipo === 'creador' &&
    usuario.tipoCreador === 'municipal' &&
    localidadId !== undefined &&
    usuario.localidad?.id === localidadId
  );
}

/** The municipal creator of a locality, if it has one. */
export async function municipalDe(localidadId: number) {
  return orm.em.findOne(
    Usuario,
    { tipo: 'creador', tipoCreador: 'municipal', localidad: localidadId },
    SIN_IDENTITY_MAP
  );
}
