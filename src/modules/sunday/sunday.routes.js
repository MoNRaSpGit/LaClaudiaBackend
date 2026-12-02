import { Router } from 'express';
import { requireAuth, requirePermission } from '../auth/auth.middleware.js';
import { PERMISSIONS } from '../auth/auth.rbac.js';
import {
  sundayCreateEmployeeController,
  sundayDeleteOverrideController,
  sundayListEmployeesController,
  sundayReorderEmployeesController,
  sundayScheduleController,
  sundaySetOverrideController,
  sundayUpdateAnchorController,
  sundayUpdateEmployeeController
} from './sunday.controller.js';

const router = Router();

router.use(requireAuth);

router.get('/schedule', requirePermission(PERMISSIONS.SUNDAY_ROTATION_READ), sundayScheduleController);
router.get('/employees', requirePermission(PERMISSIONS.SUNDAY_ROTATION_READ), sundayListEmployeesController);
router.post('/employees', requirePermission(PERMISSIONS.SUNDAY_ROTATION_MANAGE), sundayCreateEmployeeController);
router.patch('/employees/:id', requirePermission(PERMISSIONS.SUNDAY_ROTATION_MANAGE), sundayUpdateEmployeeController);
router.put('/employees/reorder', requirePermission(PERMISSIONS.SUNDAY_ROTATION_MANAGE), sundayReorderEmployeesController);
router.put('/anchor', requirePermission(PERMISSIONS.SUNDAY_ROTATION_MANAGE), sundayUpdateAnchorController);
router.put('/overrides', requirePermission(PERMISSIONS.SUNDAY_ROTATION_MANAGE), sundaySetOverrideController);
router.delete('/overrides/:date', requirePermission(PERMISSIONS.SUNDAY_ROTATION_MANAGE), sundayDeleteOverrideController);

export default router;
