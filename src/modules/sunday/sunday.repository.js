import { getPool } from '../../config/db.js';

function getDbPoolOrThrow() {
  const pool = getPool();
  if (!pool) {
    const error = new Error('DB no configurada');
    error.statusCode = 500;
    throw error;
  }
  return pool;
}

function mapEmployeeRow(row) {
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    sortOrder: Number(row.sort_order || 0),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at || null
  };
}

export async function listEmployees({ includeInactive = false } = {}) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT id, name, sort_order, is_active, created_at
      FROM sunday_rotation_employees
      ${includeInactive ? '' : 'WHERE is_active = 1'}
      ORDER BY sort_order ASC, id ASC
    `
  );
  return rows.map(mapEmployeeRow);
}

export async function findEmployeeById(employeeId) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    'SELECT id, name, sort_order, is_active, created_at FROM sunday_rotation_employees WHERE id = ? LIMIT 1',
    [employeeId]
  );
  return rows.length ? mapEmployeeRow(rows[0]) : null;
}

export async function createEmployee(name) {
  const pool = getDbPoolOrThrow();
  const [maxRows] = await pool.query('SELECT COALESCE(MAX(sort_order), -1) AS maxOrder FROM sunday_rotation_employees');
  const nextOrder = Number(maxRows[0]?.maxOrder ?? -1) + 1;

  const [result] = await pool.query(
    'INSERT INTO sunday_rotation_employees (name, sort_order, is_active) VALUES (?, ?, 1)',
    [name, nextOrder]
  );
  return Number(result?.insertId || 0);
}

export async function updateEmployee(employeeId, fields) {
  const assignments = [];
  const values = [];

  if (fields.name !== undefined) {
    assignments.push('name = ?');
    values.push(fields.name);
  }
  if (fields.is_active !== undefined) {
    assignments.push('is_active = ?');
    values.push(fields.is_active ? 1 : 0);
  }

  if (assignments.length === 0) {
    return false;
  }

  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    `UPDATE sunday_rotation_employees SET ${assignments.join(', ')} WHERE id = ? LIMIT 1`,
    [...values, employeeId]
  );
  return Number(result?.affectedRows || 0) > 0;
}

export async function reorderEmployees(orderedEmployeeIds) {
  const pool = getDbPoolOrThrow();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (let index = 0; index < orderedEmployeeIds.length; index += 1) {
      await connection.query(
        'UPDATE sunday_rotation_employees SET sort_order = ? WHERE id = ?',
        [index, orderedEmployeeIds[index]]
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function getAnchor() {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    'SELECT anchor_date, anchor_employee_id FROM sunday_rotation_anchor WHERE id = 1 LIMIT 1'
  );
  if (!rows.length) {
    return null;
  }
  return {
    anchor_date: String(rows[0].anchor_date).slice(0, 10),
    anchor_employee_id: Number(rows[0].anchor_employee_id)
  };
}

export async function upsertAnchor(anchorDate, anchorEmployeeId) {
  const pool = getDbPoolOrThrow();
  await pool.query(
    `
      INSERT INTO sunday_rotation_anchor (id, anchor_date, anchor_employee_id)
      VALUES (1, ?, ?)
      ON DUPLICATE KEY UPDATE anchor_date = VALUES(anchor_date), anchor_employee_id = VALUES(anchor_employee_id)
    `,
    [anchorDate, anchorEmployeeId]
  );
}

export async function listOverridesInRange(fromDateLabel, toDateLabel) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT rotation_date, employee_id, note
      FROM sunday_rotation_overrides
      WHERE rotation_date >= ? AND rotation_date <= ?
    `,
    [fromDateLabel, toDateLabel]
  );
  return rows.map((row) => ({
    date: String(row.rotation_date).slice(0, 10),
    employeeId: Number(row.employee_id),
    note: row.note || null
  }));
}

export async function upsertOverride(dateLabel, employeeId, note) {
  const pool = getDbPoolOrThrow();
  await pool.query(
    `
      INSERT INTO sunday_rotation_overrides (rotation_date, employee_id, note)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE employee_id = VALUES(employee_id), note = VALUES(note)
    `,
    [dateLabel, employeeId, note]
  );
}

export async function deleteOverride(dateLabel) {
  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    'DELETE FROM sunday_rotation_overrides WHERE rotation_date = ? LIMIT 1',
    [dateLabel]
  );
  return Number(result?.affectedRows || 0) > 0;
}
