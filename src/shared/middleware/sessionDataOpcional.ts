import { RequestHandler } from 'express';
import { sessionData } from './sessionData.js';

// For routes open to visitors: the session is read only when the request carries one.
export const sessionDataOpcional: RequestHandler = (req, res, next) => {
  if (!req.cookies?.access_token && !req.cookies?.refresh_token) {
    next();
    return;
  }
  sessionData(req, res, next);
};
