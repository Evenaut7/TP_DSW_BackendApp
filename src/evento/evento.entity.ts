import {
  Entity,
  PrimaryKey,
  Property,
  Cascade,
  DecimalType,
  ManyToMany,
  ManyToOne,
  Rel,
  Collection,
  Unique,
} from '@mikro-orm/core';
import { BaseEntity } from '../shared/db/baseEntity.entity.js';
import { PuntoDeInteres } from '../puntoDeInteres/puntoDeInteres.entity.js';
import { Tag } from '../tag/tag.entity.js';
import { Usuario } from '../usuario/usuario.entity.js';

@Entity()
@Unique({ properties: ['titulo', 'puntoDeInteres'] })
export class Evento extends BaseEntity {
  @Property({ nullable: false, unique: false, type: 'string' })
  titulo!: string;

  @Property({ nullable: false, unique: false, type: 'string' })
  descripcion!: string;

  @Property({ nullable: false, unique: false, type: 'date' })
  horaDesde!: Date;

  @Property({ nullable: false, unique: false, type: 'date' })
  horaHasta!: Date;

  @Property({ nullable: false, unique: false, type: 'string' }) //“Disponible”, “Cancelado”
  estado!: string;

  @ManyToMany(() => Tag, (tag) => tag.eventos, { nullable: true, owner: true })
  tags!: Tag[];

  @ManyToOne(() => PuntoDeInteres, { nullable: false, onDelete: 'CASCADE' })
  puntoDeInteres!: Rel<PuntoDeInteres>;

  // Only 'noPeriodico' for now; periodic events and festivities come next.
  @Property({ nullable: false, type: 'string', default: 'noPeriodico' })
  tipo?: string = 'noPeriodico';

  // Who created it. Events older than this field have none and belong to the point's owner.
  @ManyToOne(() => Usuario, { nullable: true, onDelete: 'set null' })
  creador?: Rel<Usuario> | null;

  @ManyToMany(() => Usuario, (usuario) => usuario.agendaEvento, { nullable: true })
  usuarios = new Collection<Usuario>(this);
}
