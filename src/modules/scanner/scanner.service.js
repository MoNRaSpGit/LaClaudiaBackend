import {
  createProduct,
  createDashboardInitialCashByDateIfMissing,
  createCashPayment,
  createCashDeposit,
  getDashboardNextDayPreloadByDate,
  createCustomerAccountPayment,
  createCustomer,
  deactivateCustomerById,
  updateCustomerAllowsAccountSales,
  updateCustomerName,
  createScannerDiagnosticEvent,
  createSaleTicket,
  closeScannerShift,
  createStockRequest,
  findCustomerById,
  findStockRequestById,
  findProductById,
  findProductByBarcode,
  findSaleTicketById,
  findScannerShiftById,
  findOpenScannerShiftByDate,
  getDashboardInitialCashByDate,
  getBestSalesDayTotal,
  listDashboardInitialCashBetween,
  getTotalOutstandingCustomerDebt,
  listAllCustomerAccountSalesForReconciliation,
  listCustomerAccountSales,
  listCustomerAccountPaymentMovementsBetween,
  listCustomerAccountPaymentsForCashMatchingBetween,
  listCustomerAccountPayments,
  listCustomersWithDebt,
  listDailyPaymentTotalsBetween,
  listDailySalesTotalsBetween,
  listMonthlyWeekOverridesBetween,
  listScannerDiagnosticEvents,
  listCashPaymentsBetween,
  listCashDepositMovementsBetween,
  listCashDepositsBetween,
  listScannerShiftPaymentTotalsByDate,
  listScannerShiftsByDate,
  resetScannerShiftsByDate,
  listStockRequests,
  listAllProductsCatalogBasics,
  listAllProductsCatalogBasicsWithPrice,
  listPaymentMovementsBetween,
  listProducts,
  listRankingBetween,
  listSaleItemsBySaleIds,
  listSalesMovementsBetween,
  materializeDashboardInitialCashFromPreloadIfNeeded,
  markStockRequestResolved,
  sumConfirmedCustomerAccountPaymentsBetween,
  sumConfirmedCustomerAccountPaymentsByMethodBetween,
  sumConfirmedCashDepositsBetween,
  sumConfirmedPaymentsBetween,
  sumConfirmedSalesBetween,
  sumConfirmedSalesByPaymentMethodBetween,
  upsertMonthlyWeekOverride,
  upsertDashboardInitialCashByDate,
  upsertDashboardNextDayPreloadByDate,
  updateStockRequest,
  updateProductById,
  updateSaleTicketPaymentMethod,
  voidSaleTicket,
  openScannerShift,
  createCartTransfer,
  listPendingCartTransfers,
  listCartTransfersHistory,
  findCartTransferById,
  claimCartTransferForApproval,
  revertCartTransferApproval,
  setCartTransferSaleId,
  rejectCartTransfer
} from './scanner.repository.js';
import { feedGeneralCatalog, suggestGeneralCatalogName } from './scanner.generalCatalog.js';
import {
  annotateAccountSalesSettlement,
  buildCoveredItemsSnapshot,
  selectSalesUpToAmount,
  normalizeBarcode,
  normalizeCashDepositPayload,
  normalizeCustomerAccountPaymentPayload,
  normalizeCustomerCreatePayload,
  normalizeAllowsAccountSalesPayload,
  normalizeCustomerNamePayload,
  normalizeCustomerId,
  normalizeDashboardParams,
  normalizeDashboardInitialCashPayload,
  normalizeScannerShiftOpenPayload,
  getCurrentStoreDateLabel,
  getNextStoreDateLabel,
  INITIAL_CASH_PRELOAD_OPEN_HOUR,
  isInitialCashPreloadWindowOpen,
  normalizeLimit,
  normalizeMonthlySummaryParams,
  normalizeMonthlyWeekOverridePayload,
  normalizeProductSearchQuery,
  normalizePaymentPayload,
  normalizeProductCreatePayload,
  normalizeProductUpdatePayload,
  normalizeSalePayload,
  normalizeSalePaymentMethod,
  getShiftTypeLabel,
  normalizeShiftType,
  SHIFT_TYPES,
  normalizeStockRequestPayload,
  normalizeStockRequestUpdatePayload
} from './scanner.model.js';

function toScannerProduct(product) {
  return {
    id: product.id,
    nombre: product.nombre,
    precio_venta: product.precio_venta,
    stock_actual: product.stock_actual,
    categoria: product.categoria,
    barcode: product.barcode,
    barcode_normalized: product.barcode_normalized,
    // La imagen ya no sale en listados/busqueda/ventas (quedo guardada en la
    // columna "imagen" de la tabla, pero se dejo de consultar a proposito:
    // los payloads de venta/Caja 2 la arrastraban en base64 y eso rompia
    // limites de tamano). tiene_imagen sigue avisando si el producto tiene
    // una foto cargada, por si hace falta mostrarla puntualmente mas adelante.
    tiene_imagen: Boolean(product.tiene_imagen),
    thumbnail_url: null
  };
}

function roundMoney(value) {
  return Number(Number(value || 0).toFixed(2));
}

function addMonthsToMonthKey(monthKey, delta) {
  const [year, month] = String(monthKey || '').split('-').map((value) => Number(value));
  const date = new Date(Date.UTC(year, (month || 1) - 1, 1, 0, 0, 0));
  date.setUTCMonth(date.getUTCMonth() + delta);
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function parseDateLabelToUtc(dateLabel) {
  const [year, month, day] = String(dateLabel || '').split('-').map((value) => Number(value));
  return new Date(Date.UTC(year, (month || 1) - 1, day || 1, 0, 0, 0));
}

function toDateLabelUtc(date) {
  return [
    String(date.getUTCFullYear()).padStart(4, '0'),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0')
  ].join('-');
}

function shiftUtcDateLabel(dateLabel, deltaDays) {
  const date = parseDateLabelToUtc(dateLabel);
  date.setUTCDate(date.getUTCDate() + Number(deltaDays || 0));
  return toDateLabelUtc(date);
}

function getWeekStartLabel(dateLabel) {
  const date = parseDateLabelToUtc(dateLabel);
  const weekday = date.getUTCDay();
  const deltaToMonday = weekday === 0 ? -6 : 1 - weekday;
  date.setUTCDate(date.getUTCDate() + deltaToMonday);
  return toDateLabelUtc(date);
}

function formatMonthLabel(monthKey) {
  const [year, month] = String(monthKey || '').split('-').map((value) => Number(value));
  return new Intl.DateTimeFormat('es-UY', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(year, (month || 1) - 1, 1, 0, 0, 0)));
}

function formatShortDateLabel(dateLabel) {
  const [year, month, day] = String(dateLabel || '').split('-').map((value) => Number(value));
  if (!year || !month || !day) {
    return dateLabel || '-';
  }

  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
}

function createDefaultShiftSummary(dateLabel) {
  return SHIFT_TYPES.map((shiftType) => ({
    id: null,
    businessDate: dateLabel,
    shiftType,
    shiftLabel: getShiftTypeLabel(shiftType),
    status: 'closed',
    isOpen: false,
    openingCash: 0,
    shiftOpeningCash: 0,
    salesTotal: 0,
    salesCount: 0,
    cashSalesTotal: 0,
    cashCustomerAccountPaymentsTotal: 0,
    cashDepositsTotal: 0,
    cashPaymentsTotal: 0,
    cashExpectedTotal: 0,
    cashCurrentTotal: 0,
    cashTotal: 0,
    paymentSummary: {
      efectivo: 0,
      tarjeta: 0,
      credito: 0,
      puntos: 0
    },
    openedAt: null,
    closedAt: null,
    openedBy: null,
    closedBy: null
  }));
}

function createEmptyShiftPaymentSummary() {
  return {
    efectivo: 0,
    tarjeta: 0,
    credito: 0,
    puntos: 0
  };
}

function normalizeShiftPaymentMethod(rawValue) {
  const normalized = String(rawValue || '').trim().toLowerCase();
  if (normalized === 'efectivo' || normalized === 'tarjeta') {
    return normalized;
  }
  if (normalized === 'cuenta' || normalized === 'credito') {
    return 'credito';
  }
  return null;
}

function applyShiftPaymentTotals(shifts = [], paymentRows = []) {
  const byId = new Map(shifts.map((shift) => [shift.id, shift]));

  paymentRows.forEach((row) => {
    const shiftId = Number(row.shift_id || 0);
    const method = normalizeShiftPaymentMethod(row.sale_payment_method);
    if (!shiftId || !method) {
      return;
    }

    const shift = byId.get(shiftId);
    if (!shift) {
      return;
    }

    shift.paymentSummary = shift.paymentSummary || createEmptyShiftPaymentSummary();
    // La plata real que entro por este medio es el total menos lo que ya
    // cubrieron los puntos: esos puntos se contabilizan aparte, no como
    // efectivo/tarjeta/credito que nunca entraron.
    const pointsUsed = Number(row.points_used || 0);
    const moneyCollected = Math.max(0, Number(row.total_amount || 0) - pointsUsed);
    shift.paymentSummary[method] = roundMoney(Number(shift.paymentSummary[method] || 0) + moneyCollected);
    shift.paymentSummary.puntos = roundMoney(Number(shift.paymentSummary.puntos || 0) + pointsUsed);
  });

  return shifts;
}

