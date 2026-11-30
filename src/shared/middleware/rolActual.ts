import { orm } from '../db/orm.js';
import { Usuario } from '../../usuario/usuario.entity.js';

/**
 * The user's type as stored today. A session token keeps the type it was issued with for
 * days, so permissions that a role change must revoke at once read it from the database.
 */
export async function rolActual(usuarioId: number): Promise<string | undefined> {
  // Kept out of the identity map so the user is not serialized into a later response.
  const usuario = await orm.em.findOne(Usuario, { id: usuarioId }, { disableIdentityMap: true });
  return usuario?.tipo;
}
