import type { EventConfig } from '../types';

export interface ViewInstance {
  updateEvent?: (event: EventConfig) => void;
  destroy: () => void;
}
