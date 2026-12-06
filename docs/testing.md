# Testing the extension

Run the fast checks first, then the VS Code Extension Host tests:

```sh
npm run test:unit
npm run build
npm test
```

`npm run test:unit` checks tagged-template and cursor-context detection, relative import resolution through defaults and re-exports, expression checks, and component definition offsets. `npm test` opens the pinned VS Code 1.146.0 Extension Development Host and checks activation, HTML directive/event completion, component-member completion, Go to Definition for component/nested-state/loop/imported symbols, imported completion/references/rename/JSDoc diagnostics, segment-specific hover ranges, CSS property completion and hover, ordinary-template isolation, and event-binding diagnostics. The first run downloads the VS Code test runtime. On Windows, a sandbox may need permission to run the downloaded host because Electron's renderer subprocesses use AppContainer isolation.

## Inspect highlighting and embedding manually

Automated Extension Host tests cannot assert TextMate token scopes through the public extension API. Verify those in VS Code itself:

1. Run `npm install`, open this repository in VS Code, and press **F5** to start the Extension Development Host.
2. Open `test/fixtures/scope-inspection.js` in the new window.
3. Run **Developer: Inspect Editor Tokens and Scopes** on the `html` tag, an HTML element name, `@text`, `|`, the `css` tag, a CSS property, and the `${ordinaryMessage}` interpolation.
4. Confirm the HTML and CSS sections have their embedded-language scopes, Udodi directive names/operators have Udodi scopes, and the interpolation returns to JavaScript scopes.
5. Inspect the ordinary `ordinaryMessage` template too; it should have normal JavaScript template scopes and no Udodi-specific completion.
6. In the same fixture, try HTML tag completion/Emmet, matching brackets, HTML comment toggling, and CSS property completion inside their respective tagged templates.
7. Repeat with a `.ts` fixture and a `.tsx` fixture before changing language grammars.

## Manual language-server smoke checks

In the Extension Development Host, verify these editing actions:

- Type `<div @` inside `html` and invoke completion; Udodi directive names should appear.
- Type `@on="cl` and invoke completion; event names including `click` should appear.
- Type `@on="click.pr`; `prevent` should be offered. Check the other core-supported modifiers as well.
- Hover `@text`, `click`, and `.prevent` for their descriptions.
- In `style: css\`...\``, type `displ` in a rule and confirm `display` is suggested; hover `display` in a completed declaration to read its CSS documentation.
- In a CSS template containing `${...}`, confirm CSS completion works around the interpolation while JavaScript completion works inside it.
- In a component with `state() { return { items: [{ label: 'One' }] }; }`, use `<li @for="item index items"><span @text="item."></span><span @text="index"></span></li>`; check `label` completion and hover for `item` and `index` inside the loop.
- Use Go to Definition on a component member, a nested property such as `user.name`, an `@for` item/index reference, and an inferred array item property such as `item.label`; confirm each jumps to its declaration.
- Import a named state factory or methods object from a relative JavaScript file. Confirm its members complete and hover, Go to Definition reaches the exported property, Find All References spans both files, Rename updates both files, and imported JSDoc parameter types produce diagnostics.
- In the same component, add `methods: { getItems() { return [{ label: 'One' }]; } }` and use `@for="item index getItems"`; confirm source completion shows `items` and `getItems`, and `item.label` resolves for the array-returning method.
- Hover `item` and `index` within the `@for` value itself; each should describe the loop item type or zero-based numeric index.
- In `@for="item index list:user."`, invoke completion after the dot and confirm properties from the component's `user` object appear. Repeat with `@on="click.prevent=save:user."`.
- Hover `click` and `.prevent` independently in an `@on` value; each should describe the DOM event or modifier behavior.
- Try `@text="user.missing"`, call an object as `user:items`, use a string where `@if` expects a boolean, and use a non-array source in `@for`; check that known invalid expressions receive diagnostics while valid nested paths do not.
- Use `@on="click"` to see the conservative missing-`=` warning, then change it to `@on="click=save"` and confirm the warning clears.
- Put the same `@` inside an ordinary JavaScript template literal; Udodi completion should not appear.
- Place the cursor in `${...}` within `html`; JavaScript completion should take over.

## Ready-to-advance gate

Before adding component-aware semantic features, require the unit suite, Extension Host suite, build checks, and the manual scope/embedding inspection above to pass. Record any unsupported syntax from a real Udodi project as a fixture so the parser and editor behavior can be extended from examples that are known to be valid.
