const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');
const {
	componentForTemplate,
	componentDefinitions,
	componentOptionBindings
} = require('./components');

const SCRIPT_EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'];

/**
 * Resolves statically imported component options to their exported declarations.
 * Relative imports, default imports, named re-exports, and star re-exports are
 * supported. Package imports and ambiguous namespace imports remain unresolved.
 *
 * @param {string} source Source text containing the Udodi component.
 * @param {string} uri File URI for `source`.
 * @param {number} [offset=source.length] Template offset used to select its component.
 * @param {(uri: string) => string | undefined} [readSource] Optional source reader,
 *   typically used to provide open editor buffers before reading from disk.
 * @returns {Array<{
 *   namespace: string,
 *   localName: string,
 *   importedName: string,
 *   uri: string,
 *   exportStart: number,
 *   exportEnd: number,
 *   initializerStart: number,
 *   initializer: string,
 *   members: Array<object>,
 *   definitions: Array<object>,
 *   source: string
 * }>} Imported component options and their resolved declaration metadata.
 */
function importedComponentOptions(source, uri, offset = source.length, readSource = readDiskSource) {
	if (!uri?.startsWith('file:')) return [];

	const read = targetUri => readSource(targetUri) ?? readDiskSource(targetUri);
	const imports = parseImports(source);
	const result = [];

	for (const binding of componentOptionBindings(source, offset)) {
		const imported = imports.find(item => item.localName === binding.localName);
		if (!imported || !imported.module.startsWith('.')) continue;

		const targetUri = resolveModule(uri, imported.module, read);
		if (!targetUri) continue;

		const declaration = resolveExport(targetUri, imported.importedName, read);
		if (!declaration) continue;

		const virtual = `createComponent({ ${binding.namespace}: ${declaration.initializer}, template: html\` \` })`;
		const members = componentForTemplate(virtual, virtual.indexOf('html`') + 5) || [];
		const initializerOffset = virtual.indexOf(declaration.initializer);
		const definitions = componentDefinitions(virtual).map(item => ({
			...item,
			start: declaration.initializerStart + item.start - initializerOffset,
			end: declaration.initializerStart + item.end - initializerOffset,
			entryStart: declaration.initializerStart + item.entryStart - initializerOffset,
			entryEnd: declaration.initializerStart + item.entryEnd - initializerOffset
		}));

		result.push({
			...binding,
			importedName: imported.importedName,
			uri: declaration.uri,
			exportStart: declaration.start,
			exportEnd: declaration.end,
			initializerStart: declaration.initializerStart,
			initializer: declaration.initializer,
			members,
			definitions,
			source: declaration.source
		});
	}

	return result;
}

/**
 * Compatibility wrapper for callers that only need import declarations.
 *
 * @param {string} source ES module source text.
 * @returns {Array<{importedName: string, localName: string, module: string}>}
 *   Parsed named and default import bindings.
 */
function parseNamedImports(source) {
	return parseImports(source);
}

/**
 * Parses statically analyzable named and default ES module imports.
 * Namespace imports are omitted because the component option parser cannot
 * determine which namespace property supplies the imported value.
 *
 * @param {string} source Host module source.
 * @returns {Array<{importedName: string, localName: string, module: string}>} Import bindings.
 */
