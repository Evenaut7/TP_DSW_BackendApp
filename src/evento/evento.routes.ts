import { Router } from 'express';
import { EventoController } from './evento.controller.js';
import { schemaValidator } from '../shared/middleware/schemaValidator.js';
import { eventoSchema, eventoUpdateSchema } from './evento.schema.js';
import { sessionData } from '../shared/middleware/sessionData.js';
import { adminValidator } from '../shared/middleware/adminValidator.js';
import { adminOrEventoOwnerValidator } from '../shared/middleware/adminOrEventOwnerValidator.js';
import { adminOrPdiCreatorValidator } from '../shared/middleware/adminOrPdiCreatorValidator.js';

const eventoController = new EventoController();

export const eventoRouter = Router();

// Rutas Protegidas
eventoRouter.get(
  '/canEdit/:id',
  sessionData,
  adminOrEventoOwnerValidator,
  eventoController.findOne
);
eventoRouter.get('/estaAgendado/:id', sessionData, eventoController.estaAgendado);
eventoRouter.post('/addToAgenda', sessionData, eventoController.addEventoToUsuarioAgenda);
eventoRouter.post('/sacarDeAgenda', sessionData, eventoController.sacarDeAgenda);
eventoRouter.get('/getAgenda', sessionData, eventoController.getAgenda);

eventoRouter.post(
  '/',
  sessionData,
  schemaValidator(eventoSchema),
  adminOrPdiCreatorValidator,
  eventoController.add
);
eventoRouter.put(
  '/:id',
  sessionData,
  adminOrEventoOwnerValidator,
  schemaValidator(eventoUpdateSchema),
  eventoController.update
);
eventoRouter.patch(
  '/:id',
  sessionData,
  adminOrEventoOwnerValidator,
  schemaValidator(eventoUpdateSchema),
  eventoController.update
);
eventoRouter.delete('/:id', sessionData, adminOrEventoOwnerValidator, eventoController.remove);

// No Protegidas
eventoRouter.get('/', eventoController.findAll);
eventoRouter.post('/filtro', eventoController.filtro);
eventoRouter.get('/:id', eventoController.findOne);