function toShiftSummaryItem(row, dateLabel) {
  if (!row) {
    return null;
  }

  const status = String(row.status || '').trim().toLowerCase() === 'open' ? 'open' : 'closed';
  return {
    id: Number(row.id || 0),
    businessDate: String(row.business_date || dateLabel || '').slice(0, 10),
    shiftType: String(row.shift_type || '').trim(),
    shiftLabel: getShiftTypeLabel(row.shift_type),
    status,
    isOpen: status === 'open',
    openingCash: roundMoney(row.opening_cash),
    shiftOpeningCash: roundMoney(row.opening_cash),
    salesTotal: roundMoney(row.sales_total),
    salesCount: Number(row.sales_count || 0),
    cashSalesTotal: 0,
    cashCustomerAccountPaymentsTotal: 0,
    cashDepositsTotal: 0,
    cashPaymentsTotal: 0,
    cashExpectedTotal: 0,
    cashCurrentTotal: 0,
    cashTotal: 0,
    paymentSummary: createEmptyShiftPaymentSummary(),
    openedAt: toCanonicalIsoUtc(row.opened_at),
    closedAt: toCanonicalIsoUtc(row.closed_at),
    openedBy: row.opened_by_user_id ? {
      id: Number(row.opened_by_user_id),
      username: String(row.opened_by_username || '').trim() || null,
      displayName: String(row.opened_by_display_name || '').trim() || null
    } : null,
    closedBy: row.closed_by_user_id ? {
      id: Number(row.closed_by_user_id),
      username: String(row.closed_by_username || '').trim() || null,
      displayName: String(row.closed_by_display_name || '').trim() || null
    } : null
  };
}

/**
 * Encuentra a que turno pertenece un movimiento (pago de caja, cobro de
 * cuenta) por hora, ya que esas tablas no guardan shift_id: un movimiento
 * cae en el turno que estaba abierto en ese momento.
 */
function findShiftByTimestamp(orderedShifts, timestampMs) {
  return orderedShifts.find((shift) => {
    const openedAt = Date.parse(shift.openedAt || '');
    if (!Number.isFinite(openedAt) || timestampMs < openedAt) {
      return false;
    }

    const closedAt = shift.closedAt ? Date.parse(shift.closedAt) : Date.now();
    if (!Number.isFinite(closedAt)) {
      return false;
    }

    return timestampMs < closedAt;
  });
}

export function buildShiftSummary(dateLabel, rows = [], salesPaymentRows = [], cashPaymentRows = [], customerAccountPaymentRows = [], cashDepositRows = []) {
  const defaultShifts = createDefaultShiftSummary(dateLabel);
  const byType = new Map(defaultShifts.map((shift) => [shift.shiftType, shift]));

  rows.forEach((row) => {
    const mapped = toShiftSummaryItem(row, dateLabel);
    if (!mapped) {
      return;
    }
    byType.set(mapped.shiftType, mapped);
  });

  const shifts = SHIFT_TYPES.map((shiftType) => byType.get(shiftType) || {
    id: null,
    businessDate: dateLabel,
    shiftType,
    shiftLabel: getShiftTypeLabel(shiftType),
    status: 'closed',
    isOpen: false,
    openingCash: 0,
    shiftOpeningCash: 0,
    salesTotal: 0,
    salesCount: 0,
    cashSalesTotal: 0,
    cashCustomerAccountPaymentsTotal: 0,
    cashDepositsTotal: 0,
    cashPaymentsTotal: 0,
    cashExpectedTotal: 0,
    cashCurrentTotal: 0,
    cashTotal: 0,
    paymentSummary: createEmptyShiftPaymentSummary(),
    openedAt: null,
    closedAt: null,
    openedBy: null,
    closedBy: null
  });

  applyShiftPaymentTotals(shifts, salesPaymentRows);
  shifts.forEach((shift) => {
    shift.cashSalesTotal = roundMoney(shift.paymentSummary?.efectivo || 0);
  });

  const orderedShifts = shifts
    .slice()
    .sort((left, right) => {
      const leftOpenedAt = Date.parse(left.openedAt || '');
      const rightOpenedAt = Date.parse(right.openedAt || '');
      return (Number.isFinite(leftOpenedAt) ? leftOpenedAt : 0) - (Number.isFinite(rightOpenedAt) ? rightOpenedAt : 0);
    });

  cashPaymentRows.forEach((row) => {
    const paymentAt = Date.parse(row.created_at || '');
    const amount = roundMoney(row.amount);
    if (!Number.isFinite(paymentAt) || amount <= 0) {
      return;
    }

    const targetShift = findShiftByTimestamp(orderedShifts, paymentAt);
    if (!targetShift) {
      return;
    }

    targetShift.cashPaymentsTotal = roundMoney(Number(targetShift.cashPaymentsTotal || 0) + amount);
  });

  // Un cobro de cuenta corriente en efectivo es plata real que entra a la
  // caja del turno en el que se cobro, igual que una venta en efectivo.
  // Antes no se sumaba aca (solo en el total del dia completo), por eso el
  // "monto actual" de un turno quedaba mas bajo que el efectivo fisico real.
  customerAccountPaymentRows.forEach((row) => {
    const method = String(row.payment_method || '').trim().toLowerCase();
    if (method !== 'efectivo') {
      return;
    }

    const paymentAt = Date.parse(row.created_at || '');
    const amount = roundMoney(row.amount);
    if (!Number.isFinite(paymentAt) || amount <= 0) {
      return;
    }

    const targetShift = findShiftByTimestamp(orderedShifts, paymentAt);
    if (!targetShift) {
      return;
    }

    targetShift.cashCustomerAccountPaymentsTotal = roundMoney(Number(targetShift.cashCustomerAccountPaymentsTotal || 0) + amount);
  });

  // Ingreso manual de efectivo cargado por el admin (ej. cambio traido a
  // mitad de jornada). Usa toCanonicalIsoUtc (no Date.parse crudo) para no
  // repetir el problema de zona horaria que ya tienen cashPaymentRows y
  // customerAccountPaymentRows mas arriba (ver docs/deuda-tecnica.md).
  cashDepositRows.forEach((row) => {
    const depositAt = Date.parse(toCanonicalIsoUtc(row.created_at) || '');
    const amount = roundMoney(row.amount);
    if (!Number.isFinite(depositAt) || amount <= 0) {
      return;
    }

    const targetShift = findShiftByTimestamp(orderedShifts, depositAt);
    if (!targetShift) {
      return;
    }

    targetShift.cashDepositsTotal = roundMoney(Number(targetShift.cashDepositsTotal || 0) + amount);
  });

  shifts.forEach((shift) => {
    shift.cashExpectedTotal = roundMoney(
      Number(shift.openingCash || 0)
      + Number(shift.cashSalesTotal || 0)
      + Number(shift.cashCustomerAccountPaymentsTotal || 0)
      + Number(shift.cashDepositsTotal || 0)
    );
    shift.cashCurrentTotal = roundMoney(Number(shift.cashExpectedTotal || 0) - Number(shift.cashPaymentsTotal || 0));
    shift.cashTotal = shift.cashCurrentTotal;
  });

  return {
    date: dateLabel,
    shifts,
    activeShift: shifts.find((shift) => shift.isOpen) || null
  };
}

function buildMonthlyWeeksFromDays(monthKey, daysMap, profitRate, weekOverridesMap = new Map()) {
  const matchingDays = Array.from(daysMap.values())
    .filter((item) => item.monthKey === monthKey)
    .sort((left, right) => left.dateLabel.localeCompare(right.dateLabel));

  const weekMap = new Map();

  matchingDays.forEach((dayEntry) => {
    const weekStartLabel = getWeekStartLabel(dayEntry.dateLabel);
    const current = weekMap.get(weekStartLabel) || {
      weekStartLabel,
      salesTotal: 0,
      paymentsTotal: 0,
      initialCashTotal: 0,
      daysCount: 0,
      startDate: weekStartLabel,
      endDate: shiftUtcDateLabel(weekStartLabel, 6)
    };

    current.salesTotal += dayEntry.salesTotal;
    current.paymentsTotal += dayEntry.paymentsTotal;
    current.initialCashTotal += dayEntry.initialCash;
    current.daysCount += 1;
    weekMap.set(weekStartLabel, current);
  });

  return Array.from(weekMap.values())
    .sort((left, right) => left.weekStartLabel.localeCompare(right.weekStartLabel))
    .map((week, index) => {
      const weekNumber = index + 1;
      const days = Array.from({ length: 7 }, (_unused, dayIndex) => {
        const dateLabel = shiftUtcDateLabel(week.weekStartLabel, dayIndex);
        const dayEntry = daysMap.get(dateLabel);
        const dayMonthKey = String(dateLabel).slice(0, 7);
        return {
          dateLabel,
          weekdayLabel: new Intl.DateTimeFormat('es-UY', {
            weekday: 'long',
            timeZone: 'UTC'
          }).format(parseDateLabelToUtc(dateLabel)),
          salesTotal: roundMoney(dayEntry?.salesTotal || 0),
          paymentsTotal: roundMoney(dayEntry?.paymentsTotal || 0),
          initialCash: roundMoney(dayEntry?.initialCash || 0),
          currentAmount: roundMoney((dayEntry?.initialCash || 0) + (dayEntry?.salesTotal || 0) - (dayEntry?.paymentsTotal || 0)),
          isOutsideMonth: dayMonthKey !== monthKey
        };
      });
      const overrideKeyResolved = `${monthKey}::${weekNumber}`;
      const override = weekOverridesMap.get(overrideKeyResolved) || null;
      const effectiveSalesTotal = override ? Number(override.sales_total || 0) : week.salesTotal;
      const effectivePaymentsTotal = override ? Number(override.payments_total || 0) : week.paymentsTotal;

      return {
        weekNumber,
        label: `Semana ${weekNumber}`,
        rangeLabel: `${formatShortDateLabel(week.startDate)} - ${formatShortDateLabel(week.endDate)}`,
        salesTotal: roundMoney(effectiveSalesTotal),
        profitTotal: roundMoney(effectiveSalesTotal * profitRate),
        paymentsTotal: roundMoney(effectivePaymentsTotal),
        initialCashTotal: roundMoney(week.initialCashTotal),
        currentAmount: roundMoney(week.initialCashTotal + effectiveSalesTotal - effectivePaymentsTotal),
        daysCount: week.daysCount,
        days,
        isOverridden: Boolean(override),
        overrideNote: String(override?.note || '').trim() || '',
        overrideUpdatedAt: override?.updated_at ? toCanonicalIsoUtc(override.updated_at) : null,
        rawSalesTotal: roundMoney(week.salesTotal),
        rawPaymentsTotal: roundMoney(week.paymentsTotal)
      };
    });
}

