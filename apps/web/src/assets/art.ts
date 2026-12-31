// Island UI kit art (Figma Community file — see CREDITS.md), imported for hashed URLs.
// Regenerate the pictures with: python3 scripts/import-island-assets.py <export-dir>
// Only what a component shows is listed: everything imported here ships with the first download's list,
// and the rest of the kit (island/) stays in the repo for when a screen needs it.
import bgGame from './island/bg-game.webp';
import bgHomeIsland from './island/bg-home-island.webp';
import bgLevelMap from './island/bg-level-map.webp';
import bgSplash from './island/bg-splash.webp';
import btnArrowLeft from './island/btn-arrow-left.webp';
import btnArrowRight from './island/btn-arrow-right.webp';
import btnClose from './island/btn-close.webp';
import btnRoundList from './island/btn-round-list.webp';
import btnRoundPlay from './island/btn-round-play.webp';
import btnRoundReplay from './island/btn-round-replay.webp';
import chestShadow from './island/chest-shadow.webp';
import chestSplash from './island/chest-splash.webp';
import cloud1 from './island/cloud-1.webp';
import cloud2 from './island/cloud-2.webp';
import iconBtnMusic from './island/icon-btn-music.webp';
import iconBtnProfile from './island/icon-btn-profile.webp';
import iconBtnSound from './island/icon-btn-sound.webp';
import iconChestSmall from './island/icon-chest-small.webp';
import iconCoin from './island/icon-coin.webp';
import iconKey from './island/icon-key.webp';
import levelTileCurrent from './island/level-tile-current.webp';
import levelTileLocked from './island/level-tile-locked.webp';
import levelTileOpen from './island/level-tile-open.webp';
import navBtnHome from './island/nav-btn-home.webp';
import navBtnList from './island/nav-btn-list.webp';
import navBtnSettings from './island/nav-btn-settings.webp';
import ribbonHeader from './island/ribbon-header.webp';
import starEmpty from './island/star-empty.webp';
import starGold from './island/star-gold.webp';
import stars0 from './island/stars-0.webp';
import stars1 from './island/stars-1.webp';
import stars2 from './island/stars-2.webp';
import stars3 from './island/stars-3.webp';

export const art = {
  bgGame,
  bgHomeIsland,
  bgLevelMap,
  bgSplash,
  btnArrowLeft,
  btnArrowRight,
  btnClose,
  btnRoundList,
  btnRoundPlay,
  btnRoundReplay,
  chestShadow,
  chestSplash,
  cloud1,
  cloud2,
  iconBtnMusic,
  iconBtnProfile,
  iconBtnSound,
  iconChestSmall,
  iconCoin,
  iconKey,
  levelTileCurrent,
  levelTileLocked,
  levelTileOpen,
  navBtnHome,
  navBtnList,
  navBtnSettings,
  ribbonHeader,
  starEmpty,
  starGold,
  stars0,
  stars1,
  stars2,
  stars3,
} as const;

export type ArtKey = keyof typeof art;
