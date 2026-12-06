import type { IconType } from 'react-icons';
import {
  LiaCheckSolid,
  LiaChevronRightSolid,
  LiaExclamationCircleSolid,
  LiaHomeSolid,
  LiaInboxSolid,
  LiaInfoCircleSolid,
  LiaMoonSolid,
  LiaPlusSolid,
  LiaSearchSolid,
  LiaSignOutAltSolid,
  LiaSpinnerSolid,
  LiaSunSolid,
  LiaTimesSolid,
  LiaArrowLeftSolid,
  LiaBabySolid,
  LiaBalanceScaleSolid,
  LiaBarsSolid,
  LiaBookSolid,
  LiaBuildingSolid,
  LiaBullseyeSolid,
  LiaCalculatorSolid,
  LiaCarCrashSolid,
  LiaChartBarSolid,
  LiaChevronDownSolid,
  LiaChevronLeftSolid,
  LiaChevronUpSolid,
  LiaChildSolid,
  LiaColumnsSolid,
  LiaCopySolid,
  LiaCrosshairsSolid,
  LiaDatabaseSolid,
  LiaExternalLinkAltSolid,
  LiaFileAltSolid,
  LiaFlagSolid,
  LiaHardHatSolid,
  LiaHospitalAltSolid,
  LiaKeySolid,
  LiaLanguageSolid,
  LiaLayerGroupSolid,
  LiaLinkSolid,
  LiaMapMarkerAltSolid,
  LiaMapSolid,
  LiaPlaneSolid,
  LiaQuestionCircleSolid,
  LiaRoadSolid,
  LiaSchoolSolid,
  LiaShareAltSolid,
  LiaShieldAltSolid,
  LiaShoppingCartSolid,
  LiaSlidersHSolid,
  LiaSubwaySolid,
  LiaTableSolid,
  LiaThermometerHalfSolid,
  LiaTrainSolid,
  LiaTreeSolid,
  LiaUndoSolid,
  LiaUniversalAccessSolid,
  LiaUsersSolid,
  LiaVolumeDownSolid,
  LiaWalkingSolid,
  LiaWalletSolid,
  LiaWaterSolid,
  LiaWifiSolid,
} from 'react-icons/lia';

/**
 * The one icon set: Line Awesome via react-icons/lia. Add new icons to this map by semantic name and use
 * <Icon name="..." /> everywhere. Never import another icon library or hand-draw SVG icons.
 */
const icons = {
  add: LiaPlusSolid,
  check: LiaCheckSolid,
  chevron: LiaChevronRightSolid,
  close: LiaTimesSolid,
  empty: LiaInboxSolid,
  error: LiaExclamationCircleSolid,
  home: LiaHomeSolid,
  info: LiaInfoCircleSolid,
  logout: LiaSignOutAltSolid,
  moon: LiaMoonSolid,
  search: LiaSearchSolid,
  spinner: LiaSpinnerSolid,
  sun: LiaSunSolid,
  // GTA Atlas additions (layer, overlay and map-chrome icons).
  school: LiaSchoolSolid,
  shield: LiaShieldAltSolid,
  car: LiaCarCrashSolid,
  transit: LiaSubwaySolid,
  people: LiaUsersSolid,
  wallet: LiaWalletSolid,
  building: LiaBuildingSolid,
  key: LiaKeySolid,
  scale: LiaBalanceScaleSolid,
  family: LiaChildSolid,
  child: LiaBabySolid,
  volume: LiaVolumeDownSolid,
  hospital: LiaHospitalAltSolid,
  cart: LiaShoppingCartSolid,
  tree: LiaTreeSolid,
  book: LiaBookSolid,
  walk: LiaWalkingSolid,
  road: LiaRoadSolid,
  crane: LiaHardHatSolid,
  water: LiaWaterSolid,
  plane: LiaPlaneSolid,
  layers: LiaLayerGroupSolid,
  share: LiaShareAltSolid,
  sliders: LiaSlidersHSolid,
  compare: LiaColumnsSolid,
  map: LiaMapSolid,
  pin: LiaMapMarkerAltSolid,
  table: LiaTableSolid,
  link: LiaLinkSolid,
  external: LiaExternalLinkAltSolid,
  flag: LiaFlagSolid,
  back: LiaArrowLeftSolid,
  chart: LiaChartBarSolid,
  menu: LiaBarsSolid,
  heat: LiaThermometerHalfSolid,
  train: LiaTrainSolid,
  calculator: LiaCalculatorSolid,
  language: LiaLanguageSolid,
  wifi: LiaWifiSolid,
  target: LiaBullseyeSolid,
  chevronDown: LiaChevronDownSolid,
  chevronUp: LiaChevronUpSolid,
  chevronLeft: LiaChevronLeftSolid,
  question: LiaQuestionCircleSolid,
  database: LiaDatabaseSolid,
  file: LiaFileAltSolid,
  access: LiaUniversalAccessSolid,
  copy: LiaCopySolid,
  locate: LiaCrosshairsSolid,
  undo: LiaUndoSolid,
} satisfies Record<string, IconType>;

export type IconName = keyof typeof icons;

interface IconProps {
  name: IconName;
  /** 16–20 in UI chrome, 18 inside wells. */
  size?: number;
  className?: string;
  /** Only set when the icon is the only content of a control; otherwise it is decorative. */
  label?: string;
}

export function Icon({ name, size = 18, className = '', label }: IconProps) {
  const Glyph = icons[name];
  return label ? (
    <Glyph size={size} className={className} role="img" aria-label={label} />
  ) : (
    <Glyph size={size} className={className} aria-hidden="true" focusable="false" />
  );
}
