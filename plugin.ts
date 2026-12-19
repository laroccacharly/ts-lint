// oxlint JS plugin with rules for Effect TypeScript code.

interface Node {
  readonly type: string
  readonly [key: string]: Node | readonly Node[] | string | boolean | number | null | undefined
}

interface Context {
  report: (descriptor: { node: object; message: string }) => void
}

const isEffectFn = (node: Node | undefined): boolean =>
  node?.type === "MemberExpression" &&
  (node.object as Node).type === "Identifier" &&
  (node.object as Node).name === "Effect" &&
  (node.property as Node).type === "Identifier" &&
  (node.property as Node).name === "fn"

// `Effect.fn("name")(function* ...)` or `Effect.fn(function* ...)`.
const isEffectFnCall = (node: Node | null | undefined): boolean => {
  if (node?.type !== "CallExpression") {
    return false
  }
  const callee = node.callee as Node
  return isEffectFn(callee) || (callee.type === "CallExpression" && isEffectFn(callee.callee as Node))
}

// `Effect.fn.Return<...>`, the return type of an Effect.fn generator.
const isEffectFnReturn = (annotation: Node | undefined): boolean => {
  if (annotation?.type !== "TSTypeReference") {
    return false
  }
  const name = annotation.typeName as Node
  const left = name.left as Node | undefined
  return (
    name.type === "TSQualifiedName" &&
    (name.right as Node).name === "Return" &&
    left?.type === "TSQualifiedName" &&
    (left.left as Node).type === "Identifier" &&
    (left.left as Node).name === "Effect" &&
    (left.right as Node).name === "fn"
  )
}

// The generator body of `Effect.fn("name")(function* ...)` or `Effect.fn(function* ...)`.
const effectFnBody = (call: Node): Node | undefined =>
  (call.arguments as readonly Node[]).find(
    (argument) => argument.type === "FunctionExpression" && argument.generator === true,
  )

// `Effect.gen(...)`, or `Effect.gen(...).pipe(...)`.
const isEffectGen = (node: Node | null | undefined): boolean => {
  if (node?.type !== "CallExpression") {
    return false
  }
  const callee = node.callee as Node
  if (isEffectMember(callee, ["gen"])) {
    return true
  }
  return (
    callee.type === "MemberExpression" &&
    (callee.property as Node).name === "pipe" &&
    isEffectGen(callee.object as Node)
  )
}

// What a function returns when its body is one expression: `(x) => e` or `(x) => { return e }`.
const returnedExpression = (fn: Node): Node | undefined => {
  const body = fn.body as Node
  if (body.type !== "BlockStatement") {
    return body
  }
  const statements = body.body as readonly Node[]
  const only = statements[0]
  if (statements.length !== 1 || only?.type !== "ReturnStatement") {
    return undefined
  }
  return only.argument as Node | undefined
}

// A function with a name of its own: a declaration, a variable, a property or a method. A callback passed
// as an argument has none.
const isNamedFunction = (fn: Node): boolean => {
  if (fn.type === "FunctionDeclaration") {
    return true
  }
  const parent = fn.parent as Node
  return ["VariableDeclarator", "Property", "PropertyDefinition", "MethodDefinition"].includes(parent.type)
}

// A variable declared at the top of a module, exported or not.
const isModuleLevel = (declarator: Node): boolean => {
  const owner = (declarator.parent as Node).parent as Node
  return (
    owner.type === "Program" || (owner.type === "ExportNamedDeclaration" && (owner.parent as Node).type === "Program")
  )
}

// Dual Effect operators whose data-last form takes one argument, so two arguments mean the data-first form.
const DUAL_OPERATORS = [
  "map",
  "flatMap",
  "as",
  "mapError",
  "tap",
  "tapError",
  "andThen",
  "catch",
  "catchTags",
  "ensuring",
]
// Effect operators that only have the data-first form, so calling them at all applies them to their argument.
const UNARY_OPERATORS = ["orDie", "asVoid", "scoped", "flatten", "exit", "result", "option", "timed"]

