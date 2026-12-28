/*
 * Every export of the package is re-exported here, so the root is the recommended entry point. The modules
 * remain importable by path (`typespec-python/collect/context`), but their layout is not a stable interface.
 * See the README, "Using the emitter as a library".
 */

// Compiler hooks and the library definition.
export * from "./lib.js";
export * from "./decorators.js";
export * from "./emitter.js";

// Generation, in memory.
export * from "./generate.js";

// Python output model and rendering.
export * from "./ir.js";
export * from "./render/decl.js";
export * from "./render/module.js";
export * from "./render/test.js";
export * from "./render/type.js";

// TypeSpec to Python collection and analysis.
export * from "./collect/index.js";
export * from "./collect/context.js";
export * from "./collect/ast.js";
export * from "./collect/checks.js";
export * from "./collect/naming.js";
export * from "./collect/type-expr.js";
export * from "./collect/constraints.js";
export * from "./collect/docs.js";
export * from "./collect/examples.js";
export * from "./collect/model.js";
export * from "./collect/enum.js";
export * from "./collect/union.js";
export * from "./collect/interface.js";
export * from "./collect/http.js";
export * from "./collect/alias.js";
export * from "./collect/params.js";
export * from "./collect/scalar.js";
export * from "./analyze/order.js";
export * from "./analyze/modules.js";
export * from "./analyze/scopes.js";
export * from "./walk.js";

// Naming rules, scalar mapping and extern paths.
export * from "./names.js";
export * from "./scalars.js";
export * from "./extern.js";
