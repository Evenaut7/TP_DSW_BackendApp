import { RequestHandler } from 'express';

// For /:id user routes, after sessionData: the account's own user or an admin.
export const adminOrSelfValidator: RequestHandler = (req, res, next) => {
  const esPropio = req.user?.id === Number(req.params.id);

  if (req.user?.tipo === 'admin' || esPropio) {
    next();
    return;
  }

  res.status(403).json({ message: 'No autorizado: solo el propio usuario o un admin' });
};
