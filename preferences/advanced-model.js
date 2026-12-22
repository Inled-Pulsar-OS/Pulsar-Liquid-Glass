import {N_} from './i18n.js';

export const SURFACE_OPTIONS = [
  ['dock', N_('Dock'), 'enable-dock-glass'],
  ['menu', N_('Calendar'), 'enable-menu-glass'],
  ['panel-menu', N_('Other top bar menus'), 'enable-extra-menu-glass',
    N_('Menus of the other top bar indicators: keyboard layout, accessibility, extensions')],
  ['notification', N_('Notifications'), 'enable-notification-glass'],
  ['quick-settings', N_('Quick settings'), 'enable-quick-settings-glass'],
  ['osd', N_('Volume and brightness'), 'enable-osd-glass'],
  ['application', N_('Application windows'), 'enable-application-glass'],
  ['desktop-menu', N_('Desktop menu'), 'enable-desktop-menu-glass'],
  ['top-bar', N_('Top bar'), null],
  ['desktop-widget', N_('Desktop widgets'), null],
  ['launcher', N_('Launcher'), null],
];

export const APPEARANCE = [
  ['blur-radius', N_('Blur'), 0, 30, 1],
  ['corner-radius', N_('Corners'), 0, 200, 1],
  ['tint-strength', N_('Tint strength'), 0, 1, 0.01],
  ['brightness', N_('Brightness'), 0.5, 1.5, 0.01],
  ['contrast', N_('Contrast'), 0.5, 1.5, 0.01],
  ['saturation', N_('Saturation'), 0, 2, 0.01],
];

export const LAYOUT = {
  dock: [['glass-expand', N_('Glass expansion'), 0, 50, 1], ['margin-bottom', N_('Edge spacing'), -5, 30, 1]],
  menu: [['glass-expand', N_('Glass expansion'), 0, 50, 1], ['x-offset', N_('Horizontal offset'), -200, 200, 1],
    ['y-offset', N_('Vertical offset'), -50, 100, 1], ['scale', N_('Menu scale'), 0.5, 1, 0.01]],
  'panel-menu': [['glass-expand', N_('Glass expansion'), 0, 50, 1], ['x-offset', N_('Horizontal offset'), -200, 200, 1],
    ['y-offset', N_('Vertical offset'), -50, 100, 1], ['scale', N_('Menu scale'), 0.5, 1, 0.01]],
  notification: [['glass-expand', N_('Glass expansion'), 0, 50, 1], ['y-offset', N_('Vertical offset'), 0, 100, 1]],
  'quick-settings': [['glass-expand', N_('Glass expansion'), 0, 50, 1], ['x-offset', N_('Horizontal offset'), -100, 100, 1],
    ['y-offset', N_('Vertical offset'), -100, 100, 1], ['toggle-tint-strength', N_('Button base color'), 0, 1, 0.01],
    ['toggle-corner-radius', N_('Button corners'), 0, 60, 1]],
  osd: [['glass-expand', N_('Glass expansion'), 0, 50, 1], ['y-offset', N_('Vertical offset'), -100, 100, 1]],
  application: [],
  'desktop-menu': [['content-opacity', N_('Content opacity'), 0, 1, 0.01]],
  'top-bar': [['margin-top', N_('Margin top'), 0, 50, 1], ['margin-bottom', N_('Margin bottom'), 0, 50, 1],
    ['margin-left', N_('Margin left'), 0, 50, 1], ['margin-right', N_('Margin right'), 0, 50, 1],
    ['padding-top', N_('Padding top'), 0, 50, 1], ['padding-bottom', N_('Padding bottom'), 0, 50, 1],
    ['padding-left', N_('Padding left'), 0, 50, 1], ['padding-right', N_('Padding right'), 0, 50, 1]],
  'desktop-widget': [],
  launcher: [],
};

export const SPRING = [
  ['spring-stiffness', N_('Spring stiffness'), 0, 1000, 0.1],
  ['spring-damping', N_('Spring damping'), 0, 1000, 0.1],
  ['spring-mass', N_('Spring mass'), 0, 1, 0.1],
  ['animation-interval-ms', N_('Animation interval (ms)'), 0, 50, 1],
];

export const OPTICS = [
  ['glass-max-z', N_('Thickness'), 0, 100, 1],
  ['glass-displacement-scale', N_('Refraction'), 0, 200, 1],
  ['glass-edge-smoothing', N_('Edge smoothing'), 0, 10, 0.1],
  ['glass-profile-shape-n', N_('Surface curvature'), 1, 20, 0.1],
  ['glass-ior', N_('Index of refraction'), 1, 4, 0.01],
  ['glass-chroma-strength', N_('Color separation'), 0, 1, 0.01],
  ['glass-corner-smoothing', N_('Corner smoothing'), 0, 1, 0.01],
];

export const LIGHTING = [
  ['glass-specular-intensity', N_('Highlights'), 0, 5, 0.1],
  ['glass-shininess', N_('Shininess'), 1, 200, 1],
  ['glass-rim-width', N_('Edge light width'), 0, 20, 0.1],
  ['glass-rim-intensity', N_('Edge light'), 0, 5, 0.1],
  ['glass-rim-directional-power', N_('Edge directionality'), 0, 10, 0.1],
  ['glass-rim-power', N_('Edge falloff'), 0, 20, 0.1],
  ['glass-rim-light-color-intensity', N_('Edge color strength'), 0, 5, 0.1],
  ['glass-sheen-intensity', N_('Sheen'), 0, 2, 0.01],
  ['glass-light-angle-deg', N_('Light angle'), 0, 360, 1],
  ['glass-rim-tilt-max-deg', N_('Edge tilt limit (°)'), 0, 90, 1],
  ['glass-rim-tilt-period-min', N_('Edge tilt swing (minutes)'), 1, 1440, 1],
  ['glass-rim-tilt-deg', N_('Edge tilt angle (fixed)'), -90, 90, 1],
];

export const SHADOWS = [
  ['shadow-radius', N_('Shadow radius'), 0, 100, 1],
  ['shadow-intensity', N_('Shadow strength'), 0, 1, 0.01],
  ['glass-ao-intensity', N_('Inner shading'), 0, 1, 0.01],
  ['glass-ao-radius', N_('Inner shading radius'), 0, 50, 0.5],
];
