import { getPool } from '../../config/db.js';
import { env } from '../../config/env.js';
import { buildCoveredItemsSnapshot, escapeId, reconcileCustomerAccountPayment } from './scanner.model.js';

function getDbPoolOrThrow() {
  const pool = getPool();
  if (!pool) {
    const error = new Error('DB no configurada');
    error.statusCode = 500;
    throw error;
  }
  return pool;
}

function mapShiftRow(row) {
  if (!row) {
    return null;
  }

  return {
    id: Number(row.id || 0),
    business_date: String(row.business_date || '').slice(0, 10),
    businessDate: String(row.business_date || '').slice(0, 10),
    shift_type: String(row.shift_type || '').trim(),
    shiftType: String(row.shift_type || '').trim(),
    status: String(row.status || '').trim(),
    statusLabel: String(row.status || '').trim(),
    opened_by_user_id: row.opened_by_user_id != null ? Number(row.opened_by_user_id) : null,
    openedByUserId: row.opened_by_user_id != null ? Number(row.opened_by_user_id) : null,
    closed_by_user_id: row.closed_by_user_id != null ? Number(row.closed_by_user_id) : null,
    closedByUserId: row.closed_by_user_id != null ? Number(row.closed_by_user_id) : null,
    opened_at: row.opened_at || null,
    openedAt: row.opened_at || null,
    closed_at: row.closed_at || null,
    closedAt: row.closed_at || null,
    opening_cash: Number(row.opening_cash || 0),
    openingCash: Number(row.opening_cash || 0),
    shift_opening_cash: Number(row.opening_cash || 0),
    shiftOpeningCash: Number(row.opening_cash || 0),
    sales_total: Number(row.sales_total || 0),
    salesTotal: Number(row.sales_total || 0),
    sales_count: Number(row.sales_count || 0),
    salesCount: Number(row.sales_count || 0),
    created_at: row.created_at || null,
    createdAt: row.created_at || null,
    updated_at: row.updated_at || null,
    updatedAt: row.updated_at || null,
    opened_by_username: String(row.opened_by_username || '').trim() || null,
    openedByUsername: String(row.opened_by_username || '').trim() || null,
    opened_by_display_name: String(row.opened_by_display_name || '').trim() || null,
    openedByDisplayName: String(row.opened_by_display_name || '').trim() || null,
    closed_by_username: String(row.closed_by_username || '').trim() || null,
    closedByUsername: String(row.closed_by_username || '').trim() || null,
    closed_by_display_name: String(row.closed_by_display_name || '').trim() || null,
    closedByDisplayName: String(row.closed_by_display_name || '').trim() || null
  };
}

function buildShiftSelectSql(whereSql = '', tailSql = '') {
  return `
    SELECT
      s.id,
      s.business_date,
      s.shift_type,
      s.status,
      s.opened_by_user_id,
      s.closed_by_user_id,
      s.opened_at,
      s.closed_at,
      s.opening_cash,
      s.sales_total,
      s.sales_count,
      s.created_at,
      s.updated_at,
      ou.username AS opened_by_username,
      ou.display_name AS opened_by_display_name,
      cu.username AS closed_by_username,
      cu.display_name AS closed_by_display_name
    FROM scanner_shifts s
    LEFT JOIN auth_users ou ON ou.id = s.opened_by_user_id
    LEFT JOIN auth_users cu ON cu.id = s.closed_by_user_id
    ${whereSql}
    ORDER BY s.business_date DESC, FIELD(s.shift_type, 'manana', 'tarde', 'noche') ASC, s.id ASC
    ${tailSql}
  `;
}

export async function findProductByBarcode(barcode) {
  const pool = getDbPoolOrThrow();
  const tableName = escapeId(env.productsTable);

  const [rows] = await pool.query(
    `
      SELECT
        id,
        nombre,
        precio_venta,
        stock_actual,
        categoria,
        barcode,
        barcode_normalized,
        tiene_imagen
      FROM ${tableName}
      WHERE barcode_normalized = ? OR barcode = ?
      LIMIT 1
    `,
    [barcode, barcode]
  );

  return rows[0] || null;
}

// Solo para el export de catalogo (codigo de barras + nombre + categoria,
// sin precio/costo/stock/foto): a diferencia de listProducts no tiene limite
// de 50, trae todo el catalogo de una.
export async function listAllProductsCatalogBasics() {
  const pool = getDbPoolOrThrow();
  const tableName = escapeId(env.productsTable);

  const [rows] = await pool.query(
    `
      SELECT barcode, nombre, categoria
      FROM ${tableName}
      ORDER BY id ASC
    `
  );

  return rows;
}

export async function listAllProductsCatalogBasicsWithPrice() {
  const pool = getDbPoolOrThrow();
  const tableName = escapeId(env.productsTable);

  const [rows] = await pool.query(
    `
      SELECT barcode, nombre, categoria, precio_venta
      FROM ${tableName}
      ORDER BY id ASC
    `
  );

  return rows;
}

export async function listProducts({ limit, query }) {
  const pool = getDbPoolOrThrow();
  const tableName = escapeId(env.productsTable);
  const normalizedQuery = String(query || '').trim();

  if (normalizedQuery) {
    const [rows] = await pool.query(
      `
        SELECT
          id,
          nombre,
          precio_venta,
          stock_actual,
          categoria,
          barcode,
          barcode_normalized,
          tiene_imagen
        FROM ${tableName}
        WHERE nombre LIKE ?
        ORDER BY nombre ASC, id ASC
        LIMIT ?
      `,
      [`%${normalizedQuery}%`, limit]
    );

    return rows;
  }

  const [rows] = await pool.query(
    `
      SELECT
        id,
        nombre,
        precio_venta,
        stock_actual,
        categoria,
        barcode,
        barcode_normalized,
        tiene_imagen
      FROM ${tableName}
      ORDER BY id ASC
      LIMIT ?
    `,
    [limit]
  );

  return rows;
}

export async function findProductById(productId) {
  const pool = getDbPoolOrThrow();
  const tableName = escapeId(env.productsTable);

  const [rows] = await pool.query(
    `
      SELECT
        id,
        nombre,
        precio_venta,
        stock_actual,
        categoria,
        barcode,
        barcode_normalized,
        tiene_imagen
      FROM ${tableName}
      WHERE id = ?
      LIMIT 1
    `,
    [productId]
  );

  return rows[0] || null;
}

export async function updateProductById(productId, payload) {
  const pool = getDbPoolOrThrow();
  const tableName = escapeId(env.productsTable);

  const updates = [
    'nombre = ?',
    'precio_venta = ?'
  ];
  const params = [payload.nombre, payload.precio_venta];

  if (payload.imagen !== undefined) {
    updates.push('imagen = ?');
    params.push(payload.imagen);
    updates.push('tiene_imagen = ?');
    params.push(payload.imagen ? 1 : 0);
  }

  params.push(productId);

  const [result] = await pool.query(
    `
      UPDATE ${tableName}
      SET ${updates.join(', ')}
      WHERE id = ?
      LIMIT 1
    `,
    params
  );

  return Number(result?.affectedRows || 0);
}

