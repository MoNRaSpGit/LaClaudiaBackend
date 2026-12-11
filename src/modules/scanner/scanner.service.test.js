import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./scanner.repository.js', async () => {
  const actual = await vi.importActual('./scanner.repository.js');

  return {
    ...actual,
    closeScannerShift: vi.fn(),
    findScannerShiftById: vi.fn(),
    createCartTransfer: vi.fn(),
    findCartTransferById: vi.fn(),
    claimCartTransferForApproval: vi.fn(),
    revertCartTransferApproval: vi.fn(),
    setCartTransferSaleId: vi.fn(),
    rejectCartTransfer: vi.fn(),
    findOpenScannerShiftByDate: vi.fn(),
    findCustomerById: vi.fn(),
    createSaleTicket: vi.fn()
  };
});

import {
  closeScannerShift as closeScannerShiftRepo,
  findScannerShiftById,
  createCartTransfer,
  findCartTransferById,
  claimCartTransferForApproval,
  revertCartTransferApproval,
  setCartTransferSaleId,
  rejectCartTransfer,
  findOpenScannerShiftByDate,
  findCustomerById,
  createSaleTicket
} from './scanner.repository.js';
import {
  buildShiftSummary,
  closeScannerShiftForUser,
  createScannerCartTransfer,
  approveScannerCartTransfer,
  rejectScannerCartTransfer
} from './scanner.service.js';

describe('buildShiftSummary - cobros de cuenta en efectivo dentro de la caja del turno', () => {
  function openShiftRow(overrides = {}) {
    return {
      id: 501,
      business_date: '2026-04-30',
      shift_type: 'manana',
      status: 'open',
      opened_by_user_id: 1,
      closed_by_user_id: null,
      opened_at: '2026-04-30 10:00:00',
      opening_cash: 1000,
      closed_at: null,
      sales_total: 0,
      sales_count: 0,
      ...overrides
    };
  }

  it('suma un cobro de cuenta en efectivo al monto actual del turno en el que se cobro', () => {
    // Un dia despues de abierto el turno: dentro de la ventana sin importar
    // el offset de zona horaria local del proceso que corre el test.
    const summary = buildShiftSummary(
      '2026-04-30',
      [openShiftRow()],
      [],
      [],
      [{ payment_method: 'efectivo', amount: 1000, created_at: '2026-05-01 11:00:00' }]
    );

    const shift = summary.shifts.find((item) => item.shiftType === 'manana');
    expect(shift.cashCustomerAccountPaymentsTotal).toBe(1000);
    // openingCash (1000) + cashSalesTotal (0) + cobros de cuenta en efectivo (1000)
    expect(shift.cashExpectedTotal).toBe(2000);
    expect(shift.cashCurrentTotal).toBe(2000);
  });

  it('no cuenta un cobro de cuenta pagado con tarjeta como efectivo en caja', () => {
    const summary = buildShiftSummary(
      '2026-04-30',
      [openShiftRow()],
      [],
      [],
      [{ payment_method: 'tarjeta', amount: 500, created_at: '2026-05-01 11:00:00' }]
    );

    const shift = summary.shifts.find((item) => item.shiftType === 'manana');
    expect(shift.cashCustomerAccountPaymentsTotal).toBe(0);
    expect(shift.cashCurrentTotal).toBe(1000);
  });

  it('ignora un cobro de cuenta que ocurrio fuera de la ventana del turno (antes de abrirlo)', () => {
    // Un dia entero antes: evita falsos positivos/negativos por el offset de
    // zona horaria local del proceso que corre el test.
    const summary = buildShiftSummary(
      '2026-04-30',
      [openShiftRow()],
      [],
      [],
      [{ payment_method: 'efectivo', amount: 1000, created_at: '2026-04-29 09:00:00' }]
    );

    const shift = summary.shifts.find((item) => item.shiftType === 'manana');
    expect(shift.cashCustomerAccountPaymentsTotal).toBe(0);
    expect(shift.cashCurrentTotal).toBe(1000);
  });
});

