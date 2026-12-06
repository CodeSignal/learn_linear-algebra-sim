/**
 * Interactive Linear Algebra Educational Experience
 * A visual tool for learning vector operations
 */

// ============================================================================
// STYLE CONSTANTS
// ============================================================================
// Immutable styling/layout constants (not runtime configuration)
// Runtime configuration comes from config.json via ConfigService

const STYLE_CONSTANTS = {
  gridSize: 40,           // pixels per unit at the default zoom
  viewport: {
    minScale: 10,         // pixels per unit, fully zoomed out
    maxScale: 200,        // pixels per unit, fully zoomed in
    wheelZoomSpeed: 0.0015,  // zoom per wheel delta pixel (mouse wheel / two-finger scroll)
    pinchZoomSpeed: 0.01     // zoom per wheel delta pixel while pinching (ctrlKey wheel events)
  },
  arrowHeadSize: 12,      // pixels
  vectorLineWidth: 3,
  gridLineWidth: 1,
  axisLineWidth: 1.5,
  hitRadius: 15,          // pixels for endpoint hit detection
  colors: {
    // Domain-specific colors (intentional exceptions, not in design system)
    // One color per vector slot (v₁…v₁₂); avoids the green result and purple angle-arc hues
    vectorPalette: [
      '#ef4444', // red
      '#3b82f6', // blue
      '#f59e0b', // amber
      '#8b5cf6', // violet
      '#ec4899', // pink
      '#06b6d4', // cyan
      '#f97316', // orange
      '#6366f1', // indigo
      '#a16207', // brown
      '#65a30d', // lime
      '#d946ef', // fuchsia
      '#9f1239'  // crimson
    ],
    // Dark-theme replacements for palette colors that are too dark on the dark canvas, keyed by vector id
    vectorPaletteDark: {
      12: '#e11d48' // lighter crimson
    },
    result: '#10b981',    // green
    matrixBasisI: '#ef4444',  // red for î_A
    matrixBasisJ: '#3b82f6',  // blue for ĵ_A
    matrixBasisIB: '#f59e0b',  // orange for î_B
    matrixBasisJB: '#a855f7',  // purple for ĵ_B
    // Generic colors (grid, axis, text, hover, hoverHighlight) now come from design system CSS variables
  },
  animationDuration: 800, // milliseconds
  parallelogram: {
    // Translated copies are drawn in their source vector's color
    // Line styling
    lineWidth: 2,               // Thinner than main vectors (3px)
    dashPattern: [8, 4],        // Longer dash than result vector [5,5]
    opacity: 0.5,               // Semi-transparent helper lines
    // Animation timing
    edgeFadeInDuration: 200,    // ms - edges fade in first
    translateDuration: 400,     // ms - each translated vector draws
    staggerDelay: 200,          // ms - delay between translated vectors
  },
};

// ============================================================================
// CONFIGURATION LOADING
// ============================================================================

/**
 * Load configuration from config.json using ConfigService
 * Returns immutable appConfig object (single source of truth)
 * Does not mutate any global state
 * @returns {Promise<Object>} Immutable application configuration
 */
async function loadConfig() {
  if (!window.ConfigService) {
    console.warn('ConfigService not available, using default configuration');
    // Return default config structure
    return {
      defaultMode: 'vector',
      enabledModes: ['vector', 'matrix', 'tensor'],
      vectorMode: {
        maxVectors: 12,
        sections: {}
      },
      matrixMode: {
        sections: {}
      },
      tensorMode: {
        sections: {}
      }
    };
  }

  // ConfigService.loadConfig() already merges with DEFAULT_CONFIG
  const rawConfig = await window.ConfigService.loadConfig();

  // Resolve every mode's sidebar sections (including legacy operationGroups)
  // into a complete { key: boolean } map, creating a new object
  const validatedConfig = { ...rawConfig };

  if (window.SidebarSections) {
    ['vector', 'matrix', 'tensor'].forEach(mode => {
      const { operationGroups, ...modeConfig } = rawConfig[`${mode}Mode`] || {};
      validatedConfig[`${mode}Mode`] = Object.freeze({
        ...modeConfig,
        sections: window.SidebarSections.resolveSections(mode, modeConfig.sections, operationGroups)
      });
    });
  }

  // App-wide switches resolved to a complete { key: boolean } map
  if (window.ConfigOptions) {
    validatedConfig.ui = window.ConfigOptions.readUiFlags(rawConfig);
  }

  console.log(`Configuration loaded successfully. Default mode: ${validatedConfig.defaultMode}`);

  // Return immutable config (freeze to prevent mutations)
  return Object.freeze(validatedConfig);
}

// ============================================================================
// CANVAS & COORDINATE SYSTEM
// ============================================================================
// Note: Vector class is now loaded from core/vector.js
// Note: VectorMode class is now loaded from modes/vector-mode.js

