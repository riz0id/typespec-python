import { type Statement } from "@typespec/compiler";
import { SyntaxKind, type AliasStatementNode, type NamespaceStatementNode } from "@typespec/compiler/ast";
import type { PyDecl } from "../ir.js";
import { capitalise } from "../names.js";
import { deprecatedMessage, docCommentLines, docWithNotes, isInternal } from "./ast.js";
import { checkDeclarationDirectives } from "./checks.js";
import type { CollectContext, Entry } from "./context.js";
import { validName } from "./naming.js";
import { isAnonymousModel, toPyType } from "./type-expr.js";

/** An alias statement, and the namespace statement it is written in. `owner` is `undefined` for a file-level alias. */
export interface AliasSite {
  node: AliasStatementNode;
  owner: NamespaceStatementNode | undefined;
}

/** The innermost segment of a namespace statement. A dotted name nests one statement per segment. */
function innermostSegment(ns: NamespaceStatementNode): NamespaceStatementNode {
  let inner = ns;
  while (inner.statements !== undefined && !Array.isArray(inner.statements)) {
    inner = inner.statements as NamespaceStatementNode;
  }
  return inner;
}

/**
 * Every alias statement in the project's files, with the namespace it is written in. The walk tracks
 * the enclosing namespace itself: a blockless `namespace X;` owns the statements that follow it.
 */
export function findAliasSites(ctx: CollectContext): AliasSite[] {
  const found: AliasSite[] = [];
  const visit = (statements: readonly Statement[], enclosing: NamespaceStatementNode | undefined): void => {
    let owner = enclosing;
    for (const stmt of statements) {
      if (stmt.kind === SyntaxKind.AliasStatement) {
        if (ctx.isProject(stmt)) found.push({ node: stmt, owner });
      } else if (stmt.kind === SyntaxKind.NamespaceStatement) {
        const inner = innermostSegment(stmt);
        if (inner.statements === undefined) owner = inner;
        else visit(inner.statements as readonly Statement[], inner);
      }
    }
  };
  for (const file of ctx.program.sourceFiles.values()) visit(file.statements, undefined);
  return found;
}

/** The module an alias belongs to: its namespace, or for a file-level alias, its file. */
function moduleOf(ctx: CollectContext, site: AliasSite): string | undefined {
  const owner = site.owner === undefined ? undefined : ctx.program.checker.getTypeForNode(site.owner);
  return ctx.moduleOfDeclaration(owner?.kind === "Namespace" ? owner : undefined, site.node);
}

/**
 * Declare an alias. Aliases are not in the type graph, so the emitter takes the alias node and
 * resolves its target with the checker. Returns undefined when the alias is not supported.
 */
export function declareAlias(ctx: CollectContext, site: AliasSite): Entry | undefined {
  const { node } = site;
  if (node.templateParameters.length > 0) {
    ctx.report("unsupported-declaration", node, { kind: "templated alias" });
    return undefined;
  }
  const name = validName(ctx, node, capitalise(node.id.sv), "type-level");
  if (name === undefined) return undefined;
  const module = moduleOf(ctx, site);
  if (module === undefined) return undefined;
  const entry = ctx.addEntry(node, module, name, [], !isInternal(node));
  entry.deprecated = deprecatedMessage(node);
  checkDeclarationDirectives(ctx, node);
  return entry;
}

/** Convert an alias to a PEP 695 type alias. */
export function convertAlias(ctx: CollectContext, entry: Entry, node: AliasStatementNode): PyDecl[] | undefined {
  const target = ctx.program.checker.getTypeForNode(node);
  if (isAnonymousModel(target)) {
    ctx.report("unsupported-declaration", node, { kind: "alias of an object type" });
    return undefined;
  }
  const inner = toPyType(ctx, target);
  if (inner === undefined) return undefined;
  return [
    {
      kind: "alias",
      name: entry.name,
      params: [],
      target: inner,
      doc: docWithNotes(docCommentLines(node), [...new Set(ctx.pendingNotes)], entry.deprecated),
      exported: entry.exported,
    },
  ];
}
