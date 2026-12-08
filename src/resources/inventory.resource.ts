import { openmrsFetch, useConfig } from '@openmrs/esm-framework';
import dayjs from 'dayjs';
import useSWR from 'swr';

/** An Odoo stock lot of a product at the session location's warehouse. */
export interface InventoryLot {
  id: number;
  name: string;
  quantity: number;
  expiration_date: string | null;
  product_id: number;
  product_name: string;
  default_code: string;
}

export interface InventoryBatches {
  product_id: number;
  product_name: string;
  warehouse: { id: number; name: string };
  uom: { id: number; name: string };
  lots: Array<InventoryLot>;
}

/**
 * The Odoo lots of a commodity at a location, through the ETL proxy the DHA bill form also uses.
 * Commodities are identified by their order concept: Odoo resolves the uuid through its init.<uuid>
 * external ID, the same way it resolves drug uuids.
 */
export function useCommodityBatches(conceptUuid: string | undefined, locationUuid: string | undefined) {
  const { etlBaseUrl } = useConfig<{ etlBaseUrl: string }>({ externalModuleName: '@ampath/esm-dha-workflow-app' });
  const url =
    conceptUuid && locationUuid
      ? `${etlBaseUrl}/odoo/inventory/batches?openmrs_drug_uuid=${conceptUuid}&company_external_id=${locationUuid}`
      : null;
  const { data, error, isLoading } = useSWR<{ data: InventoryBatches }>(url, openmrsFetch);
  return { batches: data?.data, lots: data?.data?.lots ?? [], error, isLoading };
}

/** Lots that can be dispensed from on a date: in stock and not expired, soonest expiry first (FEFO). */
export function dispensableLots(lots: Array<InventoryLot>, on: Date = new Date()): Array<InventoryLot> {
  const today = dayjs(on).startOf('day');
  return lots
    .filter((lot) => lot.quantity > 0)
    .filter((lot) => !lot.expiration_date || !dayjs(lot.expiration_date).isBefore(today))
    .sort((a, b) => {
      if (!a.expiration_date || !b.expiration_date) {
        return a.expiration_date ? -1 : b.expiration_date ? 1 : 0;
      }
      return dayjs(a.expiration_date).valueOf() - dayjs(b.expiration_date).valueOf();
    });
}

/** The lot to suggest for a quantity: the first lot, by FEFO, that holds all of it. */
export function suggestedLot(lots: Array<InventoryLot>, quantity: number): InventoryLot | undefined {
  return lots.find((lot) => lot.quantity >= quantity);
}

/** The ETL's error message for a failed lookup, e.g. Odoo's "No product found for external ID". */
export function inventoryErrorMessage(error: unknown): string {
  const body = (error as { responseBody?: { error?: unknown } })?.responseBody;
  if (typeof body?.error === 'string') {
    return body.error;
  }
  return (error as Error)?.message ?? String(error);
}