// ============================================================================
// APP-WIDE SWITCHES
// ============================================================================

/**
 * Apply config.json "ui" switches that don't belong to a single mode.
 * Zoom and pan are applied by each mode's viewport.
 * @param {Object} ui - Resolved ui flags
 */
function applyUiFlags(ui) {
  if (!ui) return;

  const helpButton = document.getElementById('btn-help');
  if (helpButton && ui.helpButton === false) {
    helpButton.hidden = true;
  }

  // Left panel off: the layout hides it and the active mode's Reset moves onto the canvas
  document.body.classList.toggle('sidebar-off', ui.sidebar === false);

  // Results overlays are shown by ModeManager per mode; this class keeps them hidden
  document.body.classList.toggle('results-panel-off', ui.resultsPanel === false);
}

// ============================================================================
// INITIALIZATION
// ============================================================================

/**
 * Initialize the application based on configured mode
 * Delegates mode lifecycle to ModeManager
 */
async function initializeApp() {
  // Load immutable appConfig (single source of truth)
  const appConfig = await loadConfig();
  applyUiFlags(appConfig.ui);

  // Initialize CanvasThemeService with STYLE_CONSTANTS
  if (window.CanvasThemeService && typeof window.CanvasThemeService.init === 'function') {
    window.CanvasThemeService.init(STYLE_CONSTANTS);
  }

  // Ensure ModeManager is available
  if (!window.ModeManager) {
    console.error('ModeManager not available');
    if (window.StatusService) {
      window.StatusService.setError('Error: failed to initialize');
    }
    return;
  }

  // Initialize shared CoordinateSystem with styleConstants
  const coordSystem = window.ModeManager.initializeCoordinateSystem(STYLE_CONSTANTS);
  if (!coordSystem) {
    console.error('Failed to initialize CoordinateSystem');
    if (window.StatusService) {
      window.StatusService.setError('Error: failed to initialize');
    }
    return;
  }

  // Register vector mode factory
  window.ModeManager.registerMode('vector', (savedState) => {
    const canvas = document.getElementById('grid-canvas');
    const vectorContent = document.querySelector('.mode-content[data-mode="vector"]');
    if (!vectorContent) {
      console.error('Vector mode container not found');
      return null;
    }
    const coordSystem = window.ModeManager.getCoordinateSystem();
    return new VectorMode(canvas, appConfig, STYLE_CONSTANTS, coordSystem, vectorContent, savedState);
  });

  // Register matrix mode factory
  window.ModeManager.registerMode('matrix', () => {
    const matrixContent = document.querySelector('.mode-content[data-mode="matrix"]');
    if (!matrixContent) {
      console.error('Matrix mode container not found');
      return null;
    }
    const coordSystem = window.ModeManager.getCoordinateSystem();
    const mode = new MatrixMode(appConfig, STYLE_CONSTANTS, coordSystem, matrixContent);
    mode.render(); // Initial render
    return mode;
  });

  // Register tensor mode factory
  window.ModeManager.registerMode('tensor', () => {
    const canvas = document.getElementById('grid-canvas');
    const tensorContent = document.querySelector('.mode-content[data-mode="tensor"]');
    if (!tensorContent) {
      console.error('Tensor mode container not found');
      return null;
    }
    const coordSystem = window.ModeManager.getCoordinateSystem();
    const mode = new TensorMode(canvas, appConfig, STYLE_CONSTANTS, coordSystem, tensorContent);
    return mode;
  });

  // Configure mode buttons and containers based on enabledModes
  let enabledModes = appConfig.enabledModes || ['vector', 'matrix', 'tensor'];
  const defaultMode = appConfig.defaultMode || 'vector';

  // Ensure defaultMode is always included in enabledModes
  if (!enabledModes.includes(defaultMode)) {
    enabledModes = [...enabledModes, defaultMode];
  }

  // Render mode buttons dynamically (only shows enabled modes)
  window.ModeManager.renderModeButtons(enabledModes);

  // Hide mode content containers for disabled modes
  window.ModeManager.hideDisabledModeContainers(enabledModes);

  // Validate and set the active mode based on config
  let startingMode = defaultMode;

  // If starting mode is not in enabledModes, fallback to first enabled mode
  if (!enabledModes.includes(startingMode)) {
    console.warn(`Starting mode '${startingMode}' is not enabled. Falling back to first enabled mode: '${enabledModes[0]}'`);
    startingMode = enabledModes[0];
  }

  window.ModeManager.setMode(startingMode);

  // Help modal is initialized by app.js via HelpService
}

// Wait for DOM to be ready, then initialize
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeApp);
} else {
  initializeApp();
}

// Help modal is now initialized by app.js via HelpService
// The help content comes from help-content-vector.html or help-content-matrix.html based on mode