function sanitizeShortText(rawValue, { fallback = '', max = 255 } = {}) {
  const value = String(rawValue || '').trim();
  if (!value) {
    return fallback;
  }
  return value.slice(0, max);
}

function normalizeDiagnosticSeverity(rawSeverity) {
  const normalized = String(rawSeverity || '').trim().toLowerCase();
  if (normalized === 'info' || normalized === 'warning' || normalized === 'error') {
    return normalized;
  }
  return 'error';
}

function normalizeDiagnosticLimit(rawLimit) {
  const parsed = Number.parseInt(String(rawLimit || '20'), 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return 20;
  }
  return Math.min(parsed, 100);
}

function parseDiagnosticContext(rawContext) {
  if (!rawContext || typeof rawContext !== 'object' || Array.isArray(rawContext)) {
    return null;
  }

  try {
    const serialized = JSON.stringify(rawContext);
    if (!serialized || serialized === '{}') {
      return null;
    }
    return serialized.slice(0, 8000);
  } catch (_error) {
    return null;
  }
}

function decodeImagePayload(rawThumbnailUrl) {
  if (rawThumbnailUrl === undefined) {
    return undefined;
  }

  if (rawThumbnailUrl === null) {
    return null;
  }

  const value = String(rawThumbnailUrl || '').trim();
  if (!value) {
    return null;
  }

  if (value.startsWith('data:image')) {
    // Persist as data URL string to stay compatible with TEXT/VARCHAR columns in catalog table.
    return value;
  }

  return value;
}

function toCanonicalIsoUtc(rawValue) {
  if (!rawValue) {
    return null;
  }

  if (rawValue instanceof Date) {
    return rawValue.toISOString();
  }

  const value = String(rawValue).trim();
  if (!value) {
    return null;
  }

  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) {
    return new Date(value.replace(' ', 'T') + 'Z').toISOString();
  }

  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?$/.test(value)) {
    return new Date(value + 'Z').toISOString();
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toISOString();
}

function buildSalesMovementsWithDetails(saleRows, saleItems) {
  const itemsBySale = new Map();

  saleItems.forEach((item) => {
    const saleId = Number(item.sale_id);
    const current = itemsBySale.get(saleId) || [];
    current.push({
      id: item.id,
      name: item.product_name,
      quantity: Number(item.quantity || 0),
      lineTotal: roundMoney(item.line_total)
    });
    itemsBySale.set(saleId, current);
  });

  return saleRows.map((sale) => ({
    id: `sale-${sale.id}`,
    type: 'Venta',
    amount: roundMoney(sale.total_amount),
    createdAt: toCanonicalIsoUtc(sale.created_at),
    detail: {
      kind: 'sale',
      paymentMethod: (() => {
        const rawMethod = String(sale.sale_payment_method || 'efectivo').trim().toLowerCase() || 'efectivo';
        return rawMethod === 'debito' || rawMethod === 'credito' ? 'tarjeta' : rawMethod;
      })(),
      operator: 'Operario',
      createdAt: toCanonicalIsoUtc(sale.created_at),
      items: itemsBySale.get(Number(sale.id)) || []
    }
  }));
}

function createEmptySalesByPaymentMethod() {
  return {
    efectivo: 0,
    tarjeta: 0,
    cuenta: 0
  };
}

function createEmptyCustomerAccountPaymentsByMethod() {
  return {
    efectivo: 0,
    tarjeta: 0
  };
}

function toCanonicalIsoOrNull(rawValue) {
  return rawValue ? toCanonicalIsoUtc(rawValue) : null;
}

function toCustomerSummary(row) {
  return {
    id: Number(row.id || 0),
    name: String(row.name || '').trim(),
    phone: String(row.phone || '').trim() || '',
    cedula: String(row.cedula || '').trim() || '',
    notes: String(row.notes || '').trim() || '',
    isActive: Boolean(Number(row.is_active || 0)),
    loyaltyPointsBalance: Number(row.loyalty_points_balance || 0),
    allowsAccountSales: Boolean(Number(row.allows_account_sales || 0)),
    debtTotal: roundMoney(row.debt_total),
    accountSalesCount: Number(row.account_sales_count || 0),
    accountPaymentsTotal: roundMoney(row.account_payments_total),
    accountPaymentsCount: Number(row.account_payments_count || 0),
    lastAccountSaleAt: toCanonicalIsoOrNull(row.last_account_sale_at),
    lastAccountPaymentAt: toCanonicalIsoOrNull(row.last_account_payment_at),
    createdAt: toCanonicalIsoOrNull(row.created_at),
    updatedAt: toCanonicalIsoOrNull(row.updated_at)
  };
}

function aggregateSalesByPaymentMethod(rows) {
  const totals = createEmptySalesByPaymentMethod();

  rows.forEach((row) => {
    const rawMethod = String(row?.sale_payment_method || '').trim().toLowerCase();
    const method = rawMethod === 'debito' || rawMethod === 'credito' ? 'tarjeta' : rawMethod;
    if (!Object.hasOwn(totals, method)) {
      return;
    }

    totals[method] = roundMoney(Number(totals[method] || 0) + Number(row.total || 0));
  });

  return totals;
}

function aggregateCustomerAccountPaymentsByMethod(rows) {
  const totals = createEmptyCustomerAccountPaymentsByMethod();

  rows.forEach((row) => {
    const rawMethod = String(row?.payment_method || '').trim().toLowerCase();
    const method = rawMethod === 'debito' || rawMethod === 'credito' ? 'tarjeta' : rawMethod;
    if (!Object.hasOwn(totals, method)) {
      return;
    }

    totals[method] = roundMoney(Number(totals[method] || 0) + Number(row.total || 0));
  });

  return totals;
}

function buildPaymentMovements(paymentRows) {
  return paymentRows.map((payment) => ({
    id: `payment-${payment.id}`,
    type: 'Pago',
    amount: roundMoney(payment.amount) * -1,
    createdAt: toCanonicalIsoUtc(payment.created_at),
    detail: {
      kind: 'payment',
      description: payment.description ? payment.description : 'Pago registrado sin descripcion.'
    }
  }));
}

function buildCashDepositMovements(depositRows) {
  return depositRows.map((deposit) => ({
    id: `cash-deposit-${deposit.id}`,
    type: 'Ingreso caja',
    amount: roundMoney(deposit.amount),
    createdAt: toCanonicalIsoUtc(deposit.created_at),
    detail: {
      kind: 'cash_deposit',
      description: deposit.description ? deposit.description : 'Ingreso de caja sin descripcion.'
    }
  }));
}

function parseCoveredItemsSnapshot(rawSnapshot) {
  if (!rawSnapshot) {
    return [];
  }

  try {
    const parsed = typeof rawSnapshot === 'string' ? JSON.parse(rawSnapshot) : rawSnapshot;
    const items = Array.isArray(parsed?.items) ? parsed.items : [];
    return items
      .map((item) => ({
        name: String(item?.name || '').trim(),
        quantity: Number(item?.quantity || 0),
        lineTotal: roundMoney(item?.lineTotal)
      }))
      .filter((item) => item.name);
  } catch (_error) {
    return [];
  }
}

function buildCustomerAccountPaymentMovements(paymentRows) {
  return paymentRows.map((payment) => {
    const customerName = String(payment.customer_name || '').trim() || 'Cliente';
    const items = parseCoveredItemsSnapshot(payment.covered_items_snapshot);

    return {
      id: `customer-account-payment-${payment.id}`,
      type: 'Cobro cuenta',
      amount: roundMoney(payment.amount),
      createdAt: toCanonicalIsoUtc(payment.created_at),
      detail: {
        kind: 'customer_payment',
        description: payment.notes
          ? `${customerName}: ${payment.notes}`
          : `Cobro de cuenta a ${customerName}.`,
        items
      }
    };
  });
}

function dedupeMovementsById(movements) {
  const seen = new Set();
  const deduped = [];

  movements.forEach((movement) => {
    const key = String(movement?.id || '');
    if (!key || seen.has(key)) {
      return;
    }
    seen.add(key);
    deduped.push(movement);
  });

  return deduped;
}

function aggregateRankingRows(rows) {
  const byKey = new Map();

  rows.forEach((item) => {
    const key = String(item?.ranking_key || '').trim();
    if (!key) {
      return;
    }

    const previous = byKey.get(key);
    const qty = Number(item?.qty || 0);
    const name = String(item?.name || '').trim() || key;

    if (!previous) {
      byKey.set(key, {
        key,
        name,
        qty,
        // La imagen se saco de esta consulta a proposito (ver toScannerProduct).
        thumbnail_url: null
      });
      return;
    }

    previous.qty += qty;
    if (!previous.name && name) {
      previous.name = name;
    }
  });

  return Array.from(byKey.values())
    .sort((a, b) => b.qty - a.qty);
}

