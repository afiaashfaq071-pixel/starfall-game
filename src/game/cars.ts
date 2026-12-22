/**
 * Car catalogue for the garage. Placeholder data only: the only car that exists is the temporary placeholder model.
 * The two planned cars are listed so the interface structure is ready, but they cannot be selected until their
 * models are integrated in a later phase. Final models and real vehicle data replace these entries then.
 */
export type CarStatus = 'available' | 'planned';

export interface CarEntry {
  id: string;
  name: string;
  status: CarStatus;
  /** Short line shown in the garage info panel. */
  note: string;
}

export const CAR_CATALOG: readonly CarEntry[] = [
  { id: 'placeholder', name: 'Placeholder car', status: 'available', note: 'Temporary development model' },
  { id: 'supra-mk4', name: 'Toyota Supra MK4', status: 'planned', note: 'Planned. Model not integrated yet' },
  { id: 'gtr-r35', name: 'Nissan GT-R R35', status: 'planned', note: 'Planned. Model not integrated yet' },
];

export const DEFAULT_CAR_ID = 'placeholder';

export function findCar(id: string): CarEntry | undefined {
  return CAR_CATALOG.find((c) => c.id === id);
}

export function isSelectable(id: string): boolean {
  return findCar(id)?.status === 'available';
}

/** Selection state for the garage. Only available cars can be selected; anything else is refused and changes nothing. */
export class CarSelection {
  private id = DEFAULT_CAR_ID;

  get selectedId(): string {
    return this.id;
  }

  get selected(): CarEntry {
    return findCar(this.id) as CarEntry;
  }

  select(id: string): boolean {
    if (!isSelectable(id)) return false;
    this.id = id;
    return true;
  }
}