export async function createProduct(payload) {
  const pool = getDbPoolOrThrow();
  const tableName = escapeId(env.productsTable);
  const [result] = await pool.query(
    `
      INSERT INTO ${tableName} (
        nombre,
        precio_venta,
        stock_actual,
        categoria,
        barcode,
        barcode_normalized,
        tiene_imagen,
        imagen
      ) VALUES (?, ?, 0, ?, ?, ?, ?, ?)
    `,
    [
      payload.nombre,
      payload.precio_venta,
      payload.categoria,
      payload.barcode,
      payload.barcode_normalized,
      payload.imagen ? 1 : 0,
      payload.imagen
    ]
  );

  return Number(result?.insertId || 0);
}

function buildItemsInsertStatement(items) {
  const placeholders = items.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
  const values = items.flatMap((item) => ([
    item.sale_id,
    item.product_id,
    item.is_manual,
    item.product_name,
    item.unit_price,
    item.quantity,
    item.line_total,
    item.thumbnail_url
  ]));

  return {
    sql: `
      INSERT INTO sales_ticket_items (
        sale_id,
        product_id,
        is_manual,
        product_name,
        unit_price,
        quantity,
        line_total,
        thumbnail_url
      ) VALUES ${placeholders}
    `,
    values
  };
}

export async function createSaleTicket(salePayload) {
  const pool = getDbPoolOrThrow();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    let customerLoyaltyRow = null;
    if (salePayload.customer_id != null) {
      // Bloquea la fila del cliente para serializar contra un pago de cuenta
      // concurrente y evitar que el ticket de cierre de cuenta se arme con datos viejos.
      // El mismo lock sirve para leer el saldo de puntos sin pisarse con otra venta.
      const [customerRows] = await connection.query(
        `SELECT id, loyalty_points_balance FROM customers WHERE id = ? LIMIT 1 FOR UPDATE`,
        [salePayload.customer_id]
      );
      customerLoyaltyRow = customerRows[0] || null;
    }

    const pointsUsed = Number(salePayload.points_used || 0);
    if (pointsUsed > 0) {
      const currentBalance = Number(customerLoyaltyRow?.loyalty_points_balance || 0);
      if (currentBalance < pointsUsed) {
        const error = new Error('El cliente no tiene suficientes puntos');
        error.statusCode = 409;
        error.code = 'INSUFFICIENT_POINTS';
        throw error;
      }
    }

    let shiftRow = null;
    if (salePayload.shift_id != null) {
      const [shiftRows] = await connection.query(
        `
          SELECT
            id,
            status,
            sales_total,
            sales_count
          FROM scanner_shifts
          WHERE id = ?
          LIMIT 1
          FOR UPDATE
        `,
        [salePayload.shift_id]
      );
      shiftRow = shiftRows[0] || null;

      if (!shiftRow || String(shiftRow.status || '').trim() !== 'open') {
        const error = new Error('No hay un turno abierto');
        error.statusCode = 409;
        throw error;
      }
    }

    const pointsEarned = Number(salePayload.points_earned || 0);

    const [ticketResult] = await connection.query(
      `
      INSERT INTO sales_tickets (
        external_id,
        user_id,
        customer_id,
        shift_id,
        sale_payment_method,
        total_amount,
        points_used,
        points_earned,
        items_count,
        status,
        notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)
      `,
      [
        salePayload.external_id,
        salePayload.user_id,
        salePayload.customer_id,
        salePayload.shift_id || null,
        salePayload.sale_payment_method,
        salePayload.total_amount,
        pointsUsed,
        pointsEarned,
        salePayload.items_count,
        salePayload.notes
      ]
    );

    const saleId = Number(ticketResult.insertId);
    const items = salePayload.items.map((item) => ({
      ...item,
      sale_id: saleId
    }));

    if (items.length > 0) {
      const insert = buildItemsInsertStatement(items);
      await connection.query(insert.sql, insert.values);
    }

    if (customerLoyaltyRow && (pointsUsed > 0 || pointsEarned > 0)) {
      const currentBalance = Number(customerLoyaltyRow.loyalty_points_balance || 0);
      let runningBalance = currentBalance;

      if (pointsUsed > 0) {
        runningBalance -= pointsUsed;
        await connection.query(
          `
            INSERT INTO customer_loyalty_movements (customer_id, sale_id, direction, points, balance_after)
            VALUES (?, ?, 'redeem', ?, ?)
          `,
          [salePayload.customer_id, saleId, pointsUsed, runningBalance]
        );
      }

      if (pointsEarned > 0) {
        runningBalance += pointsEarned;
        await connection.query(
          `
            INSERT INTO customer_loyalty_movements (customer_id, sale_id, direction, points, balance_after)
            VALUES (?, ?, 'earn', ?, ?)
          `,
          [salePayload.customer_id, saleId, pointsEarned, runningBalance]
        );
      }

      await connection.query(
        `
          UPDATE customers
          SET loyalty_points_balance = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
          LIMIT 1
        `,
        [runningBalance, salePayload.customer_id]
      );
    }

    if (shiftRow) {
      await connection.query(
        `
          UPDATE scanner_shifts
          SET
            sales_total = sales_total + ?,
            sales_count = sales_count + ?,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
          LIMIT 1
        `,
        [
          salePayload.total_amount,
          salePayload.items_count,
          salePayload.shift_id
        ]
      );
    }

    await connection.commit();

    return {
      id: saleId,
      external_id: salePayload.external_id,
      customer_id: salePayload.customer_id,
      shift_id: salePayload.shift_id || null,
      sale_payment_method: salePayload.sale_payment_method,
      total_amount: salePayload.total_amount,
      points_used: pointsUsed,
      points_earned: pointsEarned,
      loyalty_points_balance: customerLoyaltyRow
        ? Number(customerLoyaltyRow.loyalty_points_balance || 0) - pointsUsed + pointsEarned
        : null,
      items_count: salePayload.items_count,
      created_at: new Date().toISOString()
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function findSaleTicketById(saleId) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT id, external_id, customer_id, shift_id, sale_payment_method, total_amount,
             points_used, points_earned, items_count, status
      FROM sales_tickets
      WHERE id = ?
      LIMIT 1
    `,
    [saleId]
  );
  return rows[0] || null;
}

// Correccion de un error de carga (ej. se cobro con tarjeta pero se marco
// efectivo): solo cambia el medio de pago, nada mas se mueve. El desglose
// por medio de pago del turno se calcula en vivo filtrando por
// sale_payment_method, asi que el cambio se refleja solo en el proximo
// dashboard sin tocar ningun total acumulado.
export async function updateSaleTicketPaymentMethod(saleId, paymentMethod) {
  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    `
      UPDATE sales_tickets
      SET sale_payment_method = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'confirmed'
      LIMIT 1
    `,
    [paymentMethod, saleId]
  );
  return Number(result?.affectedRows || 0) > 0;
}

// Anula una venta cargada por error: no se borra la fila (queda como
// auditoria), pero status='voided' la saca de todo lo que se calcula en vivo
// filtrando por status='confirmed' (deuda de cuenta corriente, desglose por
// medio de pago, ranking). Lo unico que no se recalcula solo son los
// contadores acumulados del turno (sales_total/sales_count) y el saldo de
// puntos del cliente, que si se revierten aca.
export async function voidSaleTicket(saleId) {
  const pool = getDbPoolOrThrow();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [saleRows] = await connection.query(
      `
        SELECT id, customer_id, shift_id, total_amount, points_used, points_earned, items_count, status
        FROM sales_tickets
        WHERE id = ?
        LIMIT 1
        FOR UPDATE
      `,
      [saleId]
    );
    const sale = saleRows[0];

    if (!sale) {
      await connection.rollback();
      return { found: false, alreadyVoided: false };
    }

    if (String(sale.status || '').trim() !== 'confirmed') {
      await connection.rollback();
      return { found: true, alreadyVoided: true };
    }

    await connection.query(
      `UPDATE sales_tickets SET status = 'voided', updated_at = CURRENT_TIMESTAMP WHERE id = ? LIMIT 1`,
      [saleId]
    );

    const pointsUsed = Number(sale.points_used || 0);
    const pointsEarned = Number(sale.points_earned || 0);
    if (sale.customer_id != null && (pointsUsed > 0 || pointsEarned > 0)) {
      const [customerRows] = await connection.query(
        `SELECT id, loyalty_points_balance FROM customers WHERE id = ? LIMIT 1 FOR UPDATE`,
        [sale.customer_id]
      );
      const customer = customerRows[0];
      if (customer) {
        let runningBalance = Number(customer.loyalty_points_balance || 0);

        if (pointsUsed > 0) {
          // Se le devuelven los puntos que esta venta le habia descontado.
          runningBalance += pointsUsed;
          await connection.query(
            `
              INSERT INTO customer_loyalty_movements (customer_id, sale_id, direction, points, balance_after)
              VALUES (?, ?, 'earn', ?, ?)
            `,
            [sale.customer_id, saleId, pointsUsed, runningBalance]
          );
        }

        if (pointsEarned > 0) {
          // Se le sacan los puntos que esta venta le habia generado (sin
          // bajar de 0 por si ya los gasto en otra compra mientras tanto).
          runningBalance = Math.max(0, runningBalance - pointsEarned);
          await connection.query(
            `
              INSERT INTO customer_loyalty_movements (customer_id, sale_id, direction, points, balance_after)
              VALUES (?, ?, 'redeem', ?, ?)
            `,
            [sale.customer_id, saleId, pointsEarned, runningBalance]
          );
        }

        await connection.query(
          `UPDATE customers SET loyalty_points_balance = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? LIMIT 1`,
          [runningBalance, sale.customer_id]
        );
      }
    }

    if (sale.shift_id != null) {
      await connection.query(
        `
          UPDATE scanner_shifts
          SET
            sales_total = GREATEST(sales_total - ?, 0),
            sales_count = GREATEST(sales_count - ?, 0),
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
          LIMIT 1
        `,
        [sale.total_amount, sale.items_count, sale.shift_id]
      );
    }

    await connection.commit();
    return { found: true, alreadyVoided: false };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function findScannerShiftById(shiftId) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `${buildShiftSelectSql('WHERE s.id = ?', 'LIMIT 1')}`,
    [shiftId]
  );

  return mapShiftRow(rows[0] || null);
}

export async function findOpenScannerShiftByDate(dateLabel) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `${buildShiftSelectSql(`
      WHERE s.business_date = ?
        AND s.status = 'open'
    `, 'LIMIT 1')}`,
    [dateLabel]
  );

  return mapShiftRow(rows[0] || null);
}

export async function listScannerShiftsByDate(dateLabel) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `${buildShiftSelectSql(`
      WHERE s.business_date = ?
    `)}`,
    [dateLabel]
  );

  return rows.map(mapShiftRow);
}

export async function listScannerShiftPaymentTotalsByDate(dateLabel) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        s.id AS shift_id,
        st.sale_payment_method,
        SUM(st.total_amount) AS total_amount,
        SUM(st.points_used) AS points_used,
        COUNT(*) AS tickets_count
      FROM scanner_shifts s
      LEFT JOIN sales_tickets st
        ON st.shift_id = s.id
       AND st.status = 'confirmed'
      WHERE s.business_date = ?
      GROUP BY s.id, st.sale_payment_method
      ORDER BY s.id ASC
    `,
    [dateLabel]
  );

  return rows.map((row) => ({
    shift_id: Number(row.shift_id || 0),
    sale_payment_method: String(row.sale_payment_method || '').trim(),
    total_amount: Number(row.total_amount || 0),
    points_used: Number(row.points_used || 0),
    tickets_count: Number(row.tickets_count || 0)
  }));
}