function toCanonicalStockRequests(rows) {
  const byId = new Map();

  rows.forEach((row) => {
    const requestId = Number(row?.id || 0);
    if (!requestId) {
      return;
    }

    let current = byId.get(requestId);
    if (!current) {
      current = {
        id: `stock-${requestId}`,
        requestId,
        provider: String(row?.provider_name || '').trim(),
        requestedBy: String(row?.requested_by_label || '').trim(),
        requestedByUserId: Number(row?.requested_by_user_id || 0) || null,
        status: String(row?.status || 'pending').trim() || 'pending',
        resolvedByUserId: Number(row?.resolved_by_user_id || 0) || null,
        resolvedAt: toCanonicalIsoUtc(row?.resolved_at),
        createdAt: toCanonicalIsoUtc(row?.created_at),
        items: []
      };
      byId.set(requestId, current);
    }

    const productName = String(row?.product_name || '').trim();
    const quantity = Number(row?.quantity || 0);
    if (productName && quantity > 0) {
      current.items.push({
        name: productName,
        quantity
      });
    }
  });

  return Array.from(byId.values());
}

export async function lookupProductByBarcode(rawBarcode) {
  const barcode = normalizeBarcode(rawBarcode);
  if (!barcode) {
    const error = new Error('Barcode requerido');
    error.statusCode = 400;
    throw error;
  }

  const product = await findProductByBarcode(barcode);
  if (!product) {
    const error = new Error('Producto no encontrado para ese codigo de barras');
    error.statusCode = 404;
    throw error;
  }

  return toScannerProduct(product);
}

// Catalogo basico para compartir entre proyectos (ej. un catalogo general de
// almacen): solo codigo de barras, nombre y categoria, nunca precio, costo,
// stock ni fotos.
export async function getScannerProductsCatalogExport() {
  const rows = await listAllProductsCatalogBasics();
  const items = rows
    .map((row) => ({
      barcode: String(row.barcode || '').trim(),
      nombre: String(row.nombre || '').trim(),
      categoria: String(row.categoria || '').trim()
    }))
    .filter((item) => item.barcode && item.nombre);

  return {
    count: items.length,
    items
  };
}

// Variante puntual, solo lectura, con precio de venta actual: pedida para
// completar la base general en otro comercio. No se usa en la alta
// automatica ni en el feed en segundo plano (eso nunca manda precio).
export async function getScannerProductsCatalogExportWithPrice() {
  const rows = await listAllProductsCatalogBasicsWithPrice();
  const items = rows
    .map((row) => {
      const precioRaw = row.precio_venta;
      const precio = precioRaw != null && Number.isFinite(Number(precioRaw)) ? Number(precioRaw) : null;
      return {
        barcode: String(row.barcode || '').trim(),
        nombre: String(row.nombre || '').trim(),
        categoria: String(row.categoria || '').trim(),
        precio: precio != null && precio > 0 ? precio : null
      };
    })
    .filter((item) => item.barcode && item.nombre);

  return {
    count: items.length,
    items
  };
}

export async function getScannerProducts(rawLimit, rawQuery) {
  const limit = normalizeLimit(rawLimit);
  const query = normalizeProductSearchQuery(rawQuery);
  const items = await listProducts({ limit, query });
  return {
    count: items.length,
    items: items.map(toScannerProduct)
  };
}

export async function createScannerProduct(rawPayload) {
  const normalized = normalizeProductCreatePayload(rawPayload);
  const existing = await findProductByBarcode(normalized.barcode_normalized);

  if (existing) {
    const error = new Error('Ya existe un producto para ese barcode');
    error.statusCode = 409;
    throw error;
  }

  const imagen = decodeImagePayload(normalized.thumbnail_url);
  const productId = await createProduct({
    nombre: normalized.nombre,
    precio_venta: normalized.precio_venta,
    categoria: normalized.categoria,
    barcode: normalized.barcode,
    barcode_normalized: normalized.barcode_normalized,
    imagen
  });

  const created = await findProductById(productId);

  // En segundo plano, sin esperar: nunca debe demorar ni romper el alta local.
  feedGeneralCatalog(normalized.barcode, normalized.nombre);

  return toScannerProduct(created);
}

// Sugerencia de nombre desde la base general para un codigo que La Claudia no
// tiene. El precio lo sigue poniendo siempre la persona.
export async function getScannerProductSuggestion(rawBarcode) {
  const barcode = normalizeBarcode(rawBarcode);
  if (!barcode) {
    const error = new Error('Barcode requerido');
    error.statusCode = 400;
    throw error;
  }

  const name = await suggestGeneralCatalogName(barcode);
  return { name };
}

export async function updateScannerProduct(rawProductId, rawPayload) {
  const normalized = normalizeProductUpdatePayload(rawProductId, rawPayload);
  const existing = await findProductById(normalized.productId);

  if (!existing) {
    const error = new Error('Producto no encontrado');
    error.statusCode = 404;
    throw error;
  }

  const imagen = decodeImagePayload(normalized.thumbnail_url);
  await updateProductById(normalized.productId, {
    nombre: normalized.nombre,
    precio_venta: normalized.precio_venta,
    imagen
  });

  const updated = await findProductById(normalized.productId);
  return toScannerProduct(updated);
}

export async function registerScannerSale(rawPayload) {
  const normalized = normalizeSalePayload(rawPayload);
  const businessDate = getCurrentStoreDateLabel();
  const activeShift = await findOpenScannerShiftByDate(businessDate);

  if (!activeShift) {
    const error = new Error('Abrir turno antes de vender');
    error.statusCode = 409;
    error.code = 'SHIFT_CLOSED';
    throw error;
  }

  normalized.shift_id = activeShift.id;

  if (normalized.customer_id) {
    const customer = await findCustomerById(normalized.customer_id);
    if (!customer || !Number(customer.is_active || 0)) {
      const error = new Error('Cliente no encontrado o inactivo');
      error.statusCode = 400;
      throw error;
    }

    if (normalized.sale_payment_method === 'cuenta' && !Number(customer.allows_account_sales || 0)) {
      const error = new Error('Este cliente no tiene habilitada la cuenta corriente');
      error.statusCode = 400;
      throw error;
    }
  }

  try {
    return await createSaleTicket(normalized);
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') {
      const duplicateError = new Error('La venta ya fue registrada (externalId duplicado)');
      duplicateError.statusCode = 409;
      throw duplicateError;
    }
    throw error;
  }
}

function normalizeSaleId(rawSaleId) {
  const saleId = Number(rawSaleId);
  if (!Number.isInteger(saleId) || saleId <= 0) {
    const error = new Error('saleId invalido');
    error.statusCode = 400;
    throw error;
  }
  return saleId;
}

// Correccion desde Panel de Control: el admin puede ver que una venta quedo
// marcada con el medio de pago equivocado (dijo efectivo y en realidad fue
// tarjeta, etc.) y arreglarla sin tener que anularla y rehacerla.
export async function updateScannerSalePaymentMethod(rawSaleId, rawPayload) {
  const saleId = normalizeSaleId(rawSaleId);
  const paymentMethod = normalizeSalePaymentMethod(rawPayload?.paymentMethod);

  const sale = await findSaleTicketById(saleId);
  if (!sale) {
    const error = new Error('Venta no encontrada');
    error.statusCode = 404;
    throw error;
  }
  if (String(sale.status || '').trim() !== 'confirmed') {
    const error = new Error('No se puede editar una venta anulada');
    error.statusCode = 409;
    throw error;
  }
  if (paymentMethod === 'cuenta' && sale.customer_id == null) {
    const error = new Error('Esta venta no tiene cliente asociado: no se puede pasar a cuenta corriente');
    error.statusCode = 400;
    throw error;
  }

  await updateSaleTicketPaymentMethod(saleId, paymentMethod);
  return { id: saleId, paymentMethod };
}

// Anular una venta cargada por error (duplicada, no correspondia, etc.).
export async function voidScannerSale(rawSaleId) {
  const saleId = normalizeSaleId(rawSaleId);
  const result = await voidSaleTicket(saleId);

  if (!result.found) {
    const error = new Error('Venta no encontrada');
    error.statusCode = 404;
    throw error;
  }
  if (result.alreadyVoided) {
    const error = new Error('La venta ya estaba anulada');
    error.statusCode = 409;
    throw error;
  }

  return { id: saleId };
}

export async function createScannerCustomer(rawPayload) {
  const normalized = normalizeCustomerCreatePayload(rawPayload);
  let customerId;
  try {
    customerId = await createCustomer(normalized);
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') {
      const duplicateError = new Error('Ya existe un cliente con esa cedula');
      duplicateError.statusCode = 409;
      throw duplicateError;
    }
    throw error;
  }
  const customer = await findCustomerById(customerId);

  return toCustomerSummary({
    ...customer,
    debt_total: 0,
    account_sales_count: 0,
    last_account_sale_at: null
  });
}

export async function getScannerCustomers() {
  const rows = await listCustomersWithDebt();
  return rows.map(toCustomerSummary);
}