function parseImports(source) {
	const imports = [];
	const pattern = /\bimport\s+(?!\s*\()((?:[\w$]+\s*,\s*)?(?:\{[^}]*\}|[\w$]+))\s+from\s*(['"])([^'"]+)\2/g;
	let match;

	while ((match = pattern.exec(source))) {
		let clause = match[1].trim().replace(/^type\s+/, '');
		const named = clause.match(/\{([^}]*)\}/);

		if (named) {
			for (const item of named[1].split(',')) {
				const specifier = item.trim()
					.replace(/^type\s+/, '')
					.match(/^([\w$]+)(?:\s+as\s+([\w$]+))?$/);

				if (!specifier) continue;

				imports.push({
					importedName: specifier[1],
					localName: specifier[2] || specifier[1],
					module: match[3]
				});
			}

			clause = clause.slice(0, named.index).replace(/,\s*$/, '').trim();
		}

		const defaultImport = clause.match(/^([\w$]+)$/);
		if (defaultImport) {
			imports.push({
				importedName: 'default',
				localName: defaultImport[1],
				module: match[3]
			});
		}
	}

	return imports;
}

/**
 * Resolves a relative module specifier using supported script extensions and
 * directory index files. A candidate is accepted when the source reader can
 * provide its contents.
 *
 * @param {string} uri File URI of the importing module.
 * @param {string} specifier Relative module specifier.
 * @param {(uri: string) => string | undefined} readSource Source reader used to
 *   check candidate files.
 * @returns {string | undefined} Resolved file URI, if a candidate exists.
 */
function resolveModule(uri, specifier, readSource) {
	const base = path.resolve(path.dirname(fileURLToPath(uri)), specifier);
	const candidates = path.extname(base)
		? [base]
		: [
			base,
			...SCRIPT_EXTENSIONS.map(extension => `${base}${extension}`),
			...SCRIPT_EXTENSIONS.map(extension => path.join(base, `index${extension}`))
		];

	for (const candidate of candidates) {
		const candidateUri = pathToFileURL(candidate).href;
		if (readSource(candidateUri) != null) return candidateUri;
	}

	return undefined;
}

/**
 * Finds a supported direct export declaration and its initializer expression.
 * Supports named function and variable exports, plus default function or value
 * exports. Re-export declarations are followed separately by {@link resolveExport}.
 *
 * @param {string} source Module source text.
 * @param {string} name Exported name, or `default` for the default export.
 * @returns {{start: number, end: number, initializerStart: number, initializer: string} | undefined}
 *   Declaration and initializer offsets, or undefined when unsupported.
 */
function findExport(source, name) {
	if (name === 'default') {
		const declaration = /\bexport\s+default\s+/g.exec(source);
		if (!declaration) return undefined;

		const initializerStart = declaration.index + declaration[0].length;
		const functionMatch = /^(?:async\s+)?function\b/.exec(source.slice(initializerStart));

		if (functionMatch) {
			const bodyOpen = source.indexOf('{', initializerStart + functionMatch[0].length);
			const bodyEnd = bodyOpen >= 0 ? matching(source, bodyOpen) : -1;

			if (bodyEnd >= 0) {
				return {
					start: declaration.index,
					end: bodyEnd + 1,
					initializerStart,
					initializer: source.slice(initializerStart, bodyEnd + 1).trim()
				};
			}
		}

		let end = expressionEnd(source, initializerStart);
		while (end > initializerStart && /\s/.test(source[end - 1])) end--;

		if (end > initializerStart) {
			const actualStart = initializerStart + source.slice(initializerStart, end).search(/\S/);
			return {
				start: declaration.index,
				end,
				initializerStart: actualStart,
				initializer: source.slice(actualStart, end).trim()
			};
		}

		return undefined;
	}

	const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const functionPattern = new RegExp(`\\bexport\\s+(?:default\\s+)?(?:async\\s+)?function\\s+${escaped}\\s*\\(`, 'g');
	const fn = functionPattern.exec(source);

	if (fn) {
		const functionOffset = fn[0].indexOf('function');
		const bodyOpen = source.indexOf('{', fn.index + fn[0].length);
		const bodyEnd = bodyOpen >= 0 ? matching(source, bodyOpen) : -1;

		if (bodyEnd >= 0) {
			return {
				start: fn.index,
				end: bodyEnd + 1,
				initializerStart: fn.index + functionOffset,
				initializer: source.slice(fn.index + functionOffset, bodyEnd + 1)
			};
		}
	}

	const variablePattern = new RegExp(`\\bexport\\s+(?:const|let|var)\\s+${escaped}\\s*=`, 'g');
	const variable = variablePattern.exec(source);
	if (!variable) return undefined;

	const initializerStart = variable.index + variable[0].length;
	let end = expressionEnd(source, initializerStart);
	while (end > initializerStart && /\s/.test(source[end - 1])) end--;
	if (end <= initializerStart) return undefined;

	const actualStart = initializerStart + source.slice(initializerStart, end).search(/\S/);
	return {
		start: variable.index,
		end,
		initializerStart: actualStart,
		initializer: source.slice(actualStart, end).trim()
	};
}

/**
 * Resolves an export through supported direct, named re-export, and star
 * re-export declarations. The visited set prevents cycles across modules.
 *
 * @param {string} uri File URI of the module to inspect.
 * @param {string} name Export name to resolve.
 * @param {(uri: string) => string | undefined} read Source reader.
 * @param {Set<string>} [visited] Module and export pairs already examined.
 * @returns {(ReturnType<typeof findExport> & {uri: string, source: string}) | undefined}
 *   Resolved declaration, source text, and containing module URI.
 */
function resolveExport(uri, name, read, visited = new Set()) {
	const key = `${uri}#${name}`;
	if (visited.has(key)) return undefined;
	visited.add(key);

	const source = read(uri);
	if (source == null) return undefined;

	const direct = findExport(source, name);
	if (direct) return { ...direct, uri, source };

	const namedReexports = /\bexport\s*\{([^}]+)\}\s*from\s*(['"])([^'"]+)\2/g;
	let match;

	while ((match = namedReexports.exec(source))) {
		for (const specifierText of match[1].split(',')) {
			const specifier = specifierText.trim().match(/^([\w$]+)(?:\s+as\s+([\w$]+))?$/);
			if (!specifier || (specifier[2] || specifier[1]) !== name) continue;

			const nextUri = resolveModule(uri, match[3], read);
			if (!nextUri) continue;

			const resolved = resolveExport(nextUri, specifier[1], read, visited);
			if (resolved) return resolved;
		}
	}

	if (name !== 'default') {
		const starReexports = /\bexport\s*\*\s*from\s*(['"])([^'"]+)\1/g;

		while ((match = starReexports.exec(source))) {
			const nextUri = resolveModule(uri, match[2], read);
			if (!nextUri) continue;

			const resolved = resolveExport(nextUri, name, read, visited);
			if (resolved) return resolved;
		}
	}

	return undefined;
}

/**
 * Finds a matching closing brace while skipping quoted strings and comments.
 *
 * @param {string} source Source text to scan.
 * @param {number} open Offset of the opening brace.
 * @returns {number} Matching closing-brace offset, or -1 when unmatched.
 */
function matching(source, open) {
	let depth = 0;
	let quote = '';

	for (let i = open; i < source.length; i++) {
		const char = source[i];

		if (quote) {
			if (char === '\\') i++;
			else if (char === quote) quote = '';
			continue;
		}

		if (char === '"' || char === "'" || char === '`') {
			quote = char;
			continue;
		}

		if (char === '/' && source[i + 1] === '/') {
			const end = source.indexOf('\n', i);
			i = end < 0 ? source.length : end;
			continue;
		}

		if (char === '/' && source[i + 1] === '*') {
			const end = source.indexOf('*/', i + 2);
			i = end < 0 ? source.length : end + 1;
			continue;
		}

		if (char === '{') depth++;
		else if (char === '}' && --depth === 0) return i;
	}

	return -1;
}

/**
 * Finds the end of an initializer expression, stopping at a top-level comma or
 * semicolon while skipping quoted strings and comments.
 *
 * @param {string} source Source text to scan.
 * @param {number} start Offset where the initializer begins.
 * @returns {number} Offset of the terminating separator or end of source.
 */
function expressionEnd(source, start) {
	const stack = [];
	let quote = '';

	for (let i = start; i < source.length; i++) {
		const char = source[i];

		if (quote) {
			if (char === '\\') i++;
			else if (char === quote) quote = '';
			continue;
		}

		if (char === '"' || char === "'" || char === '`') {
			quote = char;
			continue;
		}

		if (char === '/' && source[i + 1] === '/') {
			const end = source.indexOf('\n', i);
			i = end < 0 ? source.length : end;
			continue;
		}

		if (char === '/' && source[i + 1] === '*') {
			const end = source.indexOf('*/', i + 2);
			i = end < 0 ? source.length : end + 1;
			continue;
		}

		if ('([{'.includes(char)) stack.push(char);
		else if (')]}'.includes(char)) stack.pop();
		else if ((char === ';' || char === ',') && stack.length === 0) return i;
	}

	return source.length;
}

/**
 * Reads a file URI from disk as UTF-8 text.
 *
 * @param {string} uri File URI to read.
 * @returns {string | undefined} File contents, or undefined when it cannot be read.
 */
function readDiskSource(uri) {
	try {
		return fs.readFileSync(fileURLToPath(uri), 'utf8');
	} catch {
		return undefined;
	}
}

module.exports = {
	importedComponentOptions,
	parseNamedImports,
	parseImports,
	findExport,
	resolveExport,
	resolveModule
};