export async function resetScannerShiftsByDate(dateLabel) {
  const pool = getDbPoolOrThrow();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `
        SELECT id
        FROM scanner_shifts
        WHERE business_date = ?
      `,
      [dateLabel]
    );

    const shiftIds = rows.map((row) => Number(row.id || 0)).filter((value) => Number.isInteger(value) && value > 0);
    if (shiftIds.length === 0) {
      await connection.commit();
      return {
        deletedCount: 0
      };
    }

    await connection.query(
      `
        DELETE FROM scanner_shifts
        WHERE business_date = ?
      `,
      [dateLabel]
    );

    await connection.commit();
    return {
      deletedCount: shiftIds.length
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function openScannerShift(payload) {
  const pool = getDbPoolOrThrow();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [existingRows] = await connection.query(
      `
        SELECT
          id,
          status
        FROM scanner_shifts
        WHERE business_date = ?
          AND shift_type = ?
        LIMIT 1
        FOR UPDATE
      `,
      [payload.business_date, payload.shift_type]
    );

    const existing = existingRows[0] || null;
    if (existing) {
      if (String(existing.status || '').trim() === 'open') {
        const error = new Error('Ese turno ya esta abierto');
        error.statusCode = 409;
        throw error;
      }

      const error = new Error('Ese turno ya fue cerrado y no se puede reabrir');
      error.statusCode = 409;
      throw error;
    }

    const [result] = await connection.query(
      `
        INSERT INTO scanner_shifts (
          business_date,
          shift_type,
          status,
          opened_by_user_id,
          opened_at,
          opening_cash,
          sales_total,
          sales_count
        ) VALUES (?, ?, 'open', ?, CURRENT_TIMESTAMP, ?, 0, 0)
      `,
      [
        payload.business_date,
        payload.shift_type,
        payload.opened_by_user_id,
        payload.opening_cash
      ]
    );

    const shiftId = Number(result.insertId);
    const [rows] = await connection.query(
      `${buildShiftSelectSql('WHERE s.id = ?', 'LIMIT 1')}`,
      [shiftId]
    );

    await connection.commit();
    return mapShiftRow(rows[0] || null);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function closeScannerShift(shiftId, closedByUserId = null) {
  const pool = getDbPoolOrThrow();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `
        SELECT
          id,
          status
        FROM scanner_shifts
        WHERE id = ?
        LIMIT 1
        FOR UPDATE
      `,
      [shiftId]
    );

    const existing = rows[0] || null;
    if (!existing) {
      const error = new Error('Turno no encontrado');
      error.statusCode = 404;
      throw error;
    }

    if (String(existing.status || '').trim() !== 'open') {
      const error = new Error('El turno ya esta cerrado');
      error.statusCode = 409;
      throw error;
    }

    await connection.query(
      `
        UPDATE scanner_shifts
        SET
          status = 'closed',
          closed_by_user_id = ?,
          closed_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
        LIMIT 1
      `,
      [closedByUserId, shiftId]
    );

    const [updatedRows] = await connection.query(
      `${buildShiftSelectSql('WHERE s.id = ?', 'LIMIT 1')}`,
      [shiftId]
    );

    await connection.commit();
    return mapShiftRow(updatedRows[0] || null);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function createCashPayment(paymentPayload) {
  const pool = getDbPoolOrThrow();
  const dbStartedAt = Date.now();
  const [result] = await pool.query(
    `
      INSERT INTO cash_payments (
        external_id,
        user_id,
        amount,
        description,
        status
      ) VALUES (?, ?, ?, ?, 'confirmed')
    `,
    [
      paymentPayload.external_id,
      paymentPayload.user_id,
      paymentPayload.amount,
      paymentPayload.description
    ]
  );
  const dbElapsedMs = Date.now() - dbStartedAt;

  return {
    payment: {
      id: Number(result.insertId),
      external_id: paymentPayload.external_id,
      amount: paymentPayload.amount,
      description: paymentPayload.description,
      created_at: new Date().toISOString()
    },
    meta: {
      dbElapsedMs
    }
  };
}

export async function createCashDeposit(depositPayload) {
  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    `
      INSERT INTO cash_deposits (
        external_id,
        user_id,
        amount,
        description,
        status
      ) VALUES (?, ?, ?, ?, 'confirmed')
    `,
    [
      depositPayload.external_id,
      depositPayload.user_id,
      depositPayload.amount,
      depositPayload.description
    ]
  );

  return {
    id: Number(result.insertId),
    external_id: depositPayload.external_id,
    user_id: depositPayload.user_id,
    amount: depositPayload.amount,
    description: depositPayload.description,
    created_at: new Date().toISOString()
  };
}

export async function createCustomerAccountPayment(paymentPayload) {
  const pool = getDbPoolOrThrow();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // Bloquea la fila del cliente: serializa contra una venta a cuenta o un
    // pago concurrente para que la deuda leida abajo sea siempre la real,
    // no una foto vieja cacheada en el frontend.
    await connection.query(
      `SELECT id FROM customers WHERE id = ? LIMIT 1 FOR UPDATE`,
      [paymentPayload.customer_id]
    );

    const [salesRows] = await connection.query(
      `
        SELECT id, total_amount, created_at
        FROM sales_tickets
        WHERE customer_id = ?
          AND status = 'confirmed'
          AND sale_payment_method = 'cuenta'
        ORDER BY created_at ASC, id ASC
      `,
      [paymentPayload.customer_id]
    );

    const [paymentsAggRows] = await connection.query(
      `
        SELECT COALESCE(SUM(amount), 0) AS total_payments
        FROM customer_account_payments
        WHERE customer_id = ?
          AND status = 'confirmed'
      `,
      [paymentPayload.customer_id]
    );

    const totalPayments = Number(paymentsAggRows[0]?.total_payments || 0);
    const reconciliation = reconcileCustomerAccountPayment({
      salesAsc: salesRows,
      totalPaymentsBefore: totalPayments,
      paymentAmount: paymentPayload.amount
    });
    const paymentAmount = reconciliation.paymentAmount;

    let coveredItemRows = [];
    if (reconciliation.coveredSaleIds.length) {
      const placeholders = reconciliation.coveredSaleIds.map(() => '?').join(', ');
      const [rows] = await connection.query(
        `
          SELECT sale_id, product_name, quantity, line_total
          FROM sales_ticket_items
          WHERE sale_id IN (${placeholders})
          ORDER BY id ASC
        `,
        reconciliation.coveredSaleIds
      );
      coveredItemRows = rows;
    }

    const coveredItemsSnapshot = {
      generatedAtIso: new Date().toISOString(),
      isFullyClosing: reconciliation.isFullyClosing,
      coveredSalesCount: reconciliation.coveredSaleIds.length,
      items: buildCoveredItemsSnapshot(coveredItemRows)
    };

    const [result] = await connection.query(
      `
        INSERT INTO customer_account_payments (
          external_id,
          customer_id,
          user_id,
          payment_method,
          amount,
          notes,
          covered_items_snapshot,
          status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed')
      `,
      [
        paymentPayload.external_id,
        paymentPayload.customer_id,
        paymentPayload.user_id,
        paymentPayload.payment_method,
        paymentAmount,
        paymentPayload.notes,
        JSON.stringify(coveredItemsSnapshot)
      ]
    );

    await connection.commit();

    return {
      id: Number(result.insertId),
      external_id: paymentPayload.external_id,
      customer_id: paymentPayload.customer_id,
      user_id: paymentPayload.user_id,
      payment_method: paymentPayload.payment_method,
      amount: paymentAmount,
      notes: paymentPayload.notes,
      created_at: new Date().toISOString(),
      covered_items_snapshot: coveredItemsSnapshot,
      debt_remaining: reconciliation.debtRemaining
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function sumConfirmedSalesBetween(startDate, endDate) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT COALESCE(SUM(total_amount), 0) AS total
      FROM sales_tickets
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
    `,
    [startDate, endDate]
  );
  return Number(rows[0]?.total || 0);
}

export async function sumConfirmedSalesByPaymentMethodBetween(startDate, endDate) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        sale_payment_method,
        COALESCE(SUM(total_amount), 0) AS total
      FROM sales_tickets
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
      GROUP BY sale_payment_method
    `,
    [startDate, endDate]
  );

  return rows;
}

export async function sumConfirmedPaymentsBetween(startDate, endDate) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT COALESCE(SUM(amount), 0) AS total
      FROM cash_payments
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
    `,
    [startDate, endDate]
  );
  return Number(rows[0]?.total || 0);
}

export async function sumConfirmedCustomerAccountPaymentsBetween(startDate, endDate) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT COALESCE(SUM(amount), 0) AS total
      FROM customer_account_payments
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
    `,
    [startDate, endDate]
  );
  return Number(rows[0]?.total || 0);
}

