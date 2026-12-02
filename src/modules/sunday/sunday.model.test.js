import { describe, expect, it } from 'vitest';
import {
  buildScheduleDates,
  computeRotationEmployeeId,
  normalizeAnchorPayload,
  normalizeEmployeeCreatePayload,
  normalizeEmployeeUpdatePayload,
  normalizeOverridePayload,
  normalizeReorderPayload,
  normalizeScheduleRangePayload
} from './sunday.model.js';

const employees = [
  { id: 1, name: 'Ana', sortOrder: 0, isActive: true },
  { id: 2, name: 'Maria', sortOrder: 1, isActive: true },
  { id: 3, name: 'Pamela', sortOrder: 2, isActive: true }
];

describe('computeRotationEmployeeId', () => {
  const anchor = { anchor_date: '2026-11-15', anchor_employee_id: 1 };

  it('devuelve la empleada ancla en la fecha ancla', () => {
    expect(computeRotationEmployeeId('2026-11-15', { employees, anchor })).toBe(1);
  });

  it('rota hacia adelante semana a semana', () => {
    expect(computeRotationEmployeeId('2026-11-22', { employees, anchor })).toBe(2);
    expect(computeRotationEmployeeId('2026-11-29', { employees, anchor })).toBe(3);
    expect(computeRotationEmployeeId('2026-12-06', { employees, anchor })).toBe(1);
  });

  it('rota hacia atras tambien', () => {
    expect(computeRotationEmployeeId('2026-11-08', { employees, anchor })).toBe(3);
    expect(computeRotationEmployeeId('2026-11-01', { employees, anchor })).toBe(2);
  });

  it('ignora empleadas inactivas', () => {
    const withInactive = [
      { id: 1, name: 'Ana', sortOrder: 0, isActive: true },
      { id: 2, name: 'Maria', sortOrder: 1, isActive: false },
      { id: 3, name: 'Pamela', sortOrder: 2, isActive: true }
    ];
    // Sin Maria activa, solo rotan Ana y Pamela.
    expect(computeRotationEmployeeId('2026-11-15', { employees: withInactive, anchor })).toBe(1);
    expect(computeRotationEmployeeId('2026-11-22', { employees: withInactive, anchor })).toBe(3);
    expect(computeRotationEmployeeId('2026-11-29', { employees: withInactive, anchor })).toBe(1);
  });

  it('devuelve null sin empleadas activas o sin ancla', () => {
    expect(computeRotationEmployeeId('2026-11-15', { employees: [], anchor })).toBeNull();
    expect(computeRotationEmployeeId('2026-11-15', { employees, anchor: null })).toBeNull();
  });
});

describe('buildScheduleDates', () => {
  it('arranca en el proximo domingo si la fecha de partida no es domingo', () => {
    // 2026-11-11 es miercoles; el domingo siguiente es 2026-11-15.
    const dates = buildScheduleDates('2026-11-11', 3);
    expect(dates).toEqual(['2026-11-15', '2026-11-22', '2026-11-29']);
  });

  it('arranca ahi mismo si la fecha de partida ya es domingo', () => {
    const dates = buildScheduleDates('2026-11-15', 2);
    expect(dates).toEqual(['2026-11-15', '2026-11-22']);
  });
});

describe('normalizeEmployeeCreatePayload', () => {
  it('normaliza un nombre valido', () => {
    expect(normalizeEmployeeCreatePayload({ name: '  Ana  ' })).toEqual({ name: 'Ana' });
  });

  it('rechaza nombre vacio', () => {
    expect(() => normalizeEmployeeCreatePayload({})).toThrow('Ingresa un nombre valido');
  });
});

describe('normalizeEmployeeUpdatePayload', () => {
  it('normaliza cambio de nombre e isActive', () => {
    expect(normalizeEmployeeUpdatePayload({ name: 'Ana Maria', isActive: false })).toEqual({
      name: 'Ana Maria',
      is_active: false
    });
  });

  it('rechaza payload vacio', () => {
    expect(() => normalizeEmployeeUpdatePayload({})).toThrow('Nada para actualizar');
  });

  it('rechaza isActive no booleano', () => {
    expect(() => normalizeEmployeeUpdatePayload({ isActive: 'si' })).toThrow('isActive requerido (boolean)');
  });
});

describe('normalizeReorderPayload', () => {
  it('normaliza una lista valida de ids', () => {
    expect(normalizeReorderPayload({ employeeIds: ['3', 1, 2] })).toEqual([3, 1, 2]);
  });

  it('rechaza lista vacia', () => {
    expect(() => normalizeReorderPayload({ employeeIds: [] })).toThrow('employeeIds requerido (array)');
  });

  it('rechaza ids duplicados', () => {
    expect(() => normalizeReorderPayload({ employeeIds: [1, 1, 2] })).toThrow('employeeIds no puede tener duplicados');
  });
});

describe('normalizeAnchorPayload', () => {
  it('normaliza un ancla valida en domingo', () => {
    expect(normalizeAnchorPayload({ anchorDate: '2026-11-15', anchorEmployeeId: 1 })).toEqual({
      anchor_date: '2026-11-15',
      anchor_employee_id: 1
    });
  });

  it('rechaza una fecha que no es domingo', () => {
    expect(() => normalizeAnchorPayload({ anchorDate: '2026-11-16', anchorEmployeeId: 1 })).toThrow('anchorDate tiene que ser un domingo');
  });
});

describe('normalizeOverridePayload', () => {
  it('normaliza un override valido', () => {
    expect(normalizeOverridePayload({ date: '2026-11-15', employeeId: 2, note: '  cambio  ' })).toEqual({
      rotation_date: '2026-11-15',
      employee_id: 2,
      note: 'cambio'
    });
  });

  it('rechaza una fecha que no es domingo', () => {
    expect(() => normalizeOverridePayload({ date: '2026-11-16', employeeId: 2 })).toThrow('date tiene que ser un domingo');
  });
});

describe('normalizeScheduleRangePayload', () => {
  it('usa 12 semanas por defecto', () => {
    expect(normalizeScheduleRangePayload({})).toEqual({ weeksAhead: 12 });
  });

  it('respeta un rango explicito dentro de los limites', () => {
    expect(normalizeScheduleRangePayload({ weeks: '4' })).toEqual({ weeksAhead: 4 });
    expect(normalizeScheduleRangePayload({ weeks: '999' })).toEqual({ weeksAhead: 52 });
    expect(normalizeScheduleRangePayload({ weeks: '0' })).toEqual({ weeksAhead: 1 });
  });
});
