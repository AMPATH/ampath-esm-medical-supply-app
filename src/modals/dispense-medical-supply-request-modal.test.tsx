import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useConfig, useSession } from '@openmrs/esm-framework';
import { useCommodity } from '../commodity';
import { createDispense } from '../resources/commodity-dispense.resource';
import { useCommodityBatches, type InventoryLot } from '../resources/inventory.resource';
import { type Order } from '../types';
import DispenseMedicalSupplyRequestModal from './dispense-medical-supply-request-modal.component';

jest.mock('../resources/commodity-dispense.resource', () => ({
  ...jest.requireActual('../resources/commodity-dispense.resource'),
  useInvalidateOrderDispenses: () => jest.fn(),
  createDispense: jest.fn(() => Promise.resolve({})),
}));

jest.mock('../resources/inventory.resource', () => ({
  ...jest.requireActual('../resources/inventory.resource'),
  useCommodityBatches: jest.fn(),
}));

jest.mock('../commodity', () => ({
  ...jest.requireActual('../commodity'),
  useCommodity: jest.fn(),
}));

const mockUseCommodityBatches = jest.mocked(useCommodityBatches);

const order = {
  uuid: 'order-1',
  orderNumber: 'ORD-1',
  display: 'RUTF',
  quantity: 4,
  quantityUnits: { uuid: 'sachets', display: 'SACHETS' },
  concept: { uuid: 'rutf-concept' },
  dateActivated: '2026-12-08T08:00:00.000+0300',
  patient: { uuid: 'patient-1' },
} as unknown as Order;

// Carbon's NumberInput measures itself; jsdom has no ResizeObserver.
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let nextLotId = 1;
const lot = (name: string, quantity: number, expiration_date: string): InventoryLot => ({
  id: nextLotId++,
  name,
  quantity,
  expiration_date,
  product_id: 1,
  product_name: 'RUTF',
  default_code: 'RUTF',
});

function givenLots(lots: Array<InventoryLot>, extra: Partial<ReturnType<typeof useCommodityBatches>> = {}) {
  mockUseCommodityBatches.mockReturnValue({ lots, batches: undefined, error: undefined, isLoading: false, ...extra });
}

function givenCommodity(stockTracked: boolean) {
  jest.mocked(useCommodity).mockReturnValue({
    key: 'nutrition',
    title: 'Nutrition',
    orderTypeUuid: 'nutrition-type',
    billableServiceTypeUuid: 'service-type',
    servicePointName: 'NUTRITION',
    stockTracked,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useConfig).mockReturnValue({ undispensedReasonConceptUuid: '' });
  jest.mocked(useSession).mockReturnValue({
    currentProvider: { uuid: 'provider-1' },
    sessionLocation: { uuid: 'location-1' },
  } as unknown as ReturnType<typeof useSession>);
  givenCommodity(true);
});

describe('DispenseMedicalSupplyRequestModal', () => {
  it('suggests the first-expiring lot that holds the quantity and saves it with the dispense', async () => {
    givenLots([lot('SMALL', 2, '2027-01-01'), lot('LOT-B', 10, '2027-02-01'), lot('LOT-C', 10, '2027-03-01')]);
    const launchBillWorkspace = jest.fn();
    render(
      <DispenseMedicalSupplyRequestModal
        order={order}
        closeModal={jest.fn()}
        launchBillWorkspace={launchBillWorkspace}
      />,
    );

    expect(mockUseCommodityBatches).toHaveBeenCalledWith('rutf-concept', 'location-1');
    expect(screen.getByRole('combobox', { name: 'Batch' })).toHaveValue('LOT-B');

    await userEvent.click(screen.getByRole('button', { name: 'Dispense and bill' }));

    await waitFor(() =>
      expect(createDispense).toHaveBeenCalledWith(
        expect.objectContaining({ order: 'order-1', status: 'PENDING', quantity: 4, batchNumber: 'LOT-B' }),
      ),
    );
    expect(launchBillWorkspace).toHaveBeenCalledWith(4, 'LOT-B');
  });

  it('saves the batch the dispenser picks', async () => {
    givenLots([lot('LOT-B', 10, '2027-02-01'), lot('LOT-C', 10, '2027-03-01')]);
    render(<DispenseMedicalSupplyRequestModal order={order} closeModal={jest.fn()} />);

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Batch' }), 'LOT-C');
    await userEvent.click(screen.getByRole('button', { name: 'Dispense and bill' }));

    await waitFor(() => expect(createDispense).toHaveBeenCalledWith(expect.objectContaining({ batchNumber: 'LOT-C' })));
  });

  it('blocks dispensing from a lot smaller than the quantity', async () => {
    givenLots([lot('SMALL', 2, '2027-01-01')]);
    render(<DispenseMedicalSupplyRequestModal order={order} closeModal={jest.fn()} />);

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Batch' }), 'SMALL');

    // The test i18n mock returns the untranslated template.
    expect(screen.getByText('This batch has only {{available}} {{units}} in stock')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dispense and bill' })).toBeDisabled();
  });

  it('blocks dispensing when Odoo has no stock or cannot be reached', () => {
    givenLots([lot('EXPIRED', 10, '2020-01-01')]);
    const { rerender } = render(<DispenseMedicalSupplyRequestModal order={order} closeModal={jest.fn()} />);
    expect(screen.getByText('No batch in stock')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dispense and bill' })).toBeDisabled();

    givenLots([], { error: { responseBody: { error: 'No product found for external ID "rutf-concept".' } } });
    rerender(<DispenseMedicalSupplyRequestModal order={order} closeModal={jest.fn()} />);
    expect(screen.getByText('No product found for external ID "rutf-concept".')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dispense and bill' })).toBeDisabled();
  });

  it('dispenses without a batch for a commodity that is not stock-tracked', async () => {
    givenCommodity(false);
    givenLots([]);
    render(<DispenseMedicalSupplyRequestModal order={order} closeModal={jest.fn()} />);

    expect(mockUseCommodityBatches).toHaveBeenCalledWith(undefined, 'location-1');
    expect(screen.queryByRole('combobox', { name: 'Batch' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Dispense and bill' }));

    await waitFor(() =>
      expect(createDispense).toHaveBeenCalledWith(expect.objectContaining({ batchNumber: undefined })),
    );
  });
});
