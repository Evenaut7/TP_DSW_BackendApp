import {
  Entity,
  Property,
  Cascade,
  ManyToMany,
  Collection,
  ManyToOne,
  Rel,
  OneToMany,
} from '@mikro-orm/core';
import { BaseEntity } from '../shared/db/baseEntity.entity.js';
import { Localidad } from '../localidad/localidad.entity.js';
import { PuntoDeInteres } from '../puntoDeInteres/puntoDeInteres.entity.js';
import { Evento } from '../evento/evento.entity.js';
import { Valoracion } from '../valoracion/valoracion.entity.js';

@Entity()
export class Usuario extends BaseEntity {
  @Property({ nullable: false, unique: true, type: 'string' })
  nombre!: string;

  @Property({ nullable: false, unique: false, type: 'string' })
  tipo!: string;

  // 'privado' or 'municipal', only for creators; a creator without it counts as private.
  @Property({ nullable: true, type: 'string' })
  tipoCreador?: string | null;

  @Property({ nullable: true, unique: true, type: 'string' })
  cuit?: string;

  @Property({ nullable: false, unique: true, type: 'string' })
  gmail!: string;

  // Hidden: it must never be serialized into a response.
  @Property({ nullable: false, unique: false, type: 'string', hidden: true })
  password!: string;

  @ManyToOne(() => Localidad, { nullable: true })
  localidad?: Rel<Localidad>;

  @OneToMany(() => PuntoDeInteres, (puntoDeInteres) => puntoDeInteres.usuario, {
    nullable: true,
    cascade: [Cascade.ALL],
  })
  puntosDeInteres = new Collection<PuntoDeInteres>(this);

  @ManyToMany(() => PuntoDeInteres, (puntoDeInteres) => puntoDeInteres.favoritoDe, {
    nullable: true,
    owner: true,
  })
  favoritos = new Collection<PuntoDeInteres>(this);

  @ManyToMany(() => Evento, (evento) => evento.usuarios, { nullable: true, owner: true })
  agendaEvento = new Collection<Evento>(this);

  @OneToMany(() => Valoracion, (valoracion) => valoracion.usuario, { nullable: true })
  valoraciones = new Collection<Valoracion>(this);
}