export async function sumConfirmedCustomerAccountPaymentsByMethodBetween(startDate, endDate) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        payment_method,
        COALESCE(SUM(amount), 0) AS total
      FROM customer_account_payments
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
      GROUP BY payment_method
    `,
    [startDate, endDate]
  );
  return rows;
}

export async function getTotalOutstandingCustomerDebt() {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT COALESCE(SUM(customer_balance), 0) AS total
      FROM (
        SELECT
          c.id,
          GREATEST(
            COALESCE(sales.total_sales, 0) - COALESCE(payments.total_payments, 0),
            0
          ) AS customer_balance
        FROM customers c
        LEFT JOIN (
          SELECT
            customer_id,
            SUM(total_amount) AS total_sales
          FROM sales_tickets
          WHERE status = 'confirmed'
            AND sale_payment_method = 'cuenta'
          GROUP BY customer_id
        ) sales ON sales.customer_id = c.id
        LEFT JOIN (
          SELECT
            customer_id,
            SUM(amount) AS total_payments
          FROM customer_account_payments
          WHERE status = 'confirmed'
          GROUP BY customer_id
        ) payments ON payments.customer_id = c.id
      ) balances
    `
  );
  return Number(rows[0]?.total || 0);
}

export async function getBestSalesDayTotal() {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT COALESCE(MAX(day_total), 0) AS best_total
      FROM (
        SELECT DATE(created_at) AS day_date, SUM(total_amount) AS day_total
        FROM sales_tickets
        WHERE status = 'confirmed'
        GROUP BY DATE(created_at)
      ) AS grouped_days
    `
  );
  return Number(rows[0]?.best_total || 0);
}

export async function listSalesMovementsBetween(startDate, endDate, limit) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        id,
        sale_payment_method,
        total_amount,
        created_at
      FROM sales_tickets
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
      ORDER BY created_at DESC
      LIMIT ?
    `,
    [startDate, endDate, limit]
  );
  return rows;
}