export async function getScannerCustomerDetail(rawCustomerId) {
  const customerId = normalizeCustomerId(rawCustomerId);
  const customer = await findCustomerById(customerId);
  if (!customer || !Number(customer.is_active || 0)) {
    const error = new Error('Cliente no encontrado');
    error.statusCode = 404;
    throw error;
  }

  const [customers, accountSales, accountPayments, allSalesForReconciliation] = await Promise.all([
    listCustomersWithDebt(),
    listCustomerAccountSales(customerId),
    listCustomerAccountPayments(customerId),
    listAllCustomerAccountSalesForReconciliation(customerId)
  ]);
  const saleIds = accountSales.map((sale) => Number(sale.id || 0)).filter((saleId) => saleId > 0);
  const saleItems = await listSaleItemsBySaleIds(saleIds);
  const saleItemsBySaleId = new Map();

  saleItems.forEach((item) => {
    const saleId = Number(item.sale_id || 0);
    if (!saleId) {
      return;
    }

    const current = saleItemsBySaleId.get(saleId) || [];
    current.push({
      id: Number(item.id || 0),
      name: String(item.product_name || '').trim(),
      quantity: Number(item.quantity || 0),
      lineTotal: roundMoney(item.line_total),
      unitPrice: Number(item.quantity || 0) > 0
        ? roundMoney(Number(item.line_total || 0) / Number(item.quantity || 1))
        : 0
    });
    saleItemsBySaleId.set(saleId, current);
  });
  const summary = customers.find((item) => Number(item.id || 0) === customerId);

  // Misma reconciliacion FIFO que usa el registro de un pago nuevo: asi la
  // pantalla de detalle y el ticket impreso nunca pueden mostrar deudas
  // distintas para las mismas ventas.
  const annotatedForReconciliation = annotateAccountSalesSettlement({
    salesAsc: allSalesForReconciliation,
    totalPayments: Number(summary?.account_payments_total || 0)
  });
  const settlementBySaleId = new Map(
    annotatedForReconciliation.map((sale) => [Number(sale.id), Boolean(sale.isSettled)])
  );

  // Detalle de productos para el comprobante de "Imprimir" (deuda pendiente,
  // sin registrar ningun pago). Si en algun punto del historial un pago viejo
  // no cubrio una venta entera, esa venta queda marcada impaga igual (bien,
  // arriba en isSettled) pero ACA se corta antes de sumarla si ya no entra
  // completa dentro de la deuda real - asi el ticket nunca puede mostrar mas
  // plata en productos de la que el cliente realmente debe.
  const debtTotalForPrint = roundMoney(summary?.debt_total ?? 0);
  const printableSales = selectSalesUpToAmount({
    salesAsc: annotatedForReconciliation.filter((sale) => !sale.isSettled),
    targetAmount: debtTotalForPrint
  });
  const printableDebtItems = buildCoveredItemsSnapshot(
    printableSales.flatMap((sale) => saleItemsBySaleId.get(Number(sale.id)) || [])
  );

  return {
    customer: toCustomerSummary({
      ...customer,
      debt_total: summary?.debt_total ?? 0,
      account_sales_count: summary?.account_sales_count ?? 0,
      account_payments_total: summary?.account_payments_total ?? 0,
      account_payments_count: summary?.account_payments_count ?? 0,
      last_account_sale_at: summary?.last_account_sale_at ?? null,
      last_account_payment_at: summary?.last_account_payment_at ?? null
    }),
    accountSales: accountSales.map((sale) => ({
      id: Number(sale.id || 0),
      externalId: String(sale.external_id || '').trim(),
      totalAmount: roundMoney(sale.total_amount),
      itemsCount: Number(sale.items_count || 0),
      items: saleItemsBySaleId.get(Number(sale.id || 0)) || [],
      createdAt: toCanonicalIsoOrNull(sale.created_at),
      isSettled: settlementBySaleId.get(Number(sale.id || 0)) ?? false
    })),
    accountPayments: accountPayments.map((payment) => ({
      id: Number(payment.id || 0),
      externalId: String(payment.external_id || '').trim(),
      paymentMethod: String(payment.payment_method || 'efectivo').trim(),
      amount: roundMoney(payment.amount),
      notes: String(payment.notes || '').trim(),
      createdAt: toCanonicalIsoOrNull(payment.created_at),
      coveredItems: parseCoveredItemsSnapshot(payment.covered_items_snapshot)
    })),
    printableDebtItems
  };
}

export async function deleteScannerCustomer(rawCustomerId) {
  const customerId = normalizeCustomerId(rawCustomerId);
  const customer = await findCustomerById(customerId);
  if (!customer || !Number(customer.is_active || 0)) {
    const error = new Error('Cliente no encontrado');
    error.statusCode = 404;
    throw error;
  }

  const customers = await listCustomersWithDebt();
  const summary = customers.find((item) => Number(item.id || 0) === customerId);
  const debtTotal = roundMoney(summary?.debt_total ?? summary?.debtTotal ?? 0);
  if (debtTotal > 0) {
    const error = new Error('No se puede eliminar un cliente con deuda pendiente');
    error.statusCode = 409;
    throw error;
  }

  await deactivateCustomerById(customerId);
  return { id: customerId };
}

export async function updateScannerCustomerName(rawCustomerId, rawPayload) {
  const customerId = normalizeCustomerId(rawCustomerId);
  const normalized = normalizeCustomerNamePayload(rawPayload);
  const customer = await findCustomerById(customerId);
  if (!customer || !Number(customer.is_active || 0)) {
    const error = new Error('Cliente no encontrado');
    error.statusCode = 404;
    throw error;
  }

  await updateCustomerName(customerId, normalized.name);
  const updated = await findCustomerById(customerId);

  return toCustomerSummary({
    ...updated,
    debt_total: 0,
    account_sales_count: 0,
    last_account_sale_at: null
  });
}

export async function updateScannerCustomerAllowsAccountSales(rawCustomerId, rawPayload) {
  const customerId = normalizeCustomerId(rawCustomerId);
  const normalized = normalizeAllowsAccountSalesPayload(rawPayload);
  const customer = await findCustomerById(customerId);
  if (!customer || !Number(customer.is_active || 0)) {
    const error = new Error('Cliente no encontrado');
    error.statusCode = 404;
    throw error;
  }

  await updateCustomerAllowsAccountSales(customerId, normalized.allows_account_sales);
  const updated = await findCustomerById(customerId);

  return toCustomerSummary({
    ...updated,
    debt_total: 0,
    account_sales_count: 0,
    last_account_sale_at: null
  });
}

export async function registerScannerCustomerAccountPayment(rawPayload) {
  const normalized = normalizeCustomerAccountPaymentPayload(rawPayload);
  const customer = await findCustomerById(normalized.customer_id);

  if (!customer || !Number(customer.is_active || 0)) {
    const error = new Error('Cliente no encontrado o inactivo');
    error.statusCode = 400;
    throw error;
  }

  try {
    return await createCustomerAccountPayment(normalized);
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') {
      const duplicateError = new Error('El pago de cuenta ya fue registrado (externalId duplicado)');
      duplicateError.statusCode = 409;
      throw duplicateError;
    }
    throw error;
  }
}

export async function registerScannerPayment(rawPayload) {
  const normalized = normalizePaymentPayload(rawPayload);

  try {
    const result = await createCashPayment(normalized);
    const payment = result?.payment || result;
    const dbElapsedMs = Number(result?.meta?.dbElapsedMs || 0);
    return {
      payment,
      meta: {
        dbElapsedMs
      }
    };
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') {
      const duplicateError = new Error('El pago ya fue registrado (externalId duplicado)');
      duplicateError.statusCode = 409;
      throw duplicateError;
    }
    throw error;
  }
}

export async function registerScannerCashDeposit(rawPayload) {
  const normalized = normalizeCashDepositPayload(rawPayload);

  try {
    return await createCashDeposit(normalized);
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') {
      const duplicateError = new Error('El ingreso ya fue registrado (externalId duplicado)');
      duplicateError.statusCode = 409;
      throw duplicateError;
    }
    throw error;
  }
}

async function ensureCurrentDayInitialCashMaterialized(dateLabel) {
  await materializeDashboardInitialCashFromPreloadIfNeeded(dateLabel);
}

function toInitialCashSettings({
  dateLabel,
  initialCash,
  canUpdate,
  nextDateLabel,
  nextInitialCash,
  isPreloadWindowOpen
}) {
  return {
    date: dateLabel,
    initialCash: roundMoney(initialCash),
    canUpdate: Boolean(canUpdate),
    isLocked: !canUpdate,
    preloadOpenHour: INITIAL_CASH_PRELOAD_OPEN_HOUR,
    preloadWindowOpen: Boolean(isPreloadWindowOpen),
    nextDate: nextDateLabel,
    nextInitialCash: roundMoney(nextInitialCash),
    canPreloadNextDay: Boolean(isPreloadWindowOpen)
  };
}

export async function updateScannerDashboardInitialCash(rawPayload, rawQuery) {
  const normalized = normalizeDashboardInitialCashPayload(rawPayload, rawQuery);
  const userRole = String(rawPayload?.authUser?.role || '').trim().toLowerCase();
  const isAdmin = userRole === 'admin';
  const currentDateLabel = getCurrentStoreDateLabel();
  const nextDateLabel = getNextStoreDateLabel();
  const nextPreloadRow = await getDashboardNextDayPreloadByDate(nextDateLabel);
  const nextInitialCash = Number(nextPreloadRow?.initial_cash || 0);
  const isPreloadWindowOpen = isInitialCashPreloadWindowOpen();

  let updated = null;

  if (isAdmin) {
    updated = await upsertDashboardInitialCashByDate(normalized.dateLabel, normalized.initialCash);
  } else {
    const result = await createDashboardInitialCashByDateIfMissing(normalized.dateLabel, normalized.initialCash);
    const storedInitialCash = Number(result?.row?.initial_cash || 0);
    const canTreatAsCreated = storedInitialCash === Number(normalized.initialCash || 0);

    if (!canTreatAsCreated) {
      const error = new Error('La caja inicial de hoy ya fue cargada');
      error.statusCode = 403;
      throw error;
    }

    updated = {
      date: normalized.dateLabel,
      initial_cash: storedInitialCash
    };
  }

  const effectiveCurrentDate = normalized.dateLabel || currentDateLabel;
  return toInitialCashSettings({
    dateLabel: updated.date,
    initialCash: updated.initial_cash,
    canUpdate: isAdmin || effectiveCurrentDate !== currentDateLabel ? true : Number(updated.initial_cash || 0) <= 0,
    nextDateLabel,
    nextInitialCash,
    isPreloadWindowOpen
  });
}

