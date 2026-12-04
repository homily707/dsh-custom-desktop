//#region dsh-custom-desktop — Host half
/**
 * Desktop plugin host half. The model-seat UI remains entirely client-side;
 * this route performs authenticated, checked session deletion in the Host, and
 * optionally routes compaction summarization to a configured provider/model.
 */
import { Config, installCompactionRoute } from "./compaction-route.host.mjs";
import { registerSessionDeleteRoute } from "./session-delete.host.mjs";

const name = "custom-desktop";
const inject = ["webServer", "workspaceRegistry", "sessionPersistence", "llm"];

function apply(ctx, config) {
  ctx.effect(() => registerSessionDeleteRoute(ctx), "custom-desktop: permanent session delete");
  installCompactionRoute(ctx, config);
}

export { apply, Config, inject, name };
//#endregion