export async function listSaleItemsBySaleIds(saleIds) {
  if (!Array.isArray(saleIds) || !saleIds.length) {
    return [];
  }

  const pool = getDbPoolOrThrow();
  const placeholders = saleIds.map(() => '?').join(', ');
  const [rows] = await pool.query(
    `
      SELECT
        sale_id,
        id,
        product_name,
        quantity,
        line_total
      FROM sales_ticket_items
      WHERE sale_id IN (${placeholders})
      ORDER BY id ASC
    `,
    saleIds
  );
  return rows;
}

export async function listPaymentMovementsBetween(startDate, endDate, limit) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        id,
        amount,
        description,
        created_at
      FROM cash_payments
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
      ORDER BY created_at DESC
      LIMIT ?
    `,
    [startDate, endDate, limit]
  );
  return rows;
}

export async function listCashPaymentsBetween(startDate, endDate) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        id,
        amount,
        created_at
      FROM cash_payments
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
      ORDER BY created_at ASC, id ASC
    `,
    [startDate, endDate]
  );
  return rows;
}

export async function listCashDepositMovementsBetween(startDate, endDate, limit) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        id,
        amount,
        description,
        created_at
      FROM cash_deposits
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
      ORDER BY created_at DESC
      LIMIT ?
    `,
    [startDate, endDate, limit]
  );
  return rows;
}

/**
 * Todos los ingresos de caja del rango (sin limite), para sumarlos al monto
 * de caja del turno en el que se cargaron - igual criterio que
 * listCashPaymentsBetween, no sirve para eso la version limitada de arriba.
 */
export async function listCashDepositsBetween(startDate, endDate) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        id,
        amount,
        created_at
      FROM cash_deposits
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
      ORDER BY created_at ASC, id ASC
    `,
    [startDate, endDate]
  );
  return rows;
}

export async function sumConfirmedCashDepositsBetween(startDate, endDate) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT COALESCE(SUM(amount), 0) AS total
      FROM cash_deposits
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
    `,
    [startDate, endDate]
  );
  return Number(rows[0]?.total || 0);
}

/**
 * Todos los cobros de cuenta corriente del rango (sin limite, con metodo de
 * pago y fecha). Se usa para sumar los cobros en efectivo al monto de caja
 * de cada turno - `listCustomerAccountPaymentMovementsBetween` esta pensada
 * para la lista de movimientos y viene limitada, no sirve para totales.
 */
export async function listCustomerAccountPaymentsForCashMatchingBetween(startDate, endDate) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT payment_method, amount, created_at
      FROM customer_account_payments
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
      ORDER BY created_at ASC, id ASC
    `,
    [startDate, endDate]
  );
  return rows;
}

export async function listCustomerAccountPaymentMovementsBetween(startDate, endDate, limit) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        cap.id,
        cap.customer_id,
        cap.payment_method,
        cap.amount,
        cap.notes,
        cap.covered_items_snapshot,
        cap.created_at,
        c.name AS customer_name
      FROM customer_account_payments cap
      INNER JOIN customers c ON c.id = cap.customer_id
      WHERE cap.status = 'confirmed'
        AND cap.created_at >= ?
        AND cap.created_at < ?
      ORDER BY cap.created_at DESC, cap.id DESC
      LIMIT ?
    `,
    [startDate, endDate, limit]
  );
  return rows;
}

export async function listRankingBetween(startDate, endDate, limit) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        CASE
          WHEN si.product_id IS NULL THEN CONCAT('manual:', si.product_name)
          ELSE CONCAT('product:', si.product_id)
        END AS ranking_key,
        MAX(si.product_name) AS name,
        SUM(si.quantity) AS qty
      FROM sales_ticket_items si
      INNER JOIN sales_tickets st ON st.id = si.sale_id
      WHERE st.status = 'confirmed'
        AND st.created_at >= ?
        AND st.created_at < ?
      GROUP BY ranking_key
      ORDER BY qty DESC
      LIMIT ?
    `,
    [startDate, endDate, limit]
  );
  return rows;
}

export async function getDashboardInitialCashByDate(dateLabel) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT initial_cash
      FROM scanner_dashboard_daily
      WHERE business_date = ?
      LIMIT 1
    `,
    [dateLabel]
  );

  return rows[0] ? Number(rows[0].initial_cash || 0) : 0;
}

export async function getDashboardNextDayPreloadByDate(dateLabel) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        target_business_date,
        initial_cash,
        created_by_user_id,
        created_at,
        updated_at
      FROM scanner_dashboard_next_day_preloads
      WHERE target_business_date = ?
      LIMIT 1
    `,
    [dateLabel]
  );

  return rows[0] || null;
}

export async function listDailySalesTotalsBetween(startDate, endDate) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        DATE(CONVERT_TZ(created_at, '+00:00', '-03:00')) AS business_date,
        sale_payment_method,
        COALESCE(SUM(total_amount), 0) AS total
      FROM sales_tickets
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
      GROUP BY DATE(CONVERT_TZ(created_at, '+00:00', '-03:00')), sale_payment_method
      ORDER BY business_date DESC
    `,
    [startDate, endDate]
  );

  return rows;
}

export async function listDailyPaymentTotalsBetween(startDate, endDate) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        DATE(CONVERT_TZ(created_at, '+00:00', '-03:00')) AS business_date,
        COALESCE(SUM(amount), 0) AS total
      FROM cash_payments
      WHERE status = 'confirmed'
        AND created_at >= ?
        AND created_at < ?
      GROUP BY DATE(CONVERT_TZ(created_at, '+00:00', '-03:00'))
      ORDER BY business_date DESC
    `,
    [startDate, endDate]
  );

  return rows;
}

