import {
  createEmployee,
  deleteOverride,
  findEmployeeById,
  getAnchor,
  listEmployees,
  listOverridesInRange,
  reorderEmployees,
  updateEmployee,
  upsertAnchor,
  upsertOverride
} from './sunday.repository.js';
import {
  buildScheduleDates,
  computeRotationEmployeeId,
  normalizeAnchorPayload,
  normalizeEmployeeCreatePayload,
  normalizeEmployeeId,
  normalizeEmployeeUpdatePayload,
  normalizeOverridePayload,
  normalizeReorderPayload,
  normalizeScheduleRangePayload
} from './sunday.model.js';

export async function listSundayEmployees() {
  return listEmployees({ includeInactive: true });
}

export async function createSundayEmployee(rawPayload) {
  const normalized = normalizeEmployeeCreatePayload(rawPayload);
  const employeeId = await createEmployee(normalized.name);
  return findEmployeeById(employeeId);
}

export async function updateSundayEmployee(rawEmployeeId, rawPayload) {
  const employeeId = normalizeEmployeeId(rawEmployeeId);
  const normalized = normalizeEmployeeUpdatePayload(rawPayload);
  const employee = await findEmployeeById(employeeId);
  if (!employee) {
    const error = new Error('Empleada no encontrada');
    error.statusCode = 404;
    throw error;
  }

  await updateEmployee(employeeId, normalized);
  return findEmployeeById(employeeId);
}

export async function reorderSundayEmployees(rawPayload) {
  const orderedIds = normalizeReorderPayload(rawPayload);
  await reorderEmployees(orderedIds);
  return listEmployees({ includeInactive: true });
}

export async function updateSundayAnchor(rawPayload) {
  const normalized = normalizeAnchorPayload(rawPayload);
  const employee = await findEmployeeById(normalized.anchor_employee_id);
  if (!employee || !employee.isActive) {
    const error = new Error('La empleada del ancla tiene que existir y estar activa');
    error.statusCode = 400;
    throw error;
  }

  await upsertAnchor(normalized.anchor_date, normalized.anchor_employee_id);
  return { anchorDate: normalized.anchor_date, anchorEmployeeId: normalized.anchor_employee_id };
}

export async function setSundayOverride(rawPayload) {
  const normalized = normalizeOverridePayload(rawPayload);
  const employee = await findEmployeeById(normalized.employee_id);
  if (!employee || !employee.isActive) {
    const error = new Error('La empleada tiene que existir y estar activa');
    error.statusCode = 400;
    throw error;
  }

  await upsertOverride(normalized.rotation_date, normalized.employee_id, normalized.note);
  return { date: normalized.rotation_date, employeeId: normalized.employee_id, note: normalized.note };
}

export async function removeSundayOverride(rawDate) {
  const deleted = await deleteOverride(String(rawDate || '').trim());
  return { deleted };
}

export async function getSundaySchedule(rawQuery) {
  const { weeksAhead } = normalizeScheduleRangePayload(rawQuery);
  const employees = await listEmployees({ includeInactive: false });
  const anchor = await getAnchor();
  const today = new Date().toISOString().slice(0, 10);
  const dates = buildScheduleDates(today, weeksAhead);

  const overrides = dates.length
    ? await listOverridesInRange(dates[0], dates[dates.length - 1])
    : [];
  const overridesByDate = new Map(overrides.map((override) => [override.date, override]));
  const employeesById = new Map(employees.map((employee) => [employee.id, employee]));

  const schedule = dates.map((date) => {
    const override = overridesByDate.get(date);
    const employeeId = override ? override.employeeId : computeRotationEmployeeId(date, { employees, anchor });
    const employee = employeeId ? employeesById.get(employeeId) : null;

    return {
      date,
      employeeId: employeeId || null,
      employeeName: employee?.name || null,
      isOverride: Boolean(override),
      note: override?.note || null
    };
  });

  return {
    schedule,
    employees,
    anchor
  };
}