describe('buildShiftSummary - ingresos manuales de caja dentro del turno', () => {
  function openShiftRow(overrides = {}) {
    return {
      id: 501,
      business_date: '2026-04-30',
      shift_type: 'manana',
      status: 'open',
      opened_by_user_id: 1,
      closed_by_user_id: null,
      opened_at: '2026-04-30 10:00:00',
      opening_cash: 1000,
      closed_at: null,
      sales_total: 0,
      sales_count: 0,
      ...overrides
    };
  }

  it('suma un ingreso manual de caja al monto actual del turno en el que se cargo', () => {
    const summary = buildShiftSummary(
      '2026-04-30',
      [openShiftRow()],
      [],
      [],
      [],
      [{ amount: 200, created_at: '2026-05-01 11:00:00' }]
    );

    const shift = summary.shifts.find((item) => item.shiftType === 'manana');
    expect(shift.cashDepositsTotal).toBe(200);
    // openingCash (1000) + cashSalesTotal (0) + cobros de cuenta (0) + ingreso (200)
    expect(shift.cashExpectedTotal).toBe(1200);
    expect(shift.cashCurrentTotal).toBe(1200);
  });

  it('ignora un ingreso que ocurrio fuera de la ventana del turno (antes de abrirlo)', () => {
    const summary = buildShiftSummary(
      '2026-04-30',
      [openShiftRow()],
      [],
      [],
      [],
      [{ amount: 200, created_at: '2026-04-29 09:00:00' }]
    );

    const shift = summary.shifts.find((item) => item.shiftType === 'manana');
    expect(shift.cashDepositsTotal).toBe(0);
    expect(shift.cashCurrentTotal).toBe(1000);
  });

  it('combina ingreso manual + cobro de cuenta en efectivo en el mismo turno', () => {
    const summary = buildShiftSummary(
      '2026-04-30',
      [openShiftRow()],
      [],
      [],
      [{ payment_method: 'efectivo', amount: 300, created_at: '2026-05-01 10:00:00' }],
      [{ amount: 200, created_at: '2026-05-01 11:00:00' }]
    );

    const shift = summary.shifts.find((item) => item.shiftType === 'manana');
    expect(shift.cashCustomerAccountPaymentsTotal).toBe(300);
    expect(shift.cashDepositsTotal).toBe(200);
    // 1000 + 0 + 300 + 200
    expect(shift.cashExpectedTotal).toBe(1500);
    expect(shift.cashCurrentTotal).toBe(1500);
  });
});

describe('closeScannerShiftForUser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('allows any authenticated operario to close an open shift', async () => {
    closeScannerShiftRepo.mockResolvedValue({
      id: 88,
      status: 'closed'
    });

    const result = await closeScannerShiftForUser('88', {
      id: 14,
      role: 'operario'
    });

    expect(findScannerShiftById).not.toHaveBeenCalled();
    expect(closeScannerShiftRepo).toHaveBeenCalledWith(88, 14);
    expect(result).toEqual({
      id: 88,
      status: 'closed'
    });
  });

  it('rejects invalid authenticated users', async () => {
    await expect(closeScannerShiftForUser('88', { role: 'operario' })).rejects.toMatchObject({
      message: 'usuario autenticado invalido',
      statusCode: 401
    });
  });
});