export async function getScannerDashboardInitialCash(rawQuery, authUser = {}) {
  const params = normalizeDashboardParams(rawQuery);
  const userRole = String(authUser?.role || '').trim().toLowerCase();
  const isAdmin = userRole === 'admin';
  const currentDateLabel = getCurrentStoreDateLabel();
  if (params.dateLabel === currentDateLabel) {
    await ensureCurrentDayInitialCashMaterialized(params.dateLabel);
  }

  const storedInitialCash = roundMoney(await getDashboardInitialCashByDate(params.dateLabel));
  const canUpdate = isAdmin || storedInitialCash <= 0;
  const nextDateLabel = getNextStoreDateLabel();
  const nextPreloadRow = await getDashboardNextDayPreloadByDate(nextDateLabel);

  return toInitialCashSettings({
    dateLabel: params.dateLabel,
    initialCash: storedInitialCash,
    canUpdate,
    nextDateLabel,
    nextInitialCash: Number(nextPreloadRow?.initial_cash || 0),
    isPreloadWindowOpen: isInitialCashPreloadWindowOpen()
  });
}

export async function getScannerDashboardInitialCashPreload(_rawQuery, _authUser = {}) {
  const nextDateLabel = getNextStoreDateLabel();
  const preloadRow = await getDashboardNextDayPreloadByDate(nextDateLabel);
  const isWindowOpen = isInitialCashPreloadWindowOpen();

  return {
    targetDate: nextDateLabel,
    initialCash: roundMoney(preloadRow?.initial_cash || 0),
    canPreload: isWindowOpen,
    isWindowOpen,
    preloadOpenHour: INITIAL_CASH_PRELOAD_OPEN_HOUR
  };
}

export async function updateScannerDashboardInitialCashPreload(rawPayload, _rawQuery, authUser = {}) {
  const userId = Number(authUser?.id || 0) || null;
  const isWindowOpen = isInitialCashPreloadWindowOpen();

  if (!isWindowOpen) {
    const error = new Error('La pre-carga de caja se habilita a las 22:00');
    error.statusCode = 403;
    throw error;
  }

  const nextDateLabel = getNextStoreDateLabel();
  const normalized = normalizeDashboardInitialCashPayload({
    ...rawPayload,
    date: rawPayload?.date || nextDateLabel
  }, {});

  if (normalized.dateLabel !== nextDateLabel) {
    const error = new Error('La pre-carga solo permite cargar la caja del proximo dia');
    error.statusCode = 400;
    throw error;
  }

  const updated = await upsertDashboardNextDayPreloadByDate(normalized.dateLabel, normalized.initialCash, userId);

  return {
    targetDate: nextDateLabel,
    initialCash: roundMoney(updated?.initial_cash || normalized.initialCash),
    canPreload: true,
    isWindowOpen: true,
    preloadOpenHour: INITIAL_CASH_PRELOAD_OPEN_HOUR
  };
}

export async function getScannerDashboard(rawQuery) {
  const params = normalizeDashboardParams(rawQuery);
  const currentDateLabel = getCurrentStoreDateLabel();
  if (params.dateLabel === currentDateLabel) {
    await ensureCurrentDayInitialCashMaterialized(params.dateLabel);
  }
  const storedInitialCash = params.hasInitialCashOverride
    ? roundMoney(params.initialCash)
    : roundMoney(await getDashboardInitialCashByDate(params.dateLabel));

  const [
    salesToday,
    salesByPaymentMethodRows,
    paymentsToday,
    customerAccountPaymentsToday,
    customerAccountPaymentsByMethodRows,
    depositsToday,
    outstandingDebtTotal,
    salesYesterday,
    bestDaySales,
    saleRows,
    paymentRows,
    customerAccountPaymentRows,
    cashDepositMovementRows,
    rankingRows,
    shiftRows,
    cashPaymentRows,
    customerAccountPaymentCashMatchRows,
    cashDepositRows
  ] = await Promise.all([
    sumConfirmedSalesBetween(params.dayStart, params.dayEnd),
    sumConfirmedSalesByPaymentMethodBetween(params.dayStart, params.dayEnd),
    sumConfirmedPaymentsBetween(params.dayStart, params.dayEnd),
    sumConfirmedCustomerAccountPaymentsBetween(params.dayStart, params.dayEnd),
    sumConfirmedCustomerAccountPaymentsByMethodBetween(params.dayStart, params.dayEnd),
    sumConfirmedCashDepositsBetween(params.dayStart, params.dayEnd),
    getTotalOutstandingCustomerDebt(),
    sumConfirmedSalesBetween(params.yesterdayStart, params.yesterdayEnd),
    getBestSalesDayTotal(),
    listSalesMovementsBetween(params.dayStart, params.dayEnd, params.movementLimit),
    listPaymentMovementsBetween(params.dayStart, params.dayEnd, params.movementLimit),
    listCustomerAccountPaymentMovementsBetween(params.dayStart, params.dayEnd, params.movementLimit),
    listCashDepositMovementsBetween(params.dayStart, params.dayEnd, params.movementLimit),
    listRankingBetween(params.dayStart, params.dayEnd, params.rankingLimit),
    listScannerShiftsByDate(params.dateLabel),
    listCashPaymentsBetween(params.dayStart, params.dayEnd),
    listCustomerAccountPaymentsForCashMatchingBetween(params.dayStart, params.dayEnd),
    listCashDepositsBetween(params.dayStart, params.dayEnd)
  ]);

  const saleIds = saleRows.map((item) => Number(item.id));
  const saleItems = await listSaleItemsBySaleIds(saleIds);

  const salesMovements = buildSalesMovementsWithDetails(saleRows, saleItems);
  const paymentMovements = buildPaymentMovements(paymentRows);
  const customerAccountPaymentMovements = buildCustomerAccountPaymentMovements(customerAccountPaymentRows);
  const cashDepositMovements = buildCashDepositMovements(cashDepositMovementRows);
  const movements = dedupeMovementsById(
    [...salesMovements, ...paymentMovements, ...customerAccountPaymentMovements, ...cashDepositMovements]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  );
  const salesByPaymentMethod = aggregateSalesByPaymentMethod(salesByPaymentMethodRows);
  const customerAccountPaymentsByMethod = aggregateCustomerAccountPaymentsByMethod(customerAccountPaymentsByMethodRows);
  const shiftPaymentTotalsRows = await listScannerShiftPaymentTotalsByDate(params.dateLabel);
  const physicalCashAmount = roundMoney(
    storedInitialCash
    + Number(salesByPaymentMethod.efectivo || 0)
    + Number(customerAccountPaymentsByMethod.efectivo || 0)
    + Number(depositsToday || 0)
    - Number(paymentsToday || 0)
  );
  const nonCashPendingTotal = roundMoney(
    Number(salesByPaymentMethod.tarjeta || 0)
    + Number(salesByPaymentMethod.cuenta || 0)
  );

  const metrics = {
    initialCash: storedInitialCash,
    salesToday: roundMoney(salesToday),
    profitToday: roundMoney(salesToday * params.profitRate),
    currentAmount: physicalCashAmount,
    paymentsTotal: roundMoney(paymentsToday),
    customerAccountPaymentsTotal: roundMoney(customerAccountPaymentsToday),
    customerAccountPaymentsCashTotal: roundMoney(customerAccountPaymentsByMethod.efectivo),
    customerAccountPaymentsCardTotal: roundMoney(customerAccountPaymentsByMethod.tarjeta),
    cashDepositsTotal: roundMoney(depositsToday),
    nonCashPendingTotal,
    outstandingDebtTotal: roundMoney(outstandingDebtTotal),
    profitRate: params.profitRate
  };

  const comparison = {
    today: roundMoney(salesToday),
    yesterday: roundMoney(salesYesterday),
    record: roundMoney(Math.max(bestDaySales, salesToday))
  };

  const ranking = aggregateRankingRows(rankingRows);

  return {
    date: params.dateLabel,
    metrics,
    salesByPaymentMethod,
    comparison,
    movements,
    ranking,
    ...buildShiftSummary(params.dateLabel, shiftRows, shiftPaymentTotalsRows, cashPaymentRows, customerAccountPaymentCashMatchRows, cashDepositRows)
  };
}

export async function getScannerTopSellingRanking(rawQuery) {
  const params = normalizeDashboardParams(rawQuery);
  const rankingRows = await listRankingBetween(params.dayStart, params.dayEnd, params.rankingLimit);

  return {
    date: params.dateLabel,
    ranking: aggregateRankingRows(rankingRows)
  };
}

