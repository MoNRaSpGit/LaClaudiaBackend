const DATE_LABEL_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseDateLabel(rawValue) {
  const value = String(rawValue || '').trim();
  if (!DATE_LABEL_PATTERN.test(value)) {
    return null;
  }

  const [year, month, day] = value.split('-').map((part) => Number(part));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    return null;
  }

  return value;
}

function toDateLabel(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(dateLabel, days) {
  const [year, month, day] = dateLabel.split('-').map((part) => Number(part));
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return toDateLabel(date);
}

function isSundayLabel(dateLabel) {
  const [year, month, day] = dateLabel.split('-').map((part) => Number(part));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCDay() === 0;
}

function weeksBetween(fromLabel, toLabel) {
  const [fromYear, fromMonth, fromDay] = fromLabel.split('-').map((part) => Number(part));
  const [toYear, toMonth, toDay] = toLabel.split('-').map((part) => Number(part));
  const fromUtc = Date.UTC(fromYear, fromMonth - 1, fromDay);
  const toUtc = Date.UTC(toYear, toMonth - 1, toDay);
  return Math.round((toUtc - fromUtc) / (7 * 24 * 60 * 60 * 1000));
}

export function normalizeEmployeeId(rawValue) {
  const employeeId = Number(rawValue);
  if (!Number.isInteger(employeeId) || employeeId <= 0) {
    const error = new Error('employeeId invalido');
    error.statusCode = 400;
    throw error;
  }
  return employeeId;
}

export function normalizeEmployeeCreatePayload(rawPayload) {
  const payload = rawPayload || {};
  const name = String(payload.name || '').trim();

  if (!name) {
    const error = new Error('Ingresa un nombre valido');
    error.statusCode = 400;
    throw error;
  }

  if (name.length > 120) {
    const error = new Error('El nombre no puede superar 120 caracteres');
    error.statusCode = 400;
    throw error;
  }

  return { name };
}

export function normalizeEmployeeUpdatePayload(rawPayload) {
  const payload = rawPayload || {};
  const result = {};

  if (payload.name !== undefined) {
    const name = String(payload.name || '').trim();
    if (!name) {
      const error = new Error('Ingresa un nombre valido');
      error.statusCode = 400;
      throw error;
    }
    if (name.length > 120) {
      const error = new Error('El nombre no puede superar 120 caracteres');
      error.statusCode = 400;
      throw error;
    }
    result.name = name;
  }

  if (payload.isActive !== undefined) {
    if (typeof payload.isActive !== 'boolean') {
      const error = new Error('isActive requerido (boolean)');
      error.statusCode = 400;
      throw error;
    }
    result.is_active = payload.isActive;
  }

  if (Object.keys(result).length === 0) {
    const error = new Error('Nada para actualizar');
    error.statusCode = 400;
    throw error;
  }

  return result;
}

export function normalizeReorderPayload(rawPayload) {
  const payload = rawPayload || {};
  const rawIds = Array.isArray(payload.employeeIds) ? payload.employeeIds : null;

  if (!rawIds || rawIds.length === 0) {
    const error = new Error('employeeIds requerido (array)');
    error.statusCode = 400;
    throw error;
  }

  const ids = rawIds.map((id) => normalizeEmployeeId(id));
  const uniqueIds = new Set(ids);
  if (uniqueIds.size !== ids.length) {
    const error = new Error('employeeIds no puede tener duplicados');
    error.statusCode = 400;
    throw error;
  }

  return ids;
}

export function normalizeAnchorPayload(rawPayload) {
  const payload = rawPayload || {};
  const anchorDate = parseDateLabel(payload.anchorDate);

  if (!anchorDate) {
    const error = new Error('anchorDate invalido (YYYY-MM-DD)');
    error.statusCode = 400;
    throw error;
  }

  if (!isSundayLabel(anchorDate)) {
    const error = new Error('anchorDate tiene que ser un domingo');
    error.statusCode = 400;
    throw error;
  }

  const anchorEmployeeId = normalizeEmployeeId(payload.anchorEmployeeId);

  return { anchor_date: anchorDate, anchor_employee_id: anchorEmployeeId };
}

export function normalizeOverridePayload(rawPayload) {
  const payload = rawPayload || {};
  const date = parseDateLabel(payload.date);

  if (!date) {
    const error = new Error('date invalido (YYYY-MM-DD)');
    error.statusCode = 400;
    throw error;
  }

  if (!isSundayLabel(date)) {
    const error = new Error('date tiene que ser un domingo');
    error.statusCode = 400;
    throw error;
  }

  const employeeId = normalizeEmployeeId(payload.employeeId);
  const note = payload.note !== undefined && payload.note !== null
    ? String(payload.note).trim().slice(0, 200) || null
    : null;

  return { rotation_date: date, employee_id: employeeId, note };
}

export function normalizeScheduleRangePayload(rawQuery) {
  const query = rawQuery || {};
  const weeksAhead = Number(query.weeks);
  const normalizedWeeks = Number.isFinite(weeksAhead)
    ? Math.max(1, Math.min(52, Math.floor(weeksAhead)))
    : 12;

  return { weeksAhead: normalizedWeeks };
}

// Dado el domingo-ancla y cual empleada le toca ese domingo, calcula a quien
// le toca cualquier otro domingo rotando siempre en el mismo orden (el orden
// de sort_order de las empleadas activas). No contempla overrides - eso se
// aplica despues, en la capa de arriba, porque quien gana el override no
// depende de este calculo.
export function computeRotationEmployeeId(targetDateLabel, { employees, anchor }) {
  const activeEmployees = employees.filter((employee) => employee.isActive);
  if (activeEmployees.length === 0 || !anchor) {
    return null;
  }

  const anchorIndex = activeEmployees.findIndex((employee) => employee.id === anchor.anchor_employee_id);
  if (anchorIndex === -1) {
    return activeEmployees[0].id;
  }

  const weeksDiff = weeksBetween(anchor.anchor_date, targetDateLabel);
  const employeeCount = activeEmployees.length;
  const targetIndex = ((anchorIndex + weeksDiff) % employeeCount + employeeCount) % employeeCount;

  return activeEmployees[targetIndex].id;
}

// Arma la lista de proximos domingos (sin tocar la DB): el llamador le pasa
// employees/anchor/overridesByDate ya cargados y esto solo hace el calculo.
export function buildScheduleDates(fromDateLabel, weeksAhead) {
  const firstSunday = isSundayLabel(fromDateLabel) ? fromDateLabel : addDays(fromDateLabel, (7 - new Date(fromDateLabel).getUTCDay()) % 7);
  const dates = [];
  for (let i = 0; i < weeksAhead; i += 1) {
    dates.push(addDays(firstSunday, i * 7));
  }
  return dates;
}

export { isSundayLabel, parseDateLabel, toDateLabel };