describe('createScannerCartTransfer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('normaliza la venta completa (igual que una venta real) y la guarda como pending', async () => {
    createCartTransfer.mockResolvedValue(77);

    const result = await createScannerCartTransfer({
      paymentMethod: 'efectivo',
      items: [{ nombre: 'Yerba', precio_venta: 100, quantity: 2 }]
    }, { id: 9 });

    expect(createCartTransfer).toHaveBeenCalledWith({
      items: [{
        product_id: null,
        is_manual: 0,
        product_name: 'Yerba',
        unit_price: 100,
        quantity: 2,
        line_total: 200,
        thumbnail_url: null
      }],
      totalAmount: 200,
      paymentMethod: 'efectivo',
      customerId: null,
      pointsUsed: 0,
      changeDue: null,
      cashReceived: null,
      createdByUserId: 9
    });
    expect(result).toEqual({ id: 77, items: expect.any(Array), totalAmount: 200, paymentMethod: 'efectivo' });
  });

  it('guarda el vuelto (changeDue) cuando viene en el payload, para reimprimir el ticket al aprobar', async () => {
    createCartTransfer.mockResolvedValue(78);

    await createScannerCartTransfer({
      paymentMethod: 'efectivo',
      items: [{ nombre: 'Yerba', precio_venta: 100, quantity: 2 }],
      changeDue: 50
    }, { id: 9 });

    expect(createCartTransfer).toHaveBeenCalledWith(expect.objectContaining({ changeDue: 50 }));
  });

  it('ignora un changeDue invalido (negativo o no numerico) y guarda null', async () => {
    createCartTransfer.mockResolvedValue(79);

    await createScannerCartTransfer({
      paymentMethod: 'tarjeta',
      items: [{ nombre: 'Yerba', precio_venta: 100, quantity: 2 }],
      changeDue: -10
    }, { id: 9 });

    expect(createCartTransfer).toHaveBeenCalledWith(expect.objectContaining({ changeDue: null }));
  });

  it('guarda cuanto puso el cliente (cashReceived) junto con el vuelto', async () => {
    createCartTransfer.mockResolvedValue(80);

    await createScannerCartTransfer({
      paymentMethod: 'efectivo',
      items: [{ nombre: 'Yerba', precio_venta: 300, quantity: 1 }],
      cashReceived: 1000,
      changeDue: 700
    }, { id: 9 });

    expect(createCartTransfer).toHaveBeenCalledWith(expect.objectContaining({ cashReceived: 1000, changeDue: 700 }));
  });

  it('ignora un cashReceived invalido y guarda null', async () => {
    createCartTransfer.mockResolvedValue(81);

    await createScannerCartTransfer({
      paymentMethod: 'tarjeta',
      items: [{ nombre: 'Yerba', precio_venta: 100, quantity: 2 }],
      cashReceived: -5
    }, { id: 9 });

    expect(createCartTransfer).toHaveBeenCalledWith(expect.objectContaining({ cashReceived: null }));
  });
});

