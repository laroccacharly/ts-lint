// plugin.ts
var isEffectFn = (node) => node?.type === "MemberExpression" && node.object.type === "Identifier" && node.object.name === "Effect" && node.property.type === "Identifier" && node.property.name === "fn";
var isEffectFnCall = (node) => {
  if (node?.type !== "CallExpression") {
    return false;
  }
  const callee = node.callee;
  return isEffectFn(callee) || callee.type === "CallExpression" && isEffectFn(callee.callee);
};
var isEffectFnReturn = (annotation) => {
  if (annotation?.type !== "TSTypeReference") {
    return false;
  }
  const name = annotation.typeName;
  const left = name.left;
  return name.type === "TSQualifiedName" && name.right.name === "Return" && left?.type === "TSQualifiedName" && left.left.type === "Identifier" && left.left.name === "Effect" && left.right.name === "fn";
};
var effectFnBody = (call) => call.arguments.find((argument) => argument.type === "FunctionExpression" && argument.generator === true);
var isEffectGen = (node) => {
  if (node?.type !== "CallExpression") {
    return false;
  }
  const callee = node.callee;
  if (isEffectMember(callee, ["gen"])) {
    return true;
  }
  return callee.type === "MemberExpression" && callee.property.name === "pipe" && isEffectGen(callee.object);
};
var returnedExpression = (fn) => {
  const body = fn.body;
  if (body.type !== "BlockStatement") {
    return body;
  }
  const statements = body.body;
  const only = statements[0];
  if (statements.length !== 1 || only?.type !== "ReturnStatement") {
    return;
  }
  return only.argument;
};
var isNamedFunction = (fn) => {
  if (fn.type === "FunctionDeclaration") {
    return true;
  }
  const parent = fn.parent;
  return ["VariableDeclarator", "Property", "PropertyDefinition", "MethodDefinition"].includes(parent.type);
};
var isModuleLevel = (declarator) => {
  const owner = declarator.parent.parent;
  return owner.type === "Program" || owner.type === "ExportNamedDeclaration" && owner.parent.type === "Program";
};
var DUAL_OPERATORS = [
  "map",
  "flatMap",
  "as",
  "mapError",
  "tap",
  "tapError",
  "andThen",
  "catch",
  "catchTags",
  "ensuring"
];
var UNARY_OPERATORS = ["orDie", "asVoid", "scoped", "flatten", "exit", "result", "option", "timed"];
var isNamespaceMember = (node, namespace, names) => node.type === "MemberExpression" && node.object.type === "Identifier" && node.object.name === namespace && node.property.type === "Identifier" && names.includes(node.property.name);
var isEffectMember = (node, names) => isNamespaceMember(node, "Effect", names);
var isCauseAnnotation = (node) => {
  const annotation = node.parent;
  if (annotation?.type !== "TSTypeAnnotation") {
    return false;
  }
  const owner = annotation.parent;
  if (owner?.type === "Identifier") {
    return owner.name === "cause";
  }
  const key = owner?.key;
  return key?.type === "Identifier" && key.name === "cause";
};
var GUARDED_TAGS = ["Some", "None", "Left", "Right", "Success", "Failure"];
var RUNNERS = [
  "runPromise",
  "runPromiseWith",
  "runPromiseExit",
  "runPromiseExitWith",
  "runSync",
  "runSyncWith",
  "runSyncExit",
  "runSyncExitWith",
  "runFork",
  "runForkWith",
  "runCallback",
  "runCallbackWith"
];
var isTagRead = (node) => node.type === "MemberExpression" && node.property.type === "Identifier" && node.property.name === "_tag";
var isGuardedTag = (node) => node.type === "Literal" && GUARDED_TAGS.includes(node.value);
var isDelegateYield = (node) => node?.type === "YieldExpression" && node.delegate === true;
var innerYield = (node) => {
  if (isDelegateYield(node)) {
    return node;
  }
  if (node.type === "MemberExpression") {
    return innerYield(node.object);
  }
  if (node.type === "CallExpression") {
    return innerYield(node.callee);
  }
  if (node.type === "ChainExpression" || node.type === "ParenthesizedExpression") {
    return innerYield(node.expression);
  }
  return;
};
var isComparison = (node) => node.type === "BinaryExpression" && ["===", "!==", "==", "!="].includes(node.operator);
var isEffectSource = (source) => source === "effect" || source.startsWith("effect/") || source.startsWith("@effect/");
var isStringName = (node) => node?.type === "Literal" && typeof node.value === "string" || node?.type === "TemplateLiteral";
var plugin_default = {
  meta: { name: "ts-lint" },
  rules: {
    "no-unknown": {
      create: (context) => ({
        TSUnknownKeyword: (node) => {
          if (!isCauseAnnotation(node)) {
            context.report({ node, message: "Avoid `unknown`; use the real type, or `void` when nothing is returned." });
          }
        }
      })
    },
    "no-undefined": {
      create: (context) => ({
        TSUndefinedKeyword: (node) => {
          context.report({ node, message: "Use `Option<A>` instead of `A | undefined`." });
        },
        Identifier: (node) => {
          if (node.name !== "undefined") {
            return;
          }
          if (!isComparison(node.parent)) {
            context.report({ node, message: "Use `Option.none()` instead of `undefined`." });
          }
        }
      })
    },
    "no-null": {
      create: (context) => ({
        TSNullKeyword: (node) => {
          context.report({ node, message: "Use `Option<A>` instead of `A | null`." });
        },
        Literal: (node) => {
          if (node.raw === "null" && !isComparison(node.parent)) {
            context.report({ node, message: "Use `Option.none()` instead of `null`." });
          }
        },
        MemberExpression: (node) => {
          const object = node.object;
          const property = node.property;
          if (object.type === "Identifier" && object.name === "Schema" && ["NullOr", "NullishOr"].includes(property.name)) {
            context.report({
              node,
              message: "Use `Schema.Option(A)`, or `Schema.OptionFromNullOr(A)` to decode a wire format's null."
            });
          }
        }
      })
    },
    "no-switch": {
      create: (context) => ({
        SwitchStatement: (node) => {
          context.report({
            node,
            message: "Dispatch with an exhaustive match (`Match.exhaustive` or the union's `$match`) instead of `switch`."
          });
        }
      })
    },
    "keep-effect-import-names": {
      create: (context) => ({
        ImportDeclaration: (node) => {
          if (!isEffectSource(node.source.value)) {
            return;
          }
          const renamed = node.specifiers.filter((specifier) => specifier.type === "ImportSpecifier" && specifier.imported.name !== specifier.local.name);
          renamed.forEach((specifier) => {
            context.report({
              node: specifier,
              message: `Import \`${specifier.imported.name}\` under its own name; qualify the native one with \`globalThis\`.`
            });
          });
        }
      })
    },
    "no-try-promise": {
      create: (context) => ({
        MemberExpression: (node) => {
          if (isEffectMember(node, ["tryPromise", "promise"])) {
            context.report({
              node,
              message: "Check that no Effect-native alternative exists; otherwise wrap the Promise library once in a service under `adapters/`."
            });
          }
        }
      })
    },
    "no-ternary": {
      create: (context) => ({
        ConditionalExpression: (node) => {
          context.report({ node, message: "Avoid the ternary; prefer an `if` with an early return." });
        }
      })
    },
    "no-nested-yield": {
      create: (context) => ({
        YieldExpression: (node) => {
          if (!isDelegateYield(node)) {
            return;
          }
          const inner = innerYield(node.argument);
          if (inner) {
            context.report({
              node: inner,
              message: "Avoid `yield* (yield* X).y`: yield X into a const first, or yield a one-step accessor such as `X.use((x) => x.y)`."
            });
          }
        }
      })
    },
    "no-tag-compare": {
      create: (context) => ({
        BinaryExpression: (node) => {
          if (!["===", "!==", "==", "!="].includes(node.operator)) {
            return;
          }
          const left = node.left;
          const right = node.right;
          if (isTagRead(left) && isGuardedTag(right) || isTagRead(right) && isGuardedTag(left)) {
            context.report({
              node,
              message: "Use the data type's guard, e.g. `Option.isSome(x)` or `Exit.isSuccess(x)`, instead of comparing `_tag`."
            });
          }
        }
      })
    },
    "no-run-promise": {
      create: (context) => ({
        MemberExpression: (node) => {
          if (isEffectMember(node, RUNNERS)) {
            context.report({
              node,
              message: "Keep the code in Effect and run it once at the entry point; compose with the caller's Effect instead of running it here."
            });
          }
        }
      })
    },
    "bun-serve-idle-timeout": {
      create: (context) => ({
        CallExpression: (node) => {
          const callee = node.callee;
          const isBunServe = callee.type === "MemberExpression" && callee.object.type === "Identifier" && callee.object.name === "Bun" && callee.property.name === "serve";
          const options = node.arguments[0];
          if (!isBunServe || options?.type !== "ObjectExpression") {
            return;
          }
          const keys = options.properties.map((property) => property.key?.name);
          if (!keys.includes("idleTimeout")) {
            context.report({
              node,
              message: "Set `idleTimeout` on Bun.serve: by default Bun resets a request that sends nothing for 10 s, even while its handler runs."
            });
          }
        }
      })
    },
    "effect-fn-return-type": {
      create: (context) => ({
        VariableDeclarator: (node) => {
          const init = node.init;
          if (!isEffectFnCall(init)) {
            return;
          }
          if (node.id.typeAnnotation) {
            context.report({
              node,
              message: "Drop the variable's type; annotate the Effect.fn generator instead: `function* (x: X): Effect.fn.Return<A, E, R>`."
            });
            return;
          }
          const body = effectFnBody(init);
          const annotated = isEffectFnReturn(body?.returnType?.typeAnnotation);
          if (isModuleLevel(node) && !annotated) {
            context.report({
              node,
              message: "Annotate the Effect.fn generator with its return type: `function* (x: X): Effect.fn.Return<A, E, R>`."
            });
          }
        }
      })
    },
    "prefer-effect-fn": {
      create: (context) => {
        const check = (node) => {
          if (isNamedFunction(node) && isEffectGen(returnedExpression(node))) {
            context.report({
              node,
              message: 'Define this function with `Effect.fn("module.name")(function* (...): Effect.fn.Return<A, E, R> { ... })`.'
            });
          }
        };
        return { ArrowFunctionExpression: check, FunctionExpression: check, FunctionDeclaration: check };
      }
    },
    "effect-fn-name": {
      create: (context) => ({
        CallExpression: (node) => {
          if (isEffectFn(node.callee) && !isStringName(node.arguments[0])) {
            context.report({ node, message: 'Name the Effect.fn: `Effect.fn("module.name")(function* ...)`.' });
          }
        }
      })
    },
    "no-effect-suspend": {
      create: (context) => ({
        MemberExpression: (node) => {
          if (isEffectMember(node, ["suspend"])) {
            context.report({
              node,
              message: "Use Effect.fn or Effect.gen; Effect.suspend is for recursion and lazy references only."
            });
          }
        }
      })
    },
    "no-layer-unwrap": {
      create: (context) => ({
        MemberExpression: (node) => {
          if (isNamespaceMember(node, "Layer", ["unwrap"])) {
            context.report({
              node,
              message: "Provide the value as a service and wire it with Layer.provide; Layer.unwrap is for an effect that chooses which layer to build."
            });
          }
        }
      })
    },
    "no-new-error": {
      create: (context) => ({
        NewExpression: (node) => {
          const callee = node.callee;
          if (callee.type === "Identifier" && callee.name === "Error") {
            context.report({
              node,
              message: "Declare a named error class in `errors.ts` and construct it instead of `new Error(...)`."
            });
          }
        }
      })
    },
    "prefer-pipe": {
      create: (context) => ({
        CallExpression: (node) => {
          const callee = node.callee;
          const count = node.arguments.length;
          const dataFirst = isEffectMember(callee, DUAL_OPERATORS) && count === 2 || isEffectMember(callee, UNARY_OPERATORS) && count === 1;
          if (dataFirst) {
            context.report({
              node,
              message: `Apply Effect.${callee.property.name} with \`self.pipe(...)\` instead of the data-first call.`
            });
          }
        }
      })
    }
  }
};
export {
  plugin_default as default
};
