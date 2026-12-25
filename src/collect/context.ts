import {
  getLocationContext,
  getNamespaceFullName,
  getSourceLocation,
  type DiagnosticTarget,
  type ModelProperty,
  type Namespace,
  type Program,
  type Type,
} from "@typespec/compiler";
import type { Node } from "@typespec/compiler/ast";
import { relative } from "node:path";
import type { PythonEmitterOptions } from "../lib.js";
import { $lib } from "../lib.js";
import type { PyDecl, PyTypeParam } from "../ir.js";
import { firstInvalidSegment, IMPORTED_STDLIB_MODULES } from "../names.js";

/** A TypeSpec declaration that becomes one or more Python declarations. */
export interface Entry {
  /** Stable id, used as the key of the dependency graph. */
  id: number;
  /** The TypeSpec declaration node. Template instances share it with their declaration. */
  node: Node;
  /** Dotted Python module name. */
  module: string;
  /** Python name of the declaration. */
  name: string;
  /** Type parameter names, in declaration order. */
  params: string[];
  /**
   * The type parameters as the declaration writes them. They hold only names until the declaration is converted,
   * which adds each one's bound and default.
   */
  typeParams: PyTypeParam[];
  /** Whether `internal` leaves it out of `__all__`. */
  exported: boolean;
  /** Set for a declaration marked `@extern_python`: its class already exists, so `decls` stays empty. */
  extern?: boolean;
  /** Message from `#deprecated`. */
  deprecated?: string;
  /** Ids of the entries this declaration refers to. */
  deps: Set<number>;
  /** Id of the entry whose class this declaration's class inherits from. That class is defined first. */
  base?: number;
  /** Filled in when the declaration is converted. Absent when it was skipped or failed. */
  decls?: PyDecl[];
}

/** Whether an entry produces Python code: it converted, and it is not an extern declaration. */
export function isEmitted(entry: Entry): entry is Entry & { decls: PyDecl[] } {
  return entry.decls !== undefined && entry.decls.length > 0;
}

/**
 * A diagnostic the collector reports. `code` is one of this library's diagnostic codes, and `severity` is
 * that code's severity in this library.
 */
export interface CollectDiagnostic {
  code: keyof typeof $lib.diagnostics;
  severity: "error" | "warning";
  target: DiagnosticTarget;
  format?: Record<string, string>;
}

/** Receives each diagnostic the collector reports. A downstream emitter can supply its own. */
export type DiagnosticSink = (diagnostic: CollectDiagnostic) => void;

/**
 * The sink that reports each diagnostic on `program` as a diagnostic of this library. It is used when the
 * caller does not supply a sink, so such diagnostics carry the `typespec-python/` prefix.
 */
export function libraryDiagnosticSink(program: Program): DiagnosticSink {
  return ({ code, target, format }) => {
    // The format a message takes depends on the code, which is only a run-time value here, so the call is not typed.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any -- the message is typed by code, which is only known at run time
    $lib.reportDiagnostic(program, { code, target, format } as any);
  };
}

/** Shared state while the program is collected into Python declarations. */
export class CollectContext {
  readonly entries: Entry[] = [];
  /** Lookup by declaration node. */
  readonly byNode = new Map<Node, Entry>();
  /** Set when any error is reported. No file is written in that case. */
  hasError = false;
  /** Docstring notes for lossy or range-limited scalars met while converting the current field. */
  readonly pendingNotes: string[] = [];
  /** Dependencies of the declaration being converted. */
  currentDeps: Set<number> = new Set();
  private nextId = 0;
  private readonly origins = new WeakMap<object, number>();
  private lastOrigin = 0;
  /** Invalid module names already reported, so each is reported once. */
  private readonly reportedModules = new Set<string>();

  constructor(
    readonly program: Program,
    readonly options: PythonEmitterOptions,
    /** Receives every diagnostic. Defaults to reporting them as diagnostics of this library. */
    readonly sink: DiagnosticSink = libraryDiagnosticSink(program),
  ) {}