export async function createCustomer(payload) {
  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    `
      INSERT INTO customers (
        name,
        phone,
        cedula,
        notes,
        allows_account_sales,
        is_active
      ) VALUES (?, ?, ?, ?, ?, 1)
    `,
    [payload.name, payload.phone, payload.cedula, payload.notes, payload.allows_account_sales ? 1 : 0]
  );

  return Number(result?.insertId || 0);
}

export async function updateCustomerAllowsAccountSales(customerId, allowsAccountSales) {
  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    `
      UPDATE customers
      SET allows_account_sales = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      LIMIT 1
    `,
    [allowsAccountSales ? 1 : 0, customerId]
  );

  return Number(result?.affectedRows || 0) > 0;
}

export async function updateCustomerName(customerId, name) {
  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    `
      UPDATE customers
      SET name = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      LIMIT 1
    `,
    [name, customerId]
  );

  return Number(result?.affectedRows || 0) > 0;
}

export async function findCustomerById(customerId) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        id,
        name,
        phone,
        cedula,
        notes,
        is_active,
        loyalty_points_balance,
        allows_account_sales,
        created_at,
        updated_at
      FROM customers
      WHERE id = ?
      LIMIT 1
    `,
    [customerId]
  );

  return rows[0] || null;
}

export async function deactivateCustomerById(customerId) {
  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    `
      UPDATE customers
      SET is_active = 0,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
      LIMIT 1
    `,
    [customerId]
  );

  return Number(result?.affectedRows || 0) > 0;
}

export async function listCustomersWithDebt() {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        c.id,
        c.name,
        c.phone,
        c.cedula,
        c.notes,
        c.is_active,
        c.loyalty_points_balance,
        c.allows_account_sales,
        c.created_at,
        c.updated_at,
        GREATEST(COALESCE(sales.total_sales, 0) - COALESCE(payments.total_payments, 0), 0) AS debt_total,
        COALESCE(sales.account_sales_count, 0) AS account_sales_count,
        COALESCE(payments.account_payments_total, 0) AS account_payments_total,
        COALESCE(payments.account_payments_count, 0) AS account_payments_count,
        sales.last_account_sale_at,
        payments.last_account_payment_at
      FROM customers c
      LEFT JOIN (
        SELECT
          customer_id,
          SUM(total_amount - points_used) AS total_sales,
          COUNT(*) AS account_sales_count,
          MAX(created_at) AS last_account_sale_at
        FROM sales_tickets
        WHERE status = 'confirmed'
          AND sale_payment_method = 'cuenta'
        GROUP BY customer_id
      ) sales ON sales.customer_id = c.id
      LEFT JOIN (
        SELECT
          customer_id,
          SUM(amount) AS total_payments,
          SUM(amount) AS account_payments_total,
          COUNT(*) AS account_payments_count,
          MAX(created_at) AS last_account_payment_at
        FROM customer_account_payments
        WHERE status = 'confirmed'
        GROUP BY customer_id
        ) payments ON payments.customer_id = c.id
        WHERE c.is_active = 1
        ORDER BY c.name ASC, c.id ASC
      `
    );

  return rows;
}

// Sin LIMIT a proposito: el detalle de cuenta corriente (pantalla + ticket de
// "Imprimir"/"Pagar") necesita ver TODO el historial de ventas a cuenta, no
// solo las mas recientes. Antes tenia un LIMIT 20 que dejaba afuera ventas
// viejas todavia impagas en clientes con mucho movimiento, haciendo que el
// ticket impreso mostrara menos de lo que realmente se debia.
// total_amount sale neteado de lo ya cubierto con puntos (total_amount -
// points_used): es lo que esta venta realmente le agrego a la deuda, no el
// valor bruto de los productos. points_used_on_sale queda aparte para poder
// mostrar "usaste $X de puntos" sin tocar el monto que consume la FIFO.
export async function listCustomerAccountSales(customerId) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        id,
        external_id,
        (total_amount - points_used) AS total_amount,
        points_used AS points_used_on_sale,
        items_count,
        created_at
      FROM sales_tickets
      WHERE customer_id = ?
        AND status = 'confirmed'
        AND sale_payment_method = 'cuenta'
      ORDER BY created_at DESC, id DESC
    `,
    [customerId]
  );

  return rows;
}

/**
 * Todo el historial de ventas a cuenta de un cliente (sin limite), mas viejas
 * primero, solo con las columnas necesarias para reconciliar la deuda. Se usa
 * para decidir que ventas siguen impagas: si se limitara a las ultimas N (como
 * la lista de pantalla), un cliente con mucho historial podria reconciliar mal.
 */
export async function listAllCustomerAccountSalesForReconciliation(customerId) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT id, (total_amount - points_used) AS total_amount, created_at
      FROM sales_tickets
      WHERE customer_id = ?
        AND status = 'confirmed'
        AND sale_payment_method = 'cuenta'
      ORDER BY created_at ASC, id ASC
    `,
    [customerId]
  );

  return rows;
}

// Sin LIMIT a proposito, mismo criterio que listCustomerAccountSales: el
// historial de pagos del cliente se muestra completo, no solo los ultimos 20.
export async function listCustomerAccountPayments(customerId) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        id,
        external_id,
        payment_method,
        amount,
        notes,
        covered_items_snapshot,
        created_at
      FROM customer_account_payments
      WHERE customer_id = ?
        AND status = 'confirmed'
      ORDER BY created_at DESC, id DESC
    `,
    [customerId]
  );

  return rows;
}

export async function listDashboardInitialCashBetween(startDateLabel, endDateLabelExclusive) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        business_date,
        initial_cash
      FROM scanner_dashboard_daily
      WHERE business_date >= ?
        AND business_date < ?
      ORDER BY business_date DESC
    `,
    [startDateLabel, endDateLabelExclusive]
  );

  return rows;
}

