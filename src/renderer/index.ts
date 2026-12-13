import { mountComboCounter } from "./modules/comboCounter";
import { mountCursorRipple } from "./modules/cursorRipple";
import { mountCursorTrail } from "./modules/cursorTrail";
import { mountEditorTransitions } from "./modules/editorTransitions";
import { mountExplorer } from "./modules/explorer";
import { mountMinimapHeat } from "./modules/minimapHeat";
import { mountParticles } from "./modules/particles";
import { mountRipples } from "./modules/ripples";
import { mountSmoothPanels } from "./modules/smoothPanels";
import { mountTerminalActivity } from "./modules/terminalActivity";
import { mountWorkbenchMotion } from "./modules/workbenchMotion";
import { WorkbenchRuntime } from "./runtime";
import { FxDisposable, RendererModuleId } from "./types";

type ModuleMount = (runtime: WorkbenchRuntime) => FxDisposable;

const MODULE_REGISTRY: Record<RendererModuleId, ModuleMount> = {
  editorTransitions: mountEditorTransitions,
  explorer: mountExplorer,
  smoothPanels: mountSmoothPanels,
  workbenchMotion: mountWorkbenchMotion,
  terminalActivity: mountTerminalActivity,
  ripples: mountRipples,
  cursorTrail: mountCursorTrail,
  particles: mountParticles,
  minimapHeat: mountMinimapHeat,
  comboCounter: mountComboCounter,
  cursorRipple: mountCursorRipple,
};

function startRuntime(): void {
  // Always cleanly dispose any previous injection before mounting.
  window.__vscodeFXRuntime?.dispose();

  const requested = window.__vscodeFXConfig?.modules;
  const activeModules: RendererModuleId[] = Array.isArray(requested)
    ? requested.filter((id): id is RendererModuleId => id in MODULE_REGISTRY)
    : [];

  if (activeModules.length === 0) {
    return;
  }

  const runtime = new WorkbenchRuntime(activeModules);
  window.__vscodeFXRuntime = runtime;

  for (const id of activeModules) {
    const mount = MODULE_REGISTRY[id];
    runtime.register(mount(runtime));
  }
}

startRuntime();