export async function getScannerMonthlySummary(rawQuery) {
  const params = normalizeMonthlySummaryParams(rawQuery);
  const [salesRows, paymentRows, initialCashRows, weekOverrideRows] = await Promise.all([
    listDailySalesTotalsBetween(params.rangeStart, params.rangeEnd),
    listDailyPaymentTotalsBetween(params.rangeStart, params.rangeEnd),
    listDashboardInitialCashBetween(params.rangeStart.slice(0, 10), params.rangeEnd.slice(0, 10)),
    listMonthlyWeekOverridesBetween(params.rangeStart.slice(0, 7), params.currentMonthKey)
  ]);

  const weekOverridesMap = new Map();
  weekOverrideRows.forEach((row) => {
    weekOverridesMap.set(`${String(row.month_key || '').trim()}::${Number(row.week_number || 0)}`, row);
  });

  const daysMap = new Map();

  function ensureDay(dateLabel) {
    if (!daysMap.has(dateLabel)) {
      const [, month, day] = String(dateLabel || '').split('-').map((value) => Number(value));
      daysMap.set(dateLabel, {
        dateLabel,
        monthKey: String(dateLabel).slice(0, 7),
        day,
        month: month || 1,
        weekdayLabel: new Intl.DateTimeFormat('es-UY', {
          weekday: 'long',
          timeZone: 'UTC'
        }).format(new Date(`${dateLabel}T00:00:00.000Z`)),
        salesTotal: 0,
        salesByPaymentMethod: createEmptySalesByPaymentMethod(),
        paymentsTotal: 0,
        initialCash: 0
      });
    }

    return daysMap.get(dateLabel);
  }

  salesRows.forEach((row) => {
    const dateLabel = String(row.business_date || '').slice(0, 10);
    if (!dateLabel) {
      return;
    }
    const day = ensureDay(dateLabel);
    const rawMethod = String(row.sale_payment_method || '').trim().toLowerCase();
    const method = rawMethod === 'debito' || rawMethod === 'credito' ? 'tarjeta' : rawMethod;
    const total = roundMoney(row.total);
    day.salesTotal = roundMoney(day.salesTotal + total);
    if (Object.hasOwn(day.salesByPaymentMethod, method)) {
      day.salesByPaymentMethod[method] = roundMoney(day.salesByPaymentMethod[method] + total);
    }
  });

  paymentRows.forEach((row) => {
    const dateLabel = String(row.business_date || '').slice(0, 10);
    if (!dateLabel) {
      return;
    }
    ensureDay(dateLabel).paymentsTotal = roundMoney(row.total);
  });

  initialCashRows.forEach((row) => {
    const dateLabel = String(row.business_date || '').slice(0, 10);
    if (!dateLabel) {
      return;
    }
    ensureDay(dateLabel).initialCash = roundMoney(row.initial_cash);
  });

  const allowedMonthKeys = new Set();
  for (let index = 0; index < params.limitMonths; index += 1) {
    allowedMonthKeys.add(addMonthsToMonthKey(params.currentMonthKey, -index));
  }

  const monthKeys = Array.from(
    new Set([
      ...Array.from(daysMap.values()).map((item) => item.monthKey),
      ...weekOverrideRows.map((item) => String(item.month_key || '').trim())
    ])
  )
    .filter(Boolean)
    .filter((monthKey) => allowedMonthKeys.has(monthKey))
    .sort((left, right) => right.localeCompare(left));

  const months = monthKeys.map((monthKey) => {
    const monthDays = Array.from(daysMap.values()).filter((item) => item.monthKey === monthKey);
    const lastBusinessDate = monthDays.length
      ? monthDays
        .map((item) => item.dateLabel)
        .sort((left, right) => right.localeCompare(left))[0]
      : `${monthKey}-01`;

    const weeks = buildMonthlyWeeksFromDays(monthKey, daysMap, 0.3, weekOverridesMap);
    const salesTotal = weeks.reduce((acc, week) => acc + Number(week.salesTotal || 0), 0);
    const paymentsTotal = weeks.reduce((acc, week) => acc + Number(week.paymentsTotal || 0), 0);
    const initialCashTotal = weeks.reduce((acc, week) => acc + Number(week.initialCashTotal || 0), 0);

    return {
      monthKey,
      label: formatMonthLabel(monthKey),
      salesTotal: roundMoney(salesTotal),
      profitTotal: roundMoney(salesTotal * 0.3),
      paymentsTotal: roundMoney(paymentsTotal),
      initialCashTotal: roundMoney(initialCashTotal),
      currentAmount: roundMoney(initialCashTotal + salesTotal - paymentsTotal),
      weeks,
      weeksCount: weeks.length,
      lastBusinessDate
    };
  });

  const monthLabels = months.map((month) => month.monthKey);

  return {
    months,
    meta: {
      currentMonthKey: params.currentMonthKey,
      limitMonths: params.limitMonths,
      returnedMonths: monthLabels.length
    }
  };
}

export async function updateScannerMonthlyWeekOverride(rawPayload) {
  const normalized = normalizeMonthlyWeekOverridePayload(rawPayload);
  const updated = await upsertMonthlyWeekOverride(normalized);

  return {
    monthKey: String(updated?.month_key || normalized.monthKey).trim(),
    weekNumber: Number(updated?.week_number || normalized.weekNumber),
    salesTotal: roundMoney(updated?.sales_total ?? normalized.salesTotal),
    paymentsTotal: roundMoney(updated?.payments_total ?? normalized.paymentsTotal),
    note: String(updated?.note || normalized.note || '').trim(),
    updatedAt: updated?.updated_at ? toCanonicalIsoUtc(updated.updated_at) : new Date().toISOString()
  };
}

export async function getScannerShiftState(rawQuery = {}) {
  const params = normalizeDashboardParams(rawQuery);
  const [rows, paymentRows, cashPaymentRows, customerAccountPaymentCashMatchRows, cashDepositRows] = await Promise.all([
    listScannerShiftsByDate(params.dateLabel),
    listScannerShiftPaymentTotalsByDate(params.dateLabel),
    listCashPaymentsBetween(params.dayStart, params.dayEnd),
    listCustomerAccountPaymentsForCashMatchingBetween(params.dayStart, params.dayEnd),
    listCashDepositsBetween(params.dayStart, params.dayEnd)
  ]);
  return buildShiftSummary(params.dateLabel, rows, paymentRows, cashPaymentRows, customerAccountPaymentCashMatchRows, cashDepositRows);
}

export async function openScannerShiftForUser(rawPayload, authUser = {}) {
  const normalized = normalizeScannerShiftOpenPayload(rawPayload);
  const openedByUserId = Number(authUser?.id || 0) || null;
  const shift = await openScannerShift({
    business_date: normalized.dateLabel,
    shift_type: normalized.shiftType,
    opened_by_user_id: openedByUserId,
    opening_cash: normalized.openingCash
  });

  return shift;
}

export async function closeScannerShiftForUser(rawShiftId, authUser = {}) {
  const shiftId = Number(rawShiftId);
  if (!Number.isInteger(shiftId) || shiftId <= 0) {
    const error = new Error('shiftId invalido');
    error.statusCode = 400;
    throw error;
  }

  const closedByUserId = Number(authUser?.id || 0) || null;
  if (!closedByUserId) {
    const error = new Error('usuario autenticado invalido');
    error.statusCode = 401;
    throw error;
  }

  return closeScannerShift(shiftId, closedByUserId);
}

export async function resetScannerShiftsForUser(rawPayload = {}, authUser = {}) {
  const userRole = String(authUser?.role || '').trim().toLowerCase();
  if (userRole !== 'admin') {
    const error = new Error('No autorizado para esta accion');
    error.statusCode = 403;
    throw error;
  }

  const dateLabel = String(rawPayload?.date || '').trim() || getCurrentStoreDateLabel();
  const result = await resetScannerShiftsByDate(dateLabel);

  return {
    date: dateLabel,
    deletedCount: Number(result?.deletedCount || 0)
  };
}

export async function createUserStockRequest(rawPayload, authUser = {}) {
  const normalized = normalizeStockRequestPayload(rawPayload, authUser);
  const requestId = await createStockRequest(normalized);
  const rows = await listStockRequests({ status: null });
  const requests = toCanonicalStockRequests(rows);
  const created = requests.find((item) => item.requestId === requestId);

  if (!created) {
    const error = new Error('No se pudo recuperar el pedido creado');
    error.statusCode = 500;
    throw error;
  }

  return created;
}

export async function getUserStockRequests(authUser = {}) {
  const userRole = String(authUser?.role || '').trim().toLowerCase();
  const userId = Number(authUser?.id || 0);

  if (!userId) {
    const error = new Error('usuario autenticado invalido');
    error.statusCode = 401;
    throw error;
  }

  const rows = await listStockRequests({
    requestedByUserId: userRole === 'admin' ? null : userId,
    status: 'pending'
  });

  return toCanonicalStockRequests(rows);
}

export async function updateUserStockRequest(rawRequestId, rawPayload, authUser = {}) {
  const normalized = normalizeStockRequestUpdatePayload(rawRequestId, rawPayload);
  const userId = Number(authUser?.id || 0);
  const userRole = String(authUser?.role || '').trim().toLowerCase();

  if (!userId) {
    const error = new Error('usuario autenticado invalido');
    error.statusCode = 401;
    throw error;
  }

  const request = await findStockRequestById(normalized.request_id);
  if (!request) {
    const error = new Error('Pedido de stock no encontrado');
    error.statusCode = 404;
    throw error;
  }

  if (String(request.status || '').trim().toLowerCase() !== 'pending') {
    const error = new Error('El pedido ya fue cerrado');
    error.statusCode = 409;
    throw error;
  }

  if (userRole !== 'admin' && Number(request.requested_by_user_id || 0) !== userId) {
    const error = new Error('No autorizado para editar este pedido');
    error.statusCode = 403;
    throw error;
  }

  await updateStockRequest(normalized);

  const rows = await listStockRequests({ status: null });
  const requests = toCanonicalStockRequests(rows);
  const updated = requests.find((item) => item.requestId === normalized.request_id);

  if (!updated) {
    const error = new Error('No se pudo recuperar el pedido actualizado');
    error.statusCode = 500;
    throw error;
  }

  return updated;
}

export async function resolveUserStockRequest(rawRequestId, authUser = {}) {
  const requestId = Number(rawRequestId);
  const userId = Number(authUser?.id || 0);
  const userRole = String(authUser?.role || '').trim().toLowerCase();

  if (!Number.isInteger(requestId) || requestId <= 0) {
    const error = new Error('requestId invalido');
    error.statusCode = 400;
    throw error;
  }

  if (!userId) {
    const error = new Error('usuario autenticado invalido');
    error.statusCode = 401;
    throw error;
  }

  const request = await findStockRequestById(requestId);
  if (!request) {
    const error = new Error('Pedido de stock no encontrado');
    error.statusCode = 404;
    throw error;
  }

  if (String(request.status || '').trim().toLowerCase() !== 'pending') {
    const error = new Error('El pedido ya fue cerrado');
    error.statusCode = 409;
    throw error;
  }

  if (userRole !== 'admin' && Number(request.requested_by_user_id || 0) !== userId) {
    const error = new Error('No autorizado para cerrar este pedido');
    error.statusCode = 403;
    throw error;
  }

  await markStockRequestResolved(requestId, userId);

  return {
    ok: true,
    requestId
  };
}