  report(code: keyof typeof $lib.diagnostics, target: DiagnosticTarget, format?: Record<string, string>): void {
    const severity = $lib.diagnostics[code].severity;
    if (severity === "error") this.hasError = true;
    this.sink({ code, severity, target, format });
  }

  /** Start converting a declaration: its references are recorded on its entry, and its notes start empty. */
  beginDeclaration(entry: Entry): void {
    this.currentDeps = entry.deps;
    this.beginMember();
  }

  /** Start converting a member (a field, variant, parameter or return type): its notes start empty. */
  beginMember(): void {
    this.pendingNotes.length = 0;
  }

  addEntry(node: Node, module: string, name: string, params: string[], exported: boolean): Entry {
    const entry: Entry = {
      id: this.nextId++,
      node,
      module,
      name,
      params,
      typeParams: params.map((param) => ({ name: param })),
      exported,
      deps: new Set(),
    };
    this.entries.push(entry);
    this.byNode.set(node, entry);
    return entry;
  }

  /** The Python module a TypeSpec declaration belongs to, or `undefined` if it is not in the project. */
  moduleOf(type: Type & { namespace?: Namespace }): string | undefined {
    return this.moduleOfDeclaration(type.namespace, type);
  }

  /**
   * The Python module of a declaration in `ns`. A declaration in the global namespace, or with no
   * namespace, belongs to the file it is written in, `where`.
   */
  moduleOfDeclaration(ns: Namespace | undefined, where: DiagnosticTarget): string | undefined {
    if (ns === undefined || ns === this.program.getGlobalNamespaceType()) {
      const location = getSourceLocation(where);
      return location === undefined ? undefined : this.moduleFromFile(location.file.path);
    }
    return this.moduleFromNamespace(getNamespaceFullName(ns));
  }

  /** The origin of a property: the property it was copied from, or itself when it was declared in the model. */
  originOf(prop: ModelProperty): number {
    const source: object = prop.sourceProperty ?? prop;
    let id = this.origins.get(source);
    if (id === undefined) {
      id = ++this.lastOrigin;
      this.origins.set(source, id);
    }
    return id;
  }

  /** `Pets.Dogs` becomes `pets.dogs`. Invalid segments are reported and yield `undefined`. */
  private moduleFromNamespace(fullName: string): string | undefined {
    const segments = fullName.split(".").map((s) => s.toLowerCase());
    return this.checkModuleSegments(segments);
  }

  /** `path/to/File.tsp` becomes `path.to.file`, relative to the project root. */
  private moduleFromFile(path: string): string | undefined {
    const rel = relative(this.program.projectRoot, path).replace(/\.tsp$/, "");
    const segments = rel
      .split(/[\\/]/)
      .filter((s) => s.length > 0)
      .map((s) => s.toLowerCase());
    return this.checkModuleSegments(segments);
  }

  /**
   * Each segment must be a valid identifier. The top segment must also not be a standard-library
   * module the output imports, since the generated file would shadow that import. A module name is
   * not a declaration, so the diagnostic is reported on the global namespace.
   */
  private checkModuleSegments(segments: string[]): string | undefined {
    const invalid =
      firstInvalidSegment(segments) ?? (IMPORTED_STDLIB_MODULES.has(segments[0]) ? segments[0] : undefined);
    if (invalid !== undefined) {
      // Every declaration in the module asks for its name, so the problem is reported once per module.
      const module = segments.join(".");
      if (!this.reportedModules.has(module)) {
        this.reportedModules.add(module);
        this.report("invalid-python-name", this.program.getGlobalNamespaceType(), {
          name: invalid,
          level: "module",
        });
      }
      return undefined;
    }
    return segments.join(".");
  }

  /** Whether a TypeSpec node comes from the project, rather than from a library or the compiler. */
  isProject(target: DiagnosticTarget): boolean {
    return getLocationContext(this.program, target).type === "project";
  }
}