describe('approveScannerCartTransfer', () => {
  function pendingTransfer(overrides = {}) {
    return {
      id: 5,
      items: [{ product_id: null, is_manual: 0, product_name: 'Yerba', unit_price: 100, quantity: 2, line_total: 200 }],
      totalAmount: 200,
      paymentMethod: 'efectivo',
      customerId: null,
      pointsUsed: 0,
      changeDue: 20,
      cashReceived: 220,
      status: 'pending',
      ...overrides
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('aprueba, crea la venta con el turno activo y linkea el sale_id', async () => {
    findCartTransferById.mockResolvedValue(pendingTransfer());
    findOpenScannerShiftByDate.mockResolvedValue({ id: 501 });
    claimCartTransferForApproval.mockResolvedValue(true);
    createSaleTicket.mockResolvedValue({ id: 900 });

    const result = await approveScannerCartTransfer(5, { id: 14 });

    expect(claimCartTransferForApproval).toHaveBeenCalledWith(5, 14);
    expect(createSaleTicket).toHaveBeenCalledWith(expect.objectContaining({
      external_id: 'caja2-transfer-5',
      user_id: 14,
      shift_id: 501,
      total_amount: 200
    }));
    expect(setCartTransferSaleId).toHaveBeenCalledWith(5, 900);
    expect(result).toMatchObject({ id: 5, saleId: 900, totalAmount: 200, paymentMethod: 'efectivo', changeDue: 20, cashReceived: 220 });
  });

  it('reaprueba una transferencia rechazada (mismo flujo que aprobar)', async () => {
    findCartTransferById.mockResolvedValue(pendingTransfer({ status: 'rejected' }));
    findOpenScannerShiftByDate.mockResolvedValue({ id: 501 });
    claimCartTransferForApproval.mockResolvedValue(true);
    createSaleTicket.mockResolvedValue({ id: 901 });

    const result = await approveScannerCartTransfer(5, { id: 14 });

    expect(result).toMatchObject({ id: 5, saleId: 901 });
  });

  it('rechaza aprobar una transferencia ya aceptada, sin tocar turno ni cliente', async () => {
    findCartTransferById.mockResolvedValue(pendingTransfer({ status: 'accepted' }));

    await expect(approveScannerCartTransfer(5, { id: 14 })).rejects.toMatchObject({ statusCode: 409 });
    expect(findOpenScannerShiftByDate).not.toHaveBeenCalled();
    expect(claimCartTransferForApproval).not.toHaveBeenCalled();
  });

  it('no deja aprobar sin turno abierto, y no reclama la transferencia (queda intacta para reintentar)', async () => {
    findCartTransferById.mockResolvedValue(pendingTransfer());
    findOpenScannerShiftByDate.mockResolvedValue(null);

    await expect(approveScannerCartTransfer(5, { id: 14 })).rejects.toMatchObject({
      message: 'Abrir turno antes de aprobar',
      statusCode: 409
    });
    expect(claimCartTransferForApproval).not.toHaveBeenCalled();
    expect(createSaleTicket).not.toHaveBeenCalled();
  });

  it('valida que el cliente siga activo y habilitado para cuenta corriente', async () => {
    findCartTransferById.mockResolvedValue(pendingTransfer({ customerId: 3, paymentMethod: 'cuenta' }));
    findOpenScannerShiftByDate.mockResolvedValue({ id: 501 });
    findCustomerById.mockResolvedValue({ id: 3, is_active: 1, allows_account_sales: 0 });

    await expect(approveScannerCartTransfer(5, { id: 14 })).rejects.toMatchObject({
      message: 'Este cliente no tiene habilitada la cuenta corriente',
      statusCode: 400
    });
    expect(claimCartTransferForApproval).not.toHaveBeenCalled();
  });

  it('si dos aprobaciones casi simultaneas compiten, la que pierde la carrera corta con 409 sin crear venta', async () => {
    findCartTransferById.mockResolvedValue(pendingTransfer());
    findOpenScannerShiftByDate.mockResolvedValue({ id: 501 });
    claimCartTransferForApproval.mockResolvedValue(false);

    await expect(approveScannerCartTransfer(5, { id: 14 })).rejects.toMatchObject({ statusCode: 409 });
    expect(createSaleTicket).not.toHaveBeenCalled();
  });

  it('si createSaleTicket falla despues de reclamar, revierte la transferencia a su estado anterior', async () => {
    findCartTransferById.mockResolvedValue(pendingTransfer({ status: 'rejected' }));
    findOpenScannerShiftByDate.mockResolvedValue({ id: 501 });
    claimCartTransferForApproval.mockResolvedValue(true);
    createSaleTicket.mockRejectedValue(new Error('db explotada'));

    await expect(approveScannerCartTransfer(5, { id: 14 })).rejects.toThrow('db explotada');
    expect(revertCartTransferApproval).toHaveBeenCalledWith(5, 'rejected');
  });
});

describe('rejectScannerCartTransfer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rechaza una transferencia pendiente', async () => {
    rejectCartTransfer.mockResolvedValue(true);

    const result = await rejectScannerCartTransfer(5, { id: 14 });

    expect(rejectCartTransfer).toHaveBeenCalledWith(5, 14);
    expect(result).toEqual({ id: 5 });
  });

  it('no deja rechazar una que ya no esta pendiente', async () => {
    rejectCartTransfer.mockResolvedValue(false);

    await expect(rejectScannerCartTransfer(5, { id: 14 })).rejects.toMatchObject({ statusCode: 409 });
  });
});
