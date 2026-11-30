import { z } from 'zod';

export const eventoSchema = z.object({
  body: z.object({
    titulo: z
      .string()
      .min(1, { message: 'titulo no puede estar vacío' })
      .max(255, { message: 'titulo no puede superar los 255 caracteres' }),
    descripcion: z
      .string()
      .min(1, { message: 'descripcion no puede estar vacía' })
      .max(255, { message: 'descripcion no puede superar los 255 caracteres' }),
    horaDesde: z
      .string()
      .nonempty({ message: 'La hora inicial no puede estar vacia' })
      .refine((date) => !isNaN(Date.parse(date)), { message: 'Formato de fecha Invalido' }),
    horaHasta: z
      .string()
      .nonempty({ message: 'La hora final no puede estar vacia' })
      .refine((date) => !isNaN(Date.parse(date)), { message: 'Formato de fecha Invalido' }),
    estado: z.enum(['Disponible', 'Cancelado']),
    puntoDeInteres: z
      .number({ message: 'El punto de interes es obligatorio' })
      .positive({ message: 'El id del punto de interes debe ser un numero positivo' }),
    tags: z
      .array(z.number().positive({ message: 'El id del tag debe ser un numero positivo' }))
      .optional(),
    tipo: z
      .enum(['noPeriodico', 'periodico', 'festividad'], { message: 'Tipo de evento no disponible' })
      .optional(),
    // The next three only for periodic events.
    dias: z
      .array(z.number().int().min(1).max(7))
      .max(7)
      .refine((dias) => new Set(dias).size === dias.length, { message: 'Hay días repetidos' })
      .nullable()
      .optional(),
    abreFeriado: z.boolean().nullable().optional(),
    repiteHasta: z.iso
      .date({ message: 'La fecha final debe tener el formato AAAA-MM-DD' })
      .nullable()
      .optional(),
    // Only for festivities; null removes it.
    imagen: z.string().min(1).max(255).nullable().optional(),
    // Set by the server on creation; on updates only an admin changes it.
    creador: z.number().int().positive().optional(),
  }),
});

export const eventoUpdateSchema = z.object({
  body: eventoSchema.shape.body.partial(),
});
