import type { IconName } from '@/components/ui';

/** Layer, overlay and chip icon names from config/layers.yaml mapped onto the kit's Icon registry. */
const MAP: Record<string, IconName> = {
  school: 'school', shield: 'shield', car: 'car', transit: 'transit', people: 'people', wallet: 'wallet', home: 'home',
  building: 'building', key: 'key', scale: 'scale', family: 'family', child: 'child', volume: 'volume', hospital: 'hospital',
  cart: 'cart', tree: 'tree', book: 'book', walk: 'walk', road: 'road', crane: 'crane', water: 'water', sun: 'heat',
  plane: 'plane', match: 'target',
};

export function layerIcon(name: string | undefined): IconName {
  return (name && MAP[name]) || 'layers';
}