export async function listMonthlyWeekOverridesBetween(startMonthKey, endMonthKeyInclusive) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        month_key,
        week_number,
        sales_total,
        payments_total,
        note,
        updated_at
      FROM scanner_monthly_week_overrides
      WHERE month_key >= ?
        AND month_key <= ?
      ORDER BY month_key DESC, week_number ASC
    `,
    [startMonthKey, endMonthKeyInclusive]
  );

  return rows;
}

export async function upsertMonthlyWeekOverride({ monthKey, weekNumber, salesTotal, paymentsTotal, note }) {
  const pool = getDbPoolOrThrow();
  await pool.query(
    `
      INSERT INTO scanner_monthly_week_overrides (
        month_key,
        week_number,
        sales_total,
        payments_total,
        note
      ) VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        sales_total = VALUES(sales_total),
        payments_total = VALUES(payments_total),
        note = VALUES(note)
    `,
    [monthKey, weekNumber, salesTotal, paymentsTotal, note]
  );

  const [rows] = await pool.query(
    `
      SELECT
        month_key,
        week_number,
        sales_total,
        payments_total,
        note,
        updated_at
      FROM scanner_monthly_week_overrides
      WHERE month_key = ?
        AND week_number = ?
      LIMIT 1
    `,
    [monthKey, weekNumber]
  );

  return rows[0] || null;
}

export async function upsertDashboardInitialCashByDate(dateLabel, initialCash) {
  const pool = getDbPoolOrThrow();
  await pool.query(
    `
      INSERT INTO scanner_dashboard_daily (
        business_date,
        initial_cash
      ) VALUES (?, ?)
      ON DUPLICATE KEY UPDATE
        initial_cash = VALUES(initial_cash)
    `,
    [dateLabel, initialCash]
  );

  return {
    date: dateLabel,
    initial_cash: Number(initialCash || 0)
  };
}

export async function upsertDashboardNextDayPreloadByDate(dateLabel, initialCash, createdByUserId = null) {
  const pool = getDbPoolOrThrow();
  await pool.query(
    `
      INSERT INTO scanner_dashboard_next_day_preloads (
        target_business_date,
        initial_cash,
        created_by_user_id
      ) VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE
        initial_cash = VALUES(initial_cash),
        created_by_user_id = VALUES(created_by_user_id)
    `,
    [dateLabel, initialCash, createdByUserId]
  );

  const [rows] = await pool.query(
    `
      SELECT
        target_business_date,
        initial_cash,
        created_by_user_id,
        created_at,
        updated_at
      FROM scanner_dashboard_next_day_preloads
      WHERE target_business_date = ?
      LIMIT 1
    `,
    [dateLabel]
  );

  return rows[0] || null;
}

export async function materializeDashboardInitialCashFromPreloadIfNeeded(dateLabel) {
  const pool = getDbPoolOrThrow();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [dailyRows] = await connection.query(
      `
        SELECT
          business_date,
          initial_cash
        FROM scanner_dashboard_daily
        WHERE business_date = ?
        LIMIT 1
        FOR UPDATE
      `,
      [dateLabel]
    );

    if (dailyRows[0]) {
      await connection.commit();
      return {
        date: dateLabel,
        initial_cash: Number(dailyRows[0].initial_cash || 0),
        materialized: false
      };
    }

    const [preloadRows] = await connection.query(
      `
        SELECT
          target_business_date,
          initial_cash
        FROM scanner_dashboard_next_day_preloads
        WHERE target_business_date = ?
        LIMIT 1
        FOR UPDATE
      `,
      [dateLabel]
    );

    const preload = preloadRows[0] || null;
    if (!preload) {
      await connection.commit();
      return {
        date: dateLabel,
        initial_cash: 0,
        materialized: false
      };
    }

    await connection.query(
      `
        INSERT INTO scanner_dashboard_daily (
          business_date,
          initial_cash
        ) VALUES (?, ?)
      `,
      [dateLabel, preload.initial_cash]
    );

    await connection.query(
      `
        DELETE FROM scanner_dashboard_next_day_preloads
        WHERE target_business_date = ?
        LIMIT 1
      `,
      [dateLabel]
    );

    await connection.commit();
    return {
      date: dateLabel,
      initial_cash: Number(preload.initial_cash || 0),
      materialized: true
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function createDashboardInitialCashByDateIfMissing(dateLabel, initialCash) {
  const pool = getDbPoolOrThrow();
  await pool.query(
    `
      INSERT IGNORE INTO scanner_dashboard_daily (
        business_date,
        initial_cash
      ) VALUES (?, ?)
    `,
    [dateLabel, initialCash]
  );

  const [rows] = await pool.query(
    `
      SELECT
        business_date,
        initial_cash
      FROM scanner_dashboard_daily
      WHERE business_date = ?
      LIMIT 1
    `,
    [dateLabel]
  );

  const row = rows[0] || null;
  return {
    created: Boolean(row && Number(row.initial_cash || 0) === Number(initialCash || 0)),
    row
  };
}

export async function createScannerDiagnosticEvent(payload) {
  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    `
      INSERT INTO scanner_diagnostic_events (
        event_type,
        severity,
        message,
        user_id,
        username_snapshot,
        role_snapshot,
        source_app,
        source_label,
        terminal_id,
        context_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [
      payload.event_type,
      payload.severity,
      payload.message,
      payload.user_id,
      payload.username_snapshot,
      payload.role_snapshot,
      payload.source_app,
      payload.source_label,
      payload.terminal_id,
      payload.context_json
    ]
  );

  return Number(result?.insertId || 0);
}

export async function listScannerDiagnosticEvents(limit) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        id,
        event_type,
        severity,
        message,
        user_id,
        username_snapshot,
        role_snapshot,
        source_app,
        source_label,
        terminal_id,
        context_json,
        created_at
      FROM scanner_diagnostic_events
      ORDER BY created_at DESC, id DESC
      LIMIT ?
    `,
    [limit]
  );

  return rows;
}

export async function createStockRequest(payload) {
  const pool = getDbPoolOrThrow();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [requestResult] = await connection.query(
      `
        INSERT INTO stock_requests (
          provider_name,
          requested_by_user_id,
          requested_by_label,
          status
        ) VALUES (?, ?, ?, 'pending')
      `,
      [
        payload.provider_name,
        payload.requested_by_user_id,
        payload.requested_by_label
      ]
    );

    const requestId = Number(requestResult?.insertId || 0);
    const itemPlaceholders = payload.items.map(() => '(?, ?, ?)').join(', ');
    const itemValues = payload.items.flatMap((item) => [
      requestId,
      item.product_name,
      item.quantity
    ]);

    await connection.query(
      `
        INSERT INTO stock_request_items (
          request_id,
          product_name,
          quantity
        ) VALUES ${itemPlaceholders}
      `,
      itemValues
    );

    await connection.commit();
    return requestId;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function updateStockRequest(payload) {
  const pool = getDbPoolOrThrow();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    await connection.query(
      `
        UPDATE stock_requests
        SET provider_name = ?
        WHERE id = ?
          AND status = 'pending'
        LIMIT 1
      `,
      [payload.provider_name, payload.request_id]
    );

    await connection.query(
      `
        DELETE FROM stock_request_items
        WHERE request_id = ?
      `,
      [payload.request_id]
    );

    const itemPlaceholders = payload.items.map(() => '(?, ?, ?)').join(', ');
    const itemValues = payload.items.flatMap((item) => [
      payload.request_id,
      item.product_name,
      item.quantity
    ]);

    await connection.query(
      `
        INSERT INTO stock_request_items (
          request_id,
          product_name,
          quantity
        ) VALUES ${itemPlaceholders}
      `,
      itemValues
    );

    await connection.commit();
    return payload.request_id;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export async function listStockRequests({ requestedByUserId = null, status = 'pending' } = {}) {
  const pool = getDbPoolOrThrow();
  const params = [];
  const where = [];

  if (status) {
    where.push('sr.status = ?');
    params.push(status);
  }

  if (requestedByUserId != null) {
    where.push('sr.requested_by_user_id = ?');
    params.push(requestedByUserId);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [rows] = await pool.query(
    `
      SELECT
        sr.id,
        sr.provider_name,
        sr.requested_by_user_id,
        sr.requested_by_label,
        sr.status,
        sr.resolved_by_user_id,
        sr.resolved_at,
        sr.created_at,
        sri.id AS item_id,
        sri.product_name,
        sri.quantity
      FROM stock_requests sr
      LEFT JOIN stock_request_items sri ON sri.request_id = sr.id
      ${whereSql}
      ORDER BY sr.created_at DESC, sri.id ASC
    `,
    params
  );

  return rows;
}

export async function findStockRequestById(requestId) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT
        id,
        provider_name,
        requested_by_user_id,
        requested_by_label,
        status,
        resolved_by_user_id,
        resolved_at,
        created_at
      FROM stock_requests
      WHERE id = ?
      LIMIT 1
    `,
    [requestId]
  );

  return rows[0] || null;
}