// `<namespace>.<name>` for one of `names`, e.g. `Layer.unwrap`.
const isNamespaceMember = (node: Node, namespace: string, names: readonly string[]): boolean =>
  node.type === "MemberExpression" &&
  (node.object as Node).type === "Identifier" &&
  (node.object as Node).name === namespace &&
  (node.property as Node).type === "Identifier" &&
  names.includes((node.property as Node).name as string)

// `Effect.<name>` for one of `names`.
const isEffectMember = (node: Node, names: readonly string[]): boolean => isNamespaceMember(node, "Effect", names)

// `cause: unknown`, as a parameter, a property or an optional field.
const isCauseAnnotation = (node: Node): boolean => {
  const annotation = node.parent as Node | undefined
  if (annotation?.type !== "TSTypeAnnotation") {
    return false
  }
  const owner = annotation.parent as Node | undefined
  if (owner?.type === "Identifier") {
    return owner.name === "cause"
  }
  const key = owner?.key as Node | undefined
  return key?.type === "Identifier" && key.name === "cause"
}

// Tags of the data types that come with guards: `Option.isSome`, `Either.isLeft`, `Exit.isSuccess`, ...
const GUARDED_TAGS = ["Some", "None", "Left", "Right", "Success", "Failure"]

const RUNNERS = [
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
  "runCallbackWith",
]

const isTagRead = (node: Node): boolean =>
  node.type === "MemberExpression" &&
  (node.property as Node).type === "Identifier" &&
  (node.property as Node).name === "_tag"

const isGuardedTag = (node: Node): boolean => node.type === "Literal" && GUARDED_TAGS.includes(node.value as string)

const isDelegateYield = (node: Node | undefined): boolean => node?.type === "YieldExpression" && node.delegate === true

// The `yield*` an expression starts from through member reads and calls, e.g. `yield* X` in `(yield* X).y` or
// `(yield* X).f(a)`.
const innerYield = (node: Node): Node | undefined => {
  if (isDelegateYield(node)) {
    return node
  }
  if (node.type === "MemberExpression") {
    return innerYield(node.object as Node)
  }
  if (node.type === "CallExpression") {
    return innerYield(node.callee as Node)
  }
  if (node.type === "ChainExpression" || node.type === "ParenthesizedExpression") {
    return innerYield(node.expression as Node)
  }
  return undefined
}

const isComparison = (node: Node): boolean =>
  node.type === "BinaryExpression" && ["===", "!==", "==", "!="].includes(node.operator as string)

// `effect`, `effect/*` and `@effect/*`.
const isEffectSource = (source: string): boolean =>
  source === "effect" || source.startsWith("effect/") || source.startsWith("@effect/")

const isStringName = (node: Node | undefined): boolean =>
  (node?.type === "Literal" && typeof node.value === "string") || node?.type === "TemplateLiteral"

