import type { ContentLoader, MapContent } from './runtime';
import type { ContentId } from './types';

/**
 * Content modules are imported on demand, so a map's code is not part of the first download and only the
 * selected map's content is fetched. Record<ContentId, ...> makes the compiler flag a missing entry.
 * Today 'unbuilt' is shared by all nine city maps because none has real content; each map gets its own
 * module (and its own bundle chunk) when its visual work starts.
 */
const MODULES: Record<ContentId, () => Promise<{ default: MapContent }>> = {
  'test-arena': () => import('./content/test-arena'),
  'test-road': () => import('./content/test-road'),
  murree: () => import('./content/murree'),
  unbuilt: () => import('./content/unbuilt'),
};

export const loadContent: ContentLoader = async (id) => {
  const load = Object.prototype.hasOwnProperty.call(MODULES, id) ? MODULES[id] : undefined;
  if (!load) throw new Error(`No content module for "${id}"`);
  return (await load()).default;
};
