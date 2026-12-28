import { createTypeSpecLibrary, paramMessage } from "@typespec/compiler";

/** Options accepted by the emitter in `tspconfig.yaml` or on the command line. */
export interface PythonEmitterOptions {
  /**
   * Whether a model's dataclass is frozen when its own `@python_dataclass` and its base do not say. `"frozen"` (the
   * default) or `"mutable"`.
   */
  "dataclass-mutability"?: "frozen" | "mutable";
  /**
   * Where `builtins.Exception` goes among an error root's bases, unless its own `@python_error` says. `"before"` (the
   * default) or `"after"` the model base.
   */
  "error-inherit-order"?: "before" | "after";
  /**
   * The Python type of TypeSpec `numeric`. `"decimal"` (the default) is `decimal.Decimal`; `"float"` is `float`.
   */
  "numeric-type"?: "decimal" | "float";
}

export const $lib = createTypeSpecLibrary({
  name: "typespec-python",
  diagnostics: {
    "name-clash": {
      severity: "error",
      messages: {
        default: paramMessage`Two generated Python ${"level"} names are both "${"name"}" in module ${"module"}. Use @python_name to rename one of them.`,
      },
    },
    "invalid-python-name": {
      severity: "error",
      messages: {
        default: paramMessage`"${"name"}" is not a valid Python ${"level"} name. Use @python_name to give it a valid one.`,
      },
    },
    "invalid-enum-value": {
      severity: "error",
      messages: {
        default: paramMessage`Enum "${"enum"}" uses @python_enum(${"base"}), but member "${"member"}" ${"reason"}.`,
      },
    },
    "invalid-extern-python": {
      severity: "error",
      messages: {
        default: paramMessage`@extern_python("${"path"}") is invalid: ${"reason"}.`,
      },
    },
    "invalid-error-base": {
      severity: "error",
      messages: {
        default: paramMessage`@error model "${"model"}" extends "${"base"}", whose class is frozen. An exception is not frozen, and Python does not let a class that is not frozen inherit from a frozen one. Mark "${"base"}" with @python_dataclass(Python.Mutability.Mutable), or copy its properties with a spread, ...${"base"}, instead of extends.`,
      },
    },
    "invalid-python-dataclass": {
      severity: "error",
      messages: {
        default: paramMessage`"${"model"}" is ${"own"} by @python_dataclass, but its base "${"base"}" is ${"inherited"}. A frozen class cannot inherit from a mutable one, or the reverse.`,
      },
    },
    "invalid-python-str": {
      severity: "error",
      messages: {
        default: paramMessage`@python_str on "${"model"}" is invalid: ${"reason"}.`,
      },
    },
    "invalid-flatten": {
      severity: "error",
      messages: {
        default: paramMessage`@flatten on "${"model"}" is invalid: ${"reason"}.`,
      },
    },
    "lossy-mapping": {
      severity: "warning",
      messages: {
        default: paramMessage`${"type"} maps to ${"python"}, which cannot represent every value of ${"type"}. ${"reason"}`,
      },
    },
    "unsupported-declaration": {
      severity: "warning",
      messages: {
        default: paramMessage`${"kind"} declarations are not supported and are skipped.`,
      },
    },
    "unsupported-feature": {
      severity: "error",
      messages: {
        default: paramMessage`${"feature"} is not supported by typespec-python.`,
      },
    },
    "unsupported-type": {
      severity: "error",
      messages: {
        default: paramMessage`${"type"} has no Python mapping in typespec-python.`,
      },
    },
    "unsupported-constraint": {
      severity: "error",
      messages: {
        default: paramMessage`The constraint of template parameter "${"name"}" ${"reason"}, so it has no Python form.`,
      },
    },
    "unsupported-decorator": {
      severity: "warning",
      messages: {
        default: paramMessage`Decorator @${"name"} is not supported and is skipped.`,
      },
    },
    "unsupported-directive": {
      severity: "warning",
      messages: {
        default: paramMessage`Directive #${"name"} is not supported and is skipped.`,
      },
    },
    "uninstantiated-operation": {
      severity: "warning",
      messages: {
        default: paramMessage`Templated operation "${"name"}" is not instantiated and is omitted.`,
      },
    },
    "module-conflict": {
      severity: "error",
      messages: {
        default: paramMessage`Generated module "${"module"}" cannot also be a package: module "${"child"}" is generated inside it. Move one of them to another namespace.`,
      },
    },
    "test-module-conflict": {
      severity: "error",
      messages: {
        default: paramMessage`The tests of module "${"module"}" are written to "${"test"}", which is also a generated module or package. Rename one of the namespaces.`,
      },
    },
    "module-cycle": {
      severity: "error",
      messages: {
        default: paramMessage`Generated modules form an import cycle: ${"cycle"}.`,
      },
    },
    "http-no-server": {
      severity: "error",
      messages: {
        default: paramMessage`Service "${"service"}" has no @server, so client ${"name"} has no URL. Add @server to the service namespace.`,
      },
    },
    "http-error-models": {
      severity: "error",
      messages: {
        default: paramMessage`Client ${"name"} has more than one @error response model (${"models"}), but a client decodes every error response as one model. Use one @error model for the client's operations.`,
      },
    },
    "http-no-runtime": {
      severity: "error",
      messages: {
        default: paramMessage`Client ${"name"} needs the Python.Http declarations of the typespec-python library, which the program does not import. Add import "typespec-python"; to the program.`,
      },
    },
  },
  emitter: {
    // The schema is a JSON Schema literal, which the compiler's option types do not describe, so it is cast.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    options: {
      type: "object",
      additionalProperties: false,
      properties: {
        "dataclass-mutability": {
          type: "string",
          enum: ["frozen", "mutable"],
          default: "frozen",
          description: "Whether a model's dataclass is frozen unless its own or its base's `@python_dataclass` says.",
        },
        "error-inherit-order": {
          type: "string",
          enum: ["before", "after"],
          default: "before",
          description: "Where builtins.Exception goes among an error's bases, unless its own @python_error says.",
        },
        "numeric-type": {
          type: "string",
          enum: ["decimal", "float"],
          default: "decimal",
          description: "The Python type of TypeSpec numeric: decimal.Decimal, or float.",
        },
      },
      required: [],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any,
  },
  state: {
    pythonName: {
      description: "Python name set with @python_name.",
    },
    pythonEnum: {
      description: "Python enum base class set with @python_enum.",
    },
    externPython: {
      description: "Python path of an existing class, set with @extern_python.",
    },
    pythonDataclass: {
      description: "Frozen setting of a model's dataclass, set with @python_dataclass.",
    },
    pythonError: {
      description: "Where builtins.Exception goes among an error's bases, set with @python_error.",
    },
    pythonStr: {
      description: "Format string of a model's __str__, set with @python_str.",
    },
    flatten: {
      description: "Separator between a query parameter's name and a field's, set with @flatten.",
    },
  },
});

export const reportDiagnostic = $lib.reportDiagnostic.bind($lib);
