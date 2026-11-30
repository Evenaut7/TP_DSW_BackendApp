import { Router } from 'express';
import { UsuarioController } from './usuario.controller.js';
import { schemaValidator } from '../shared/middleware/schemaValidator.js';
import { usuarioSchema, usuarioUpdateSchema } from './usuario.schema.js';
import { sessionData } from '../shared/middleware/sessionData.js';
import { sessionDataOpcional } from '../shared/middleware/sessionDataOpcional.js';
import { adminValidator } from '../shared/middleware/adminValidator.js';
import { adminOrSelfValidator } from '../shared/middleware/adminOrSelfValidator.js';

export const usuarioRouter = Router();
const usuarioController = new UsuarioController();

//GESTION DE USUARIOS
usuarioRouter.post(
  '/register',
  sessionDataOpcional,
  schemaValidator(usuarioSchema),
  usuarioController.register
);
usuarioRouter.post('/login', usuarioController.login);
usuarioRouter.post('/logout', usuarioController.logout);
usuarioRouter.get('/is-admin', sessionData, usuarioController.isAdmin);
usuarioRouter.get('/is-creator', sessionData, usuarioController.isCreator);
usuarioRouter.get('/is-pdiOwner/:pdi', sessionData, usuarioController.isPdiOwner);
usuarioRouter.get('/currentUser', sessionData, usuarioController.getCurrentUser); // Esto nose si es correcto tenerlo en terminos de seguridad
usuarioRouter.post('/refresh-token', usuarioController.refreshToken);

//CRUD BÁSICO
// Listar y borrar: solo admin. Ver y editar: el propio usuario o un admin.
usuarioRouter.get('/', sessionData, adminValidator, usuarioController.findAll);
usuarioRouter.get('/:id', sessionData, adminOrSelfValidator, usuarioController.findOne);
usuarioRouter.delete('/:id', sessionData, adminValidator, usuarioController.delete);
usuarioRouter.put(
  '/:id',
  sessionData,
  adminOrSelfValidator,
  schemaValidator(usuarioUpdateSchema),
  usuarioController.update
);
