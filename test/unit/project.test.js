const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const test = require('node:test');
const { importedComponentOptions } = require('../../language/project');

test('resolves named relative state and methods imports with source definitions and JSDoc types', async () => {
	const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'udodi-project-test-'));
	try {
		const modulePath = path.join(directory, 'members.js');
		const hostPath = path.join(directory, 'view.js');
		const moduleSource = `export function createState() { return { user: { name: 'Ada' } }; }
export const handlers = {
	/** @param {string} message */
	save(event, message) {},
};`;
		const hostSource = `import { createState as stateFactory, handlers } from './members';
createComponent({ state: stateFactory, methods: handlers, template: html\`<p @text="user.name"></p>\` });`;
		await fs.writeFile(modulePath, moduleSource, 'utf8');
		const offset = hostSource.indexOf('@text');
		const uri = pathToFileURL(hostPath).href;
		const options = importedComponentOptions(hostSource, uri, offset);

		assert.equal(options.length, 2);
		const state = options.find(option => option.namespace === 'state');
		const methods = options.find(option => option.namespace === 'methods');
		assert.equal(state.importedName, 'createState');
		assert.ok(state.members.some(member => member.name === 'user' && member.children.some(child => child.name === 'name' && child.type === 'string')));
		assert.ok(state.definitions.some(definition => definition.path.join('.') === 'user.name' && moduleSource.slice(definition.start, definition.end) === 'name'));
		const save = methods.members.find(member => member.name === 'save');
		assert.equal(save.parameterTypes.message, 'string');
		assert.ok(methods.definitions.some(definition => definition.path.join('.') === 'save' && moduleSource.slice(definition.start, definition.end) === 'save'));
	} finally {
		await fs.rm(directory, { recursive: true, force: true });
	}
});

test('resolves imported component options written with object shorthand', async () => {
	const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'udodi-project-shorthand-'));
	try {
		const modulePath = path.join(directory, 'members.js');
		const hostPath = path.join(directory, 'view.js');
		const moduleSource = 'export const methods = { save() {} };';
		const hostSource = `import { methods } from './members.js';\ncreateComponent({ methods, template: html\`<button @on="click=sa"></button>\` });`;
		await fs.writeFile(modulePath, moduleSource, 'utf8');
		const options = importedComponentOptions(hostSource, pathToFileURL(hostPath).href, hostSource.indexOf('click=sa') + 8);

		assert.equal(options.length, 1);
		assert.equal(options[0].namespace, 'methods');
		assert.ok(options[0].members.some(member => member.name === 'save' && member.kind === 'method'));
	} finally {
		await fs.rm(directory, { recursive: true, force: true });
	}
});

test('resolves default imports and named re-exports to their original declarations', async () => {
	const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'udodi-project-exports-'));
	try {
		const membersPath = path.join(directory, 'members.js');
		const barrelPath = path.join(directory, 'barrel.js');
		const indexPath = path.join(directory, 'index.js');
		const hostPath = path.join(directory, 'view.js');
		const moduleSource = `export default {
			/** @param {string} message */
			save(event, message) {},
		};
		export const createState = () => ({ user: { name: 'Ada' } });`;
		const barrelSource = `export { createState as makeState } from './members.js';`;
		const indexSource = `export * from './barrel.js';`;
		const hostSource = `import methods from './members.js';
		import { makeState as stateFactory } from './index.js';
		createComponent({ methods, state: stateFactory, template: html\`<p @text="user.name"></p>\` });`;
		await fs.writeFile(membersPath, moduleSource, 'utf8');
		await fs.writeFile(barrelPath, barrelSource, 'utf8');
		await fs.writeFile(indexPath, indexSource, 'utf8');
		const options = importedComponentOptions(hostSource, pathToFileURL(hostPath).href, hostSource.indexOf('@text'));

		const methods = options.find(option => option.namespace === 'methods');
		const state = options.find(option => option.namespace === 'state');
		assert.ok(methods?.members.some(member => member.name === 'save'));
		assert.equal(methods.uri, pathToFileURL(membersPath).href);
		assert.equal(methods.members.find(member => member.name === 'save').parameterTypes.message, 'string');
		assert.ok(state?.members.some(member => member.name === 'user' && member.children.some(child => child.name === 'name')));
		assert.equal(state.uri, pathToFileURL(membersPath).href);
		assert.ok(state.definitions.some(definition => moduleSource.slice(definition.start, definition.end) === 'name'));
	} finally {
		await fs.rm(directory, { recursive: true, force: true });
	}
});
