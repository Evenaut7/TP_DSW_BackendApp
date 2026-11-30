import { RequestHandler } from 'express';

// For /:id user routes, after sessionData: the account's own user or an admin.
export const adminOrSelfValidator: RequestHandler = (req, res, next) => {
  // Compared as text: the controllers read the id with parseInt, which understands
  // spellings such as `500e-2` differently from Number.
  const esPropio = req.user?.id !== undefined && req.params.id === String(req.user.id);

  if (req.user?.tipo === 'admin' || esPropio) {
    next();
    return;
  }

  res.status(403).json({ message: 'No autorizado: solo el propio usuario o un admin' });
};
