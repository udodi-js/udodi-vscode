# Architecture

The extension keeps JavaScript and TypeScript as the host languages. Two TextMate injections recognize `html` and `css` tagged templates and embed HTML or CSS. Ordinary template literals are not registered as Udodi regions.

The extension starts `server/server.js` as an IPC language server through `vscode-languageclient`. It uses Microsoft's `vscode-css-languageservice` for CSS completion and documentation hover inside `css` tagged templates. CSS template interpolation is masked without shifting offsets, and JavaScript interpolation positions are left to the host language service. The same server provides Udodi-aware completion, hover, definition, references, rename, and diagnostics in HTML template values.

Rename is also registered from `extension.js` as a dedicated `RenameProvider` that forwards to the language server. That allows Udodi-aware renames (component members, nested state properties, and `@for` variables, including template references) to compete fairly with the built-in JavaScript/TypeScript rename provider.

## DSL model

Directive names and descriptions are centralized in `language/directives.js`. Event names and runtime-supported modifiers are listed in `language/events.js`; the modifier list follows `packages/core/modifiers.js` in the Udodi runtime. The public event form (`click.prevent=save`) is also the form the LSP completes and checks. The runtime adapts that shorthand in `packages/runtime/bindDOM.js` before passing `on[click.prevent]=save` to the core parser. DSL forms follow the public template docs: paths (`user.name`), colon calls (`formatDate:createdAt`), pipelines (`name | capitalise`), conditionals (`active=>'yes'`), named bindings, and list declarations.

The extension does not load files from the runtime repository. The core parser and evaluator are private implementation modules and are not a supported editor API. The metadata is therefore checked against public documentation and the runtime's documented modifier set, avoiding an extension that only works when both repositories are checked out side by side.

## Current server features

- Directive completions after `@` in an HTML tag.
- Event names and modifiers in `@on` values.
- CSS property, value, selector, and at-rule completion plus CSS documentation hover in `css` templates.
- Hover descriptions for directives, known DOM events, and supported modifiers.
- Completion and hover for same-file component state, computed values, and methods.
- Path-segment hover: in expressions such as `user.name`, each segment has its own range and reports the type of that segment (object vs nested property).
- Go to Definition and Peek Definition for same-file and import-resolved component members and nested statically declared state properties. Definition results use `LocationLink` so Peek can highlight the origin segment and show the full multi-line property or method entry as context.
- Go to Definition from loop item and index references to their `@for` declarations, and from statically inferred item properties to array-literal object fields.
- Nested object-state completion and hover, such as `user.` suggesting the declared properties of `user`.
- `@for` source completions for component paths and functions, with array sources ranked first; loop item and index names are available for completion and hover inside the repeated element.
- Loop item property completion and hover when a source array or array-returning function has a statically readable object element shape.
- Rename and Find All References for component members (state, computed, methods), nested state properties, and `@for` item/index variables. Imported members are matched through relative default or named imports and their resolved exports, including named and star re-export chains; edits span workspace files. For `@on`, only the handler after `=` is treated as a renamable symbol.
- Error diagnostics for root component keys that collide across state, computed values, and methods, or use a runtime-reserved name.
- Static expression diagnostics for known missing object properties, non-callable values, likely function arity errors, and incompatible known result types for boolean and array directives.
- Warning for a completed `@on` binding without `=`.
- Event and modifier hover descriptions, plus completion and hover inside colon-call arguments.

Component and loop analysis is static and limited to declarations, array literals, and return expressions the server can read. Imported-symbol analysis resolves relative JavaScript and TypeScript default and named imports, following named and star re-exports to exported function and variable declarations. It does not resolve package imports, TypeScript path mappings, CommonJS, or dynamic imports. Workspace reference and rename scans skip dependency and generated folders and inspect up to 2,500 JavaScript and TypeScript files. Loop variables remain available even when the source type is unknown, but their item properties cannot be suggested or navigated to without a readable item shape. Dynamic expressions and STDLIB helper implementations are not resolved to runtime source. Static expression checks report definite errors when the source shape is known and warnings for unresolved references that may be dynamic. Incomplete templates do not receive template syntax diagnostics; component key diagnostics are reported for statically analyzable component declarations.

## Module layout

| Path | Role |
|------|------|
| `extension.js` | Activates the language client; registers a dedicated rename provider that calls the server. |
| `server/server.js` | LSP server: completion, hover, definition, references, rename, diagnostics, CSS embedding. |
| `language/context.js` | Tagged-template discovery, cursor context, `@for` scopes, CSS interpolation masking. |
| `language/components.js` | Static extraction of `createComponent` state, computed, and methods (including nested state and entry ranges for peek). |
| `language/project.js` | Resolves relative default and named imports plus named and star re-exports to component option declarations. |
| `language/type-checker.js` | Expression and event-handler checks used by diagnostics. |
| `language/directives.js` | Directive names and descriptions. |
| `language/events.js` | DOM events and `@on` modifiers. |
| `language/stdlib.js` | Public stdlib helpers for completion and hover. |
