import { dispensableLots, inventoryErrorMessage, suggestedLot, type InventoryLot } from './inventory.resource';

const lot = (name: string, quantity: number, expiration_date: string | null): InventoryLot => ({
  id: name.length,
  name,
  quantity,
  expiration_date,
  product_id: 1,
  product_name: 'RUTF',
  default_code: 'RUTF',
});

const today = new Date('2026-12-08T10:00:00');

describe('dispensableLots', () => {
  it('drops empty and expired lots and orders the rest by soonest expiry, undated last', () => {
    const lots = [
      lot('UNDATED', 5, null),
      lot('LATE', 5, '2027-06-01'),
      lot('EMPTY', 0, '2027-01-01'),
      lot('EXPIRED', 5, '2026-12-07'),
      lot('TODAY', 5, '2026-12-08'),
      lot('SOON', 5, '2027-01-01'),
    ];
    expect(dispensableLots(lots, today).map((l) => l.name)).toEqual(['TODAY', 'SOON', 'LATE', 'UNDATED']);
  });
});

describe('suggestedLot', () => {
  it('suggests the first lot, in the order given, that holds the whole quantity', () => {
    const lots = [lot('A', 2, '2027-01-01'), lot('B', 10, '2027-02-01'), lot('C', 20, '2027-03-01')];
    expect(suggestedLot(lots, 2)?.name).toBe('A');
    expect(suggestedLot(lots, 5)?.name).toBe('B');
    expect(suggestedLot(lots, 50)).toBeUndefined();
  });
});

describe('inventoryErrorMessage', () => {
  it("uses the ETL's error text, then the error message", () => {
    expect(inventoryErrorMessage({ responseBody: { error: 'No product found for external ID "x".' } })).toBe(
      'No product found for external ID "x".',
    );
    expect(inventoryErrorMessage(new Error('Network down'))).toBe('Network down');
  });
});
