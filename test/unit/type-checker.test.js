const assert = require('node:assert/strict');
const test = require('node:test');
const { componentForTemplate } = require('../../language/components');
const { checkEventHandler, checkPathExpression, checkExpression } = require('../../language/type-checker');

test('checks explicit event-handler argument types after the injected event parameter', () => {
	const source = `const View = createComponent({
		methods: { /** @param {MouseEvent} event @param {string} message */ save(event, message) {} },
		template: html\`<button @on="click=save:23"></button>\`,
	});`;
	const offset = source.indexOf('save:23');
	const members = componentForTemplate(source, offset);
	const diagnostics = checkEventHandler('save:23', members, offset);
	assert.ok(diagnostics.some(item => item.code === 'argument-type-mismatch' && item.message.includes('must be string')));
	assert.ok(!diagnostics.some(item => item.code === 'argument-count'));
});

test('does not reserve an injected event parameter for @submit handlers', () => {
	const members = [{ kind: 'method', name: 'submit', type: 'function', returnType: 'unknown', params: 'message', parameterTypes: { message: 'string' } }];
	const diagnostics = checkEventHandler('submit:23', members, 0, false);
	assert.ok(diagnostics.some(item => item.code === 'argument-type-mismatch'));
	assert.ok(!diagnostics.some(item => item.code === 'argument-count'));
});

test('requires @bind and @key values to be paths and keeps bind targets writable', () => {
	const members = [{
		name: 'user', kind: 'state', type: 'object', shapeKnown: true,
		children: [{ name: 'name', kind: 'state', type: 'string', shapeKnown: false }]
	}];
	assert.deepEqual(checkPathExpression('user.name', members, 0, 'bind'), []);
	assert.ok(checkPathExpression('"name"', members, 0, 'bind').some(item => item.code === 'invalid-bind-expression'));
	assert.ok(checkPathExpression('user.name', members, 0, 'key').length === 0);
	assert.ok(checkPathExpression('user.name | upper', members, 0, 'key').some(item => item.code === 'invalid-key-expression'));
});

test('recognizes Udodi STDLIB helpers as callable expressions', () => {
	const diagnostics = checkExpression('upper:name', [{ name: 'name', kind: 'state', type: 'string' }], 0);
	assert.ok(!diagnostics.some(item => item.code === 'non-callable'));
	assert.ok(!diagnostics.some(item => item.code === 'invalid-expression'));
	const pipeline = checkExpression('name | upper', [{ name: 'name', kind: 'state', type: 'string' }], 0, 'string');
	assert.deepEqual(pipeline, []);
});
