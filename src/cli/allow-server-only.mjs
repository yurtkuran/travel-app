// Command-line scripts run outside Next.js, where the "server-only" marker
// package is not available. They are server code by definition, so resolve
// the marker to an empty module.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return { shortCircuit: true, url: "data:text/javascript," };
    }
    return nextResolve(specifier, context);
  },
});
