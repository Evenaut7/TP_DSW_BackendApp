import { z } from 'zod';

export const valoracionSchema = z.object({
  body: z.object({
    puntoDeInteres: z
      .number({ message: 'puntoDeInteres es obligatorio' })
      .int({ message: 'puntoDeInteres debe ser un número entero' })
      .positive({ message: 'puntoDeInteres debe ser un número positivo' }),
    cantEstrellas: z
      .number({ message: 'cantEstrellas es obligatorio' })
      .int({ message: 'cantEstrellas debe ser un número entero' })
      .min(1, { message: 'cantEstrellas debe ser al menos 1' })
      .max(5, { message: 'cantEstrellas no puede ser mayor a 5' }),
    comentario: z
      .string({ message: 'comentario es obligatorio' })
      .trim()
      .min(1, { message: 'comentario no puede estar vacío' })
      .max(255, { message: 'comentario no puede superar los 255 caracteres' }),
  }),
});

// Only the stars and the text can change once a review exists.
export const valoracionUpdateSchema = z.object({
  body: valoracionSchema.shape.body.pick({ cantEstrellas: true, comentario: true }).partial(),
});

export const valoracionQuerySchema = z.object({
  puntoDeInteres: z.coerce.number().int().positive().optional(),
});