export async function markStockRequestResolved(requestId, resolvedByUserId) {
  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    `
      UPDATE stock_requests
      SET
        status = 'resolved',
        resolved_by_user_id = ?,
        resolved_at = CURRENT_TIMESTAMP
      WHERE id = ?
        AND status = 'pending'
      LIMIT 1
    `,
    [resolvedByUserId, requestId]
  );

  return Number(result?.affectedRows || 0);
}

const CART_TRANSFER_SELECT_COLUMNS = `
  t.id, t.items_json, t.total_amount, t.payment_method, t.customer_id, t.points_used,
  t.change_due, t.cash_received, t.status, t.created_by_user_id, t.accepted_by_user_id,
  t.sale_id, t.rejected_by_user_id, t.rejected_at, t.created_at, t.accepted_at
`;

function mapCartTransferRow(row) {
  const items = typeof row.items_json === 'string' ? JSON.parse(row.items_json) : row.items_json;
  return {
    id: Number(row.id),
    items: Array.isArray(items) ? items : [],
    totalAmount: Number(row.total_amount || 0),
    paymentMethod: row.payment_method || null,
    customerId: row.customer_id != null ? Number(row.customer_id) : null,
    pointsUsed: Number(row.points_used || 0),
    changeDue: row.change_due != null ? Number(row.change_due) : null,
    cashReceived: row.cash_received != null ? Number(row.cash_received) : null,
    status: row.status,
    createdByUserId: row.created_by_user_id != null ? Number(row.created_by_user_id) : null,
    acceptedByUserId: row.accepted_by_user_id != null ? Number(row.accepted_by_user_id) : null,
    saleId: row.sale_id != null ? Number(row.sale_id) : null,
    rejectedByUserId: row.rejected_by_user_id != null ? Number(row.rejected_by_user_id) : null,
    rejectedAt: row.rejected_at || null,
    createdAt: row.created_at || null,
    acceptedAt: row.accepted_at || null
  };
}

export async function createCartTransfer({ items, totalAmount, paymentMethod, customerId, pointsUsed, changeDue, cashReceived, createdByUserId }) {
  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    `
      INSERT INTO scanner_cart_transfers
        (items_json, total_amount, payment_method, customer_id, points_used, change_due, cash_received, status, created_by_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `,
    [JSON.stringify(items), totalAmount, paymentMethod, customerId, pointsUsed, changeDue, cashReceived, createdByUserId]
  );
  return Number(result?.insertId || 0);
}

export async function listPendingCartTransfers() {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT ${CART_TRANSFER_SELECT_COLUMNS}
      FROM scanner_cart_transfers t
      WHERE t.status = 'pending'
      ORDER BY t.id ASC
    `
  );
  return rows.map(mapCartTransferRow);
}

// Historial para Panel de Control: todo, no solo lo pendiente, para poder ver
// que se aprobo/rechazo y reaprobar un rechazo por error.
export async function listCartTransfersHistory(limit = 200) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT ${CART_TRANSFER_SELECT_COLUMNS},
        creator.username AS created_by_username,
        acceptor.username AS accepted_by_username,
        rejecter.username AS rejected_by_username,
        c.name AS customer_name
      FROM scanner_cart_transfers t
      LEFT JOIN auth_users creator ON creator.id = t.created_by_user_id
      LEFT JOIN auth_users acceptor ON acceptor.id = t.accepted_by_user_id
      LEFT JOIN auth_users rejecter ON rejecter.id = t.rejected_by_user_id
      LEFT JOIN customers c ON c.id = t.customer_id
      ORDER BY t.id DESC
      LIMIT ?
    `,
    [Number(limit) || 200]
  );
  return rows.map((row) => ({
    ...mapCartTransferRow(row),
    createdByUsername: row.created_by_username || null,
    acceptedByUsername: row.accepted_by_username || null,
    rejectedByUsername: row.rejected_by_username || null,
    customerName: row.customer_name || null
  }));
}

export async function findCartTransferById(transferId) {
  const pool = getDbPoolOrThrow();
  const [rows] = await pool.query(
    `
      SELECT ${CART_TRANSFER_SELECT_COLUMNS}
      FROM scanner_cart_transfers t
      WHERE t.id = ?
      LIMIT 1
    `,
    [transferId]
  );
  return rows.length ? mapCartTransferRow(rows[0]) : null;
}

// "Reclama" la transferencia para aprobarla: solo si todavia esta pending o
// rechazada (reaprobar un rechazo por error), nunca si ya esta aceptada (evita
// crear la venta dos veces). Se hace ANTES de crear la venta a proposito, para
// que dos aprobaciones casi simultaneas no dupliquen el alta.
export async function claimCartTransferForApproval(transferId, approvedByUserId) {
  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    `
      UPDATE scanner_cart_transfers
      SET status = 'accepted', accepted_by_user_id = ?, accepted_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status IN ('pending', 'rejected')
      LIMIT 1
    `,
    [approvedByUserId, transferId]
  );
  return Number(result?.affectedRows || 0) > 0;
}

// Solo para el caso raro de que createSaleTicket falle justo despues de
// reclamar la transferencia: la vuelve al estado que tenia antes (pending o
// rejected) para que se pueda reintentar aprobar.
export async function revertCartTransferApproval(transferId, previousStatus) {
  const pool = getDbPoolOrThrow();
  await pool.query(
    `
      UPDATE scanner_cart_transfers
      SET status = ?, accepted_by_user_id = NULL, accepted_at = NULL
      WHERE id = ?
      LIMIT 1
    `,
    [previousStatus, transferId]
  );
}

export async function setCartTransferSaleId(transferId, saleId) {
  const pool = getDbPoolOrThrow();
  await pool.query(
    'UPDATE scanner_cart_transfers SET sale_id = ? WHERE id = ? LIMIT 1',
    [saleId, transferId]
  );
}

// Solo se puede rechazar mientras sigue pending (una vez aprobada ya genero
// una venta real, no tiene sentido "rechazarla" despues).
export async function rejectCartTransfer(transferId, rejectedByUserId) {
  const pool = getDbPoolOrThrow();
  const [result] = await pool.query(
    `
      UPDATE scanner_cart_transfers
      SET status = 'rejected', rejected_by_user_id = ?, rejected_at = CURRENT_TIMESTAMP
      WHERE id = ? AND status = 'pending'
      LIMIT 1
    `,
    [rejectedByUserId, transferId]
  );
  return Number(result?.affectedRows || 0) > 0;
}