export async function registerScannerDiagnosticEvent(rawPayload, authUser = {}) {
  const eventType = sanitizeShortText(rawPayload?.eventType, {
    fallback: 'scanner.unknown',
    max: 80
  });
  const message = sanitizeShortText(rawPayload?.message, {
    fallback: 'Evento diagnostico sin mensaje',
    max: 255
  });
  const severity = normalizeDiagnosticSeverity(rawPayload?.severity);
  const sourceApp = sanitizeShortText(rawPayload?.sourceApp, {
    fallback: 'frontend',
    max: 40
  });
  const sourceLabel = sanitizeShortText(rawPayload?.sourceLabel, {
    fallback: null,
    max: 120
  });
  const terminalId = sanitizeShortText(rawPayload?.terminalId, {
    fallback: null,
    max: 80
  });
  const contextJson = parseDiagnosticContext(rawPayload?.context);
  const userId = Number(authUser?.id || 0) > 0 ? Number(authUser.id) : null;
  const usernameSnapshot = sanitizeShortText(authUser?.username, {
    fallback: null,
    max: 80
  });
  const roleSnapshot = sanitizeShortText(authUser?.role, {
    fallback: null,
    max: 20
  });

  const eventId = await createScannerDiagnosticEvent({
    event_type: eventType,
    severity,
    message,
    user_id: userId,
    username_snapshot: usernameSnapshot,
    role_snapshot: roleSnapshot,
    source_app: sourceApp,
    source_label: sourceLabel,
    terminal_id: terminalId,
    context_json: contextJson
  });

  return {
    id: eventId,
    eventType,
    severity,
    message,
    sourceApp,
    sourceLabel,
    terminalId,
    context: rawPayload?.context && typeof rawPayload.context === 'object' ? rawPayload.context : null,
    createdAt: new Date().toISOString(),
    user: {
      id: userId,
      username: usernameSnapshot,
      role: roleSnapshot
    }
  };
}

export async function getScannerDiagnosticEvents(rawLimit) {
  const limit = normalizeDiagnosticLimit(rawLimit);
  const rows = await listScannerDiagnosticEvents(limit);

  return rows.map((row) => {
    let parsedContext = null;
    if (row?.context_json) {
      try {
        parsedContext = JSON.parse(row.context_json);
      } catch (_error) {
        parsedContext = null;
      }
    }

    return {
      id: Number(row.id || 0),
      eventType: String(row.event_type || '').trim(),
      severity: normalizeDiagnosticSeverity(row.severity),
      message: String(row.message || '').trim(),
      sourceApp: String(row.source_app || '').trim() || 'frontend',
      sourceLabel: String(row.source_label || '').trim() || '',
      terminalId: String(row.terminal_id || '').trim() || '',
      createdAt: toCanonicalIsoUtc(row.created_at),
      context: parsedContext,
      user: {
        id: row.user_id ? Number(row.user_id) : null,
        username: String(row.username_snapshot || '').trim() || '',
        role: String(row.role_snapshot || '').trim() || ''
      }
    };
  });
}

// Caja 2 ahora arma una venta completa (igual que Caja 1: cliente, medio de
// pago, puntos) y la manda a aprobar en vez de cobrarla directamente - por
// eso reusa la misma validacion que una venta real (normalizeSalePayload),
// solo que no hace falta turno abierto todavia (eso se exige recien al
// aprobar, que es cuando se crea la venta de verdad).
export async function createScannerCartTransfer(rawPayload, authUser = {}) {
  const normalized = normalizeSalePayload(rawPayload);
  const createdByUserId = Number(authUser?.id) || null;
  // Solo para reimprimir el ticket con el vuelto correcto cuando se aprueba -
  // no afecta nada contable, por eso no pasa por normalizeSalePayload.
  const parsedChangeDue = Number(rawPayload?.changeDue);
  const changeDue = Number.isFinite(parsedChangeDue) && parsedChangeDue >= 0 ? parsedChangeDue : null;
  const parsedCashReceived = Number(rawPayload?.cashReceived);
  const cashReceived = Number.isFinite(parsedCashReceived) && parsedCashReceived >= 0 ? parsedCashReceived : null;

  const transferId = await createCartTransfer({
    items: normalized.items,
    totalAmount: normalized.total_amount,
    paymentMethod: normalized.sale_payment_method,
    customerId: normalized.customer_id,
    pointsUsed: normalized.points_used,
    changeDue,
    cashReceived,
    createdByUserId
  });

  return {
    id: transferId,
    items: normalized.items,
    totalAmount: normalized.total_amount,
    paymentMethod: normalized.sale_payment_method
  };
}

export async function listPendingScannerCartTransfers() {
  return listPendingCartTransfers();
}

export async function listScannerCartTransfersHistory() {
  return listCartTransfersHistory();
}

function normalizeTransferId(rawTransferId) {
  const transferId = Number(rawTransferId);
  if (!Number.isInteger(transferId) || transferId <= 0) {
    const error = new Error('transferId invalido');
    error.statusCode = 400;
    throw error;
  }
  return transferId;
}

// Aprobar (o reaprobar un rechazo por error) crea la venta de verdad, igual
// que si Caja 1 la hubiera cobrado ella misma: mismo turno, misma validacion
// de cliente/cuenta corriente que registerScannerSale.
export async function approveScannerCartTransfer(rawTransferId, authUser = {}) {
  const transferId = normalizeTransferId(rawTransferId);
  const approvedByUserId = Number(authUser?.id) || null;

  const transfer = await findCartTransferById(transferId);
  if (!transfer || transfer.status === 'accepted') {
    const error = new Error('La transferencia ya no esta disponible para aprobar (ya fue aprobada o no existe)');
    error.statusCode = 409;
    throw error;
  }

  // Se valida turno/cliente ANTES de reclamar la transferencia: si algo de
  // esto falla no se toca el estado de la transferencia, y sigue pudiendose
  // reintentar tal cual (pending o rejected, segun estaba).
  const businessDate = getCurrentStoreDateLabel();
  const activeShift = await findOpenScannerShiftByDate(businessDate);

  if (!activeShift) {
    const error = new Error('Abrir turno antes de aprobar');
    error.statusCode = 409;
    error.code = 'SHIFT_CLOSED';
    throw error;
  }

  if (transfer.customerId) {
    const customer = await findCustomerById(transfer.customerId);
    if (!customer || !Number(customer.is_active || 0)) {
      const error = new Error('Cliente no encontrado o inactivo');
      error.statusCode = 400;
      throw error;
    }
    if (transfer.paymentMethod === 'cuenta' && !Number(customer.allows_account_sales || 0)) {
      const error = new Error('Este cliente no tiene habilitada la cuenta corriente');
      error.statusCode = 400;
      throw error;
    }
  }

  // Recien aca se "reclama": si dos aprobaciones llegan casi juntas, solo una
  // gana esta carrera y la otra corta aca con 409 sin crear una venta doble.
  const claimed = await claimCartTransferForApproval(transferId, approvedByUserId);
  if (!claimed) {
    const error = new Error('La transferencia ya no esta disponible para aprobar (ya fue aprobada o no existe)');
    error.statusCode = 409;
    throw error;
  }

  const itemsCount = transfer.items.reduce((acc, item) => acc + Number(item.quantity || 0), 0);
  const pointsEarned = transfer.customerId
    ? Math.round((transfer.totalAmount - transfer.pointsUsed) / 100)
    : 0;

  const salePayload = {
    external_id: `caja2-transfer-${transfer.id}`,
    user_id: approvedByUserId,
    sale_payment_method: transfer.paymentMethod,
    customer_id: transfer.customerId,
    notes: null,
    items_count: itemsCount,
    total_amount: transfer.totalAmount,
    points_used: transfer.pointsUsed,
    points_earned: pointsEarned,
    items: transfer.items,
    shift_id: activeShift.id
  };

  let sale;
  try {
    sale = await createSaleTicket(salePayload);
  } catch (error) {
    // No pudo crearse la venta pese a haber reclamado la transferencia (caso
    // raro): la devolvemos a su estado anterior para que se pueda reintentar,
    // en vez de dejarla "aprobada" sin ninguna venta real detras.
    await revertCartTransferApproval(transferId, transfer.status);
    if (error?.code === 'ER_DUP_ENTRY') {
      const duplicateError = new Error('Esta transferencia ya fue aprobada antes');
      duplicateError.statusCode = 409;
      throw duplicateError;
    }
    throw error;
  }

  await setCartTransferSaleId(transferId, sale.id);

  // Se devuelve todo lo necesario para que Caja 1 imprima el ticket y abra
  // el cajon (si corresponde) apenas se aprueba, igual que si hubiera
  // cobrado ella misma.
  return {
    id: transferId,
    saleId: sale.id,
    items: transfer.items,
    totalAmount: transfer.totalAmount,
    paymentMethod: transfer.paymentMethod,
    customerId: transfer.customerId,
    pointsUsed: transfer.pointsUsed,
    pointsEarned,
    changeDue: transfer.changeDue,
    cashReceived: transfer.cashReceived,
    createdAt: sale.created_at
  };
}

export async function rejectScannerCartTransfer(rawTransferId, authUser = {}) {
  const transferId = normalizeTransferId(rawTransferId);
  const rejectedByUserId = Number(authUser?.id) || null;

  const rejected = await rejectCartTransfer(transferId, rejectedByUserId);
  if (!rejected) {
    const error = new Error('La transferencia ya no esta pendiente (ya fue aprobada o rechazada)');
    error.statusCode = 409;
    throw error;
  }

  return { id: transferId };
}
