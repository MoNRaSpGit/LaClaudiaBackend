import {
  createSundayEmployee,
  getSundaySchedule,
  removeSundayOverride,
  reorderSundayEmployees,
  setSundayOverride,
  updateSundayAnchor,
  updateSundayEmployee,
  listSundayEmployees
} from './sunday.service.js';

export async function sundayScheduleController(req, res, next) {
  try {
    const result = await getSundaySchedule(req.query || {});
    res.json({ ok: true, ...result });
  } catch (error) {
    next(error);
  }
}

export async function sundayListEmployeesController(req, res, next) {
  try {
    const employees = await listSundayEmployees();
    res.json({ ok: true, employees });
  } catch (error) {
    next(error);
  }
}

export async function sundayCreateEmployeeController(req, res, next) {
  try {
    const employee = await createSundayEmployee(req.body || {});
    res.json({ ok: true, employee });
  } catch (error) {
    next(error);
  }
}

export async function sundayUpdateEmployeeController(req, res, next) {
  try {
    const employee = await updateSundayEmployee(req.params.id, req.body || {});
    res.json({ ok: true, employee });
  } catch (error) {
    next(error);
  }
}

export async function sundayReorderEmployeesController(req, res, next) {
  try {
    const employees = await reorderSundayEmployees(req.body || {});
    res.json({ ok: true, employees });
  } catch (error) {
    next(error);
  }
}

export async function sundayUpdateAnchorController(req, res, next) {
  try {
    const anchor = await updateSundayAnchor(req.body || {});
    res.json({ ok: true, anchor });
  } catch (error) {
    next(error);
  }
}

export async function sundaySetOverrideController(req, res, next) {
  try {
    const override = await setSundayOverride(req.body || {});
    res.json({ ok: true, override });
  } catch (error) {
    next(error);
  }
}

export async function sundayDeleteOverrideController(req, res, next) {
  try {
    const result = await removeSundayOverride(req.params.date);
    res.json({ ok: true, ...result });
  } catch (error) {
    next(error);
  }
}
