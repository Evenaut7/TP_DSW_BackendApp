import { z } from 'zod';

export const historiaSchema = z.object({
  body: z.object({
    titulo: z
      .string()
      .min(1, { message: 'titulo no puede estar vacío' })
      .max(255, { message: 'titulo no puede superar los 255 caracteres' }),
    descripcion: z
      .string()
      .min(1, { message: 'titulo no puede estar vacío' })
      .max(255, { message: 'descripcion no puede superar los 255 caracteres' }),
    fechaDesde: z
      .string()
      .nonempty({ message: 'La fecha desde no puede estar vacia' })
      .refine((date) => !isNaN(Date.parse(date)), { message: 'Formato de fecha Invalido' }),
    fechaHasta: z
      .string()
      .refine((date) => !isNaN(Date.parse(date)), { message: 'Formato de fecha Invalido' })
      .optional(),
    imagen: z.string().min(1).max(255).optional(),
    puntoDeInteres: z
      .number({ message: 'El punto de interes es obligatorio' })
      .positive({ message: 'El id del punto de interes debe ser un numero positivo' }),
  }),
});

// A null end date removes it. The controller rejects a change of point of interest.
export const historiaUpdateSchema = z.object({
  body: historiaSchema.shape.body
    .partial()
    .extend({ fechaHasta: historiaSchema.shape.body.shape.fechaHasta.nullable() }),
});