export default {
  meta: { name: "ts-lint" },
  rules: {
    // `unknown` in a type erases what callers can use, e.g. a service method declared `Effect<unknown>`
    // while its implementation returns a value. Prefer the real type, or `void` when nothing is returned.
    // A `cause` is exempt: it holds a thrown value, which has no narrower type.
    "no-unknown": {
      create: (context: Context) => ({
        TSUnknownKeyword: (node: Node) => {
          if (!isCauseAnnotation(node)) {
            context.report({ node, message: "Avoid `unknown`; use the real type, or `void` when nothing is returned." })
          }
        },
      }),
    },
    // Absence is an Option, not `undefined`: no `| undefined` types and no `undefined` values.
    // Comparing with `undefined` stays allowed, to read optional fields and non-Effect APIs at the boundary.
    "no-undefined": {
      create: (context: Context) => ({
        TSUndefinedKeyword: (node: object) => {
          context.report({ node, message: "Use `Option<A>` instead of `A | undefined`." })
        },
        Identifier: (node: Node) => {
          if (node.name !== "undefined") {
            return
          }
          if (!isComparison(node.parent as Node)) {
            context.report({ node, message: "Use `Option.none()` instead of `undefined`." })
          }
        },
      }),
    },
    // Absence is an Option, not `null` either: no `| null` types, `null` values or `Schema.NullOr`. A wire or storage
    // format that needs its null lives under `adapters/`, where the shared config turns this rule off, and becomes an
    // Option where it enters the app. Comparing with `null` stays allowed, to read non-Effect APIs at the boundary.
    "no-null": {
      create: (context: Context) => ({
        TSNullKeyword: (node: object) => {
          context.report({ node, message: "Use `Option<A>` instead of `A | null`." })
        },
        Literal: (node: Node) => {
          if (node.raw === "null" && !isComparison(node.parent as Node)) {
            context.report({ node, message: "Use `Option.none()` instead of `null`." })
          }
        },
        MemberExpression: (node: Node) => {
          const object = node.object as Node
          const property = node.property as Node
          if (
            object.type === "Identifier" &&
            object.name === "Schema" &&
            ["NullOr", "NullishOr"].includes(property.name as string)
          ) {
            context.report({
              node,
              message: "Use `Schema.Option(A)`, or `Schema.OptionFromNullOr(A)` to decode a wire format's null.",
            })
          }
        },
      }),
    },
    // `switch` is not exhaustive: a new variant falls through to `default` or to nothing. `Match.exhaustive`, or a
    // union's `$match`, fails to compile until every case is handled.
    "no-switch": {
      create: (context: Context) => ({
        SwitchStatement: (node: object) => {
          context.report({
            node,
            message:
              "Dispatch with an exhaustive match (`Match.exhaustive` or the union's `$match`) instead of `switch`.",
          })
        },
      }),
    },
    // `import { Array as EArray } from "effect"` makes every call site spell Effect's module differently than the docs.
    // Keep Effect's name and qualify the native one instead: `globalThis.Array`.
    "keep-effect-import-names": {
      create: (context: Context) => ({
        ImportDeclaration: (node: Node) => {
          if (!isEffectSource((node.source as Node).value as string)) {
            return
          }
          const renamed = (node.specifiers as readonly Node[]).filter(
            (specifier) =>
              specifier.type === "ImportSpecifier" &&
              (specifier.imported as Node).name !== (specifier.local as Node).name,
          )
          renamed.forEach((specifier) => {
            context.report({
              node: specifier,
              message: `Import \`${(specifier.imported as Node).name as string}\` under its own name; qualify the native one with \`globalThis\`.`,
            })
          })
        },
      }),
    },
    // Effect.tryPromise and Effect.promise wrap a Promise-based API; an Effect-native one (HttpClient, FileSystem, Stdio, ...)
    // often exists already. Otherwise the library is wrapped once in a service under `adapters/`, where the shared config
    // turns this rule off.
    "no-try-promise": {
      create: (context: Context) => ({
        MemberExpression: (node: Node) => {
          if (isEffectMember(node, ["tryPromise", "promise"])) {
            context.report({
              node,
              message:
                "Check that no Effect-native alternative exists; otherwise wrap the Promise library once in a service under `adapters/`.",
            })
          }
        },
      }),
    },
    // `a ? b : c` hides branching inside an expression; an `if` with an early return keeps each branch on its own lines.
    "no-ternary": {
      create: (context: Context) => ({
        ConditionalExpression: (node: object) => {
          context.report({ node, message: "Avoid the ternary; prefer an `if` with an early return." })
        },
      }),
    },
    // `yield* (yield* Settings).get` runs two steps in one expression: get the service, then run its effect. Yield the
    // service into a const when the function uses it more than once, or export a one-step accessor next to the service,
    // `export const currentConfig = Settings.use((settings) => settings.get)`, and `yield* currentConfig`.
    "no-nested-yield": {
      create: (context: Context) => ({
        YieldExpression: (node: Node) => {
          if (!isDelegateYield(node)) {
            return
          }
          const inner = innerYield(node.argument as Node)
          if (inner) {
            context.report({
              node: inner,
              message:
                "Avoid `yield* (yield* X).y`: yield X into a const first, or yield a one-step accessor such as `X.use((x) => x.y)`.",
            })
          }
        },
      }),
    },
    // `x._tag === "Some"` restates what `Option.isSome(x)` (or `Either.isLeft`, `Exit.isSuccess`, ...) says,
    // and the guard narrows the type without depending on the tag's spelling.
    "no-tag-compare": {
      create: (context: Context) => ({
        BinaryExpression: (node: Node) => {
          if (!["===", "!==", "==", "!="].includes(node.operator as string)) {
            return
          }
          const left = node.left as Node
          const right = node.right as Node
          if ((isTagRead(left) && isGuardedTag(right)) || (isTagRead(right) && isGuardedTag(left))) {
            context.report({
              node,
              message:
                "Use the data type's guard, e.g. `Option.isSome(x)` or `Exit.isSuccess(x)`, instead of comparing `_tag`.",
            })
          }
        },
      }),
    },
    // Running an Effect inside the program splits it in two runtimes: errors become rejected Promises, and
    // interruption, services and tracing stop at the boundary. Run Effects once, at the entry point (BunRuntime.runMain);
    // the shared config allows it in tests.
    "no-run-promise": {
      create: (context: Context) => ({
        MemberExpression: (node: Node) => {
          if (isEffectMember(node, RUNNERS)) {
            context.report({
              node,
              message:
                "Keep the code in Effect and run it once at the entry point; compose with the caller's Effect instead of running it here.",
            })
          }
        },
      }),
    },
    // Bun closes an HTTP request that has sent nothing for 10 seconds, including one whose handler is still working,
    // so a slow upstream call fails in the client with a reset rather than the handler's own timeout or error.
    "bun-serve-idle-timeout": {
      create: (context: Context) => ({
        CallExpression: (node: Node) => {
          const callee = node.callee as Node
          const isBunServe =
            callee.type === "MemberExpression" &&
            (callee.object as Node).type === "Identifier" &&
            (callee.object as Node).name === "Bun" &&
            (callee.property as Node).name === "serve"
          const options = (node.arguments as readonly Node[])[0]
          if (!isBunServe || options?.type !== "ObjectExpression") {
            return
          }
          const keys = (options.properties as readonly Node[]).map(
            (property) => (property.key as Node | undefined)?.name,
          )
          if (!keys.includes("idleTimeout")) {
            context.report({
              node,
              message:
                "Set `idleTimeout` on Bun.serve: by default Bun resets a request that sends nothing for 10 s, even while its handler runs.",
            })
          }
        },
      }),
    },
    // A module-level Effect.fn states what it succeeds with, how it fails and what it needs, so a change to any of them
    // is a type error at the definition rather than a surprise at the call site. The annotation goes on the generator,
    // `function* (x: X): Effect.fn.Return<A, E, R>`, so the parameters are typed once. Omitted E and R default to never.
    // A local Effect.fn, such as a service method built inside a layer, is checked by the type it is given there.
    "effect-fn-return-type": {
      create: (context: Context) => ({
        VariableDeclarator: (node: Node) => {
          const init = node.init as Node | null
          if (!isEffectFnCall(init)) {
            return
          }
          if ((node.id as Node).typeAnnotation) {
            context.report({
              node,
              message:
                "Drop the variable's type; annotate the Effect.fn generator instead: `function* (x: X): Effect.fn.Return<A, E, R>`.",
            })
            return
          }
          const body = effectFnBody(init as Node)
          const annotated = isEffectFnReturn((body?.returnType as Node | undefined)?.typeAnnotation as Node | undefined)
          if (isModuleLevel(node) && !annotated) {
            context.report({
              node,
              message:
                "Annotate the Effect.fn generator with its return type: `function* (x: X): Effect.fn.Return<A, E, R>`.",
            })
          }
        },
      }),
    },
    // A named function returning Effect.gen is what Effect.fn is for: it adds a tracing span and a stack frame named
    // after the function, and reuses one generator body instead of building a closure per call. Effect.gen stays for
    // Effect values (constants, Layer bodies) and for callbacks passed as arguments.
    "prefer-effect-fn": {
      create: (context: Context) => {
        const check = (node: Node) => {
          if (isNamedFunction(node) && isEffectGen(returnedExpression(node))) {
            context.report({
              node,
              message:
                'Define this function with `Effect.fn("module.name")(function* (...): Effect.fn.Return<A, E, R> { ... })`.',
            })
          }
        }
        return { ArrowFunctionExpression: check, FunctionExpression: check, FunctionDeclaration: check }
      },
    },
    // The name is the span and the stack frame a failure points at; an unnamed Effect.fn shows up as an anonymous frame.
    "effect-fn-name": {
      create: (context: Context) => ({
        CallExpression: (node: Node) => {
          if (isEffectFn(node.callee as Node) && !isStringName((node.arguments as readonly Node[])[0])) {
            context.report({ node, message: 'Name the Effect.fn: `Effect.fn("module.name")(function* ...)`.' })
          }
        },
      }),
    },
    // Effect.suspend defers building an Effect; with branching inside, Effect.fn or Effect.gen say the same with `yield*`
    // and `return`. Keep it, behind a disable comment, for recursion or a reference that must be read lazily.
    "no-effect-suspend": {
      create: (context: Context) => ({
        MemberExpression: (node: Node) => {
          if (isEffectMember(node, ["suspend"])) {
            context.report({
              node,
              message: "Use Effect.fn or Effect.gen; Effect.suspend is for recursion and lazy references only.",
            })
          }
        },
      }),
    },
    // Layer.unwrap mostly feeds an effect's result to a layer as an argument, which hides a dependency: make the value a
    // service, read it with `yield*` in the layer, and wire it with Layer.provide. Keep it, behind a disable comment,
    // when the effect chooses which layer to build, such as an implementation picked from Config.
    "no-layer-unwrap": {
      create: (context: Context) => ({
        MemberExpression: (node: Node) => {
          if (isNamespaceMember(node, "Layer", ["unwrap"])) {
            context.report({
              node,
              message:
                "Provide the value as a service and wire it with Layer.provide; Layer.unwrap is for an effect that chooses which layer to build.",
            })
          }
        },
      }),
    },
    // A bare Error carries only a message, so a failure or a defect cannot be told apart by type. Each one gets a named
    // error class in `errors.ts`, where the shared config turns this rule off.
    "no-new-error": {
      create: (context: Context) => ({
        NewExpression: (node: Node) => {
          const callee = node.callee as Node
          if (callee.type === "Identifier" && callee.name === "Error") {
            context.report({
              node,
              message: "Declare a named error class in `errors.ts` and construct it instead of `new Error(...)`.",
            })
          }
        },
      }),
    },
    // Operators are applied with `.pipe(...)`, never data-first, so a chain reads the same everywhere: the subject first,
    // then each step in order.
    "prefer-pipe": {
      create: (context: Context) => ({
        CallExpression: (node: Node) => {
          const callee = node.callee as Node
          const count = (node.arguments as readonly Node[]).length
          const dataFirst =
            (isEffectMember(callee, DUAL_OPERATORS) && count === 2) ||
            (isEffectMember(callee, UNARY_OPERATORS) && count === 1)
          if (dataFirst) {
            context.report({
              node,
              message: `Apply Effect.${(callee.property as Node).name as string} with \`self.pipe(...)\` instead of the data-first call.`,
            })
          }
        },
      }),
    },
  },
}
