#!/usr/bin/env node
/*
 * UP-BRICKS-Q2-001 回归用例（node 直跑，纯断言，不起浏览器）
 *
 * 覆盖上游单 §4 的三条最小修法：
 *   1) bricks/input.js  UiCode.build_options()  非数组入参（null/undefined/{}）不得抛
 *   2) bricks/input.js  UiCode.load_data()      数据源非数组时 console.warn + 降级为 []
 *   3) bricks/form.js   Form.validation()       提交异常必须构造可见错误（bricks.Error auto_open）
 *
 * 断言点说明（stub 手段）：被测函数体由 extractFunction() 从仓库真实源文件里按函数名抽取，
 * 再放进 node 的沙箱上下文里执行——即断言的就是仓库里那一份代码，不是另抄一份副本。
 * stub 清单：
 *   document.createElement('option') -> 假 option 对象；假 <select> 维护 children 数组
 *   bricks.app.i18n._(s)             -> 原样返回 s（只看是否取到文案）
 *   bricks.HttpJson.httpcall()       -> 按用例返回 null / [] / [{...}]（模拟 403 → null）
 *   bricks.Error / bricks.Running    -> 记录构造参数的假类（bricks.Error 被调用即「构造了可见错误」）
 *
 * 末行输出 RC=0（全通过）/ RC=1（有失败）。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const BRICKS_DIR = process.env.BRICKS_SRC
	? path.resolve(process.env.BRICKS_SRC)
	: path.join(__dirname, '..', 'bricks');
let total = 0;
let failed = 0;

function check(name, cond, detail) {
	total++;
	if (cond) {
		console.log('PASS  ' + name);
	} else {
		failed++;
		console.log('FAIL  ' + name + (detail === undefined ? '' : '  => ' + detail));
	}
}

function readSrc(file) {
	return fs.readFileSync(path.join(BRICKS_DIR, file), 'utf8');
}

/* 按签名（形如 'build_options(data){'）抽取函数体，含大括号；跳过字符串/注释里的括号 */
function extractFunction(src, sig) {
	const at = src.indexOf(sig);
	if (at < 0) return null;
	let i = at + sig.length - 1;
	if (src[i] !== '{') return null;
	let depth = 0;
	let out = '';
	let quote = null;
	let lineComment = false;
	let blockComment = false;
	for (; i < src.length; i++) {
		const c = src[i];
		const n = src[i + 1];
		out += c;
		if (lineComment) { if (c === '\n') lineComment = false; continue; }
		if (blockComment) { if (c === '*' && n === '/') { out += n; i++; blockComment = false; } continue; }
		if (quote) {
			if (c === '\\') { out += n; i++; continue; }
			if (c === quote) quote = null;
			continue;
		}
		if (c === '/' && n === '/') { lineComment = true; continue; }
		if (c === '/' && n === '*') { blockComment = true; continue; }
		if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
		if (c === '{') depth++;
		else if (c === '}') { depth--; if (depth === 0) return out; }
	}
	return null;
}

/* 把函数体包成具名函数（head=完整函数头，如 'async function load_data(params)'），外部依赖以参数注入 */
function buildFn(code, head, deps) {
	const names = Object.keys(deps);
	const factory = new Function(names.join(','), 'return ' + head + code + ';');
	return factory.apply(null, names.map(k => deps[k]));
}

function makeSelect() {
	const kids = [];
	return {
		kids: kids,
		firstChild: null,
		value: null,
		appendChild: function (el) { kids.push(el); this.firstChild = kids[0] || null; },
		removeChild: function (el) {
			const i = kids.indexOf(el);
			if (i >= 0) kids.splice(i, 1);
			this.firstChild = kids[0] || null;
		}
	};
}

function makeDocument() {
	return {
		createElement: function (tag) {
			return { tag: tag, value: '', innerText: '', selected: false };
		}
	};
}

function emptyish(v) {
	return v === null || v === undefined || (Array.isArray(v) && v.length === 0);
}

function makeCodeCtx() {
	return {
		dom_element: makeSelect(),
		opts: { name: 'env_id', method: 'GET', dataurl: '/stub403.dspy', valueField: 'value', textField: 'text' },
		sizable_elements: [],
		option_widgets: [],
		value: null,
		data: null,
		bind: function () {},
		set_value_from_input: function () {},
		charsize_sizing: function () {}
	};
}

/* ---------------- 1) build_options 判空 ---------------- */

const inputSrc = readSrc('input.js');
const buildOptionsCode = extractFunction(inputSrc, 'build_options(data){');
const loadDataCode = extractFunction(inputSrc, 'async load_data(params){');

check('源码存在 UiCode.build_options(data){', buildOptionsCode !== null);
check('源码存在 UiCode.load_data(params){ (async)', loadDataCode !== null);

if (buildOptionsCode) {
	check('build_options 入口含 Array.isArray 判空（修复已落到真实源码）',
		buildOptionsCode.indexOf('Array.isArray(data)') >= 0, buildOptionsCode.slice(0, 160));

	const fakeDocument = makeDocument();
	const fakeBricks = { app: { i18n: { _: function (s) { return s; } } } };
	const build_options = buildFn(buildOptionsCode, 'function build_options(data)', { document: fakeDocument, bricks: fakeBricks });

	[['null', null], ['undefined', undefined], ['{} 对象', {}]].forEach(function (pair) {
		const label = pair[0];
		const input = pair[1];
		const ctx = makeCodeCtx();
		let threw = null;
		try { build_options.call(ctx, input); } catch (e) { threw = e; }
		check('build_options(' + label + ') 不抛异常', threw === null, threw && threw.message);
		check('build_options(' + label + ') this.data 为空', emptyish(ctx.data), JSON.stringify(ctx.data));
		check('build_options(' + label + ') 选项表为空（option_widgets 与 DOM option 均为 0）',
			Object.keys(ctx.option_widgets).length === 0 && ctx.dom_element.kids.length === 0,
			'option_widgets=' + Object.keys(ctx.option_widgets).length + ' options=' + ctx.dom_element.kids.length);
	});

	// 正例：正常数组仍按原逻辑建选项（判空不得把正常路径改坏）
	const ctxOk = makeCodeCtx();
	build_options.call(ctxOk, [{ value: 'start', text: '启动' }, { value: 'stop', text: '停止' }]);
	check('正例 build_options(正常数组) 仍建 2 个选项且默认选首项',
		ctxOk.dom_element.kids.length === 2 && ctxOk.value === 'start' &&
		!!ctxOk.option_widgets['start'] && ctxOk.dom_element.kids[0].innerText === '启动',
		'options=' + ctxOk.dom_element.kids.length + ' value=' + ctxOk.value);
}

/* ---------------- 2) load_data 非数组兜底 ---------------- */

if (loadDataCode) {
	check('load_data 含非数组兜底 console.warn + 置 []',
		loadDataCode.indexOf('[bricks] UiCode data source invalid for') >= 0 &&
		loadDataCode.indexOf('Array.isArray(d)') >= 0, loadDataCode.slice(0, 240));

	function runLoadData(payload) {
		const warns = [];
		const built = [];
		const fakeBricks = {
			HttpJson: function () { this.httpcall = function () { return Promise.resolve(payload); }; },
			app: { i18n: { _: function (s) { return s; } } }
		};
		const ctx = makeCodeCtx();
		ctx.build_options = function (d) { built.push(d); };
		const load_data = buildFn(loadDataCode, 'async function load_data(params)', { bricks: fakeBricks, console: {
			warn: function () { warns.push(Array.prototype.slice.call(arguments).join(' ')); },
			log: function () {}
		} });
		return load_data.call(ctx, {}).then(function () {
			return { ctx: ctx, warns: warns, built: built };
		});
	}

	const tasks = [
		runLoadData(null).then(function (r) {
			check('load_data(403→null) 不抛且 this.data 降级为 []',
				Array.isArray(r.ctx.data) && r.ctx.data.length === 0, JSON.stringify(r.ctx.data));
			check('load_data(403→null) 打出一条 console.warn（含字段名与 dataurl）',
				r.warns.length === 1 && r.warns[0].indexOf('env_id') >= 0 && r.warns[0].indexOf('/stub403.dspy') >= 0,
				JSON.stringify(r.warns));
			check('load_data(403→null) 传给 build_options 的是空数组',
				r.built.length === 1 && Array.isArray(r.built[0]) && r.built[0].length === 0, JSON.stringify(r.built));
		}),
		runLoadData([]).then(function (r) {
			check('正例 load_data(返回 []) 不打 warn、this.data 为 []',
				r.warns.length === 0 && Array.isArray(r.ctx.data) && r.ctx.data.length === 0,
				JSON.stringify(r.warns));
		}),
		runLoadData([{ value: 'start', text: '启动' }]).then(function (r) {
			check('正例 load_data(返回 1 项数组) 原样透传',
				r.warns.length === 0 && r.ctx.data.length === 1 && r.ctx.data[0].value === 'start',
				JSON.stringify(r.ctx.data));
		})
	];

	Promise.all(tasks).then(runFormChecks);
} else {
	runFormChecks();
}

/* ---------------- 3) form.validation catch 可见化 ---------------- */

function runFormChecks() {
	const formSrc = readSrc('form.js');
	const validationCode = extractFunction(formSrc, 'async validation(){');
	check('源码存在 Form.validation(){ (async)', validationCode !== null);

	if (!validationCode) return finish();
	check('validation catch 内含 bricks.Error auto_open（修复已落到真实源码）',
		validationCode.indexOf('auto_open:true') >= 0 && validationCode.indexOf('bricks.Error') >= 0,
		validationCode.slice(-320));

	function makeFormCtx(getFormData) {
		const errors = [];
		const dispatched = [];
		const fakeBricks = {
			Error: function (opts) { errors.push(opts); },
			Running: function () { this.dismiss = function () {}; },
			HttpResponse: function () { this.httpcall = function () { return Promise.resolve({}); }; },
			app: { i18n: { _: function (s) { return s; } } }
		};
		const validation = buildFn(validationCode, 'async function validation()', {
			bricks: fakeBricks,
			console: { log: function () {}, warn: function () {} }
		});
		const ctx = {
			validate_rules: function () { return true; },
			get_formdata: getFormData,
			dispatch: function (name) { dispatched.push(name); },
			submit_url: null,
			method: 'POST',
			data: null
		};
		return { ctx: ctx, errors: errors, dispatched: dispatched, validation: validation };
	}

	const boom = makeFormCtx(function () { throw new Error('getValue exploded'); });
	boom.validation.call(boom.ctx).then(function () {
		check('提交路径抛异常后 bricks.Error 被构造（可见错误，非静默）',
			boom.errors.length >= 1, 'errors=' + boom.errors.length);
		check('可见错误带 auto_open:true 且 message 含失败原因',
			boom.errors.length >= 1 && boom.errors[0].auto_open === true &&
			String(boom.errors[0].message).indexOf('submit failed') >= 0 &&
			String(boom.errors[0].message).indexOf('getValue exploded') >= 0,
			JSON.stringify(boom.errors[0]));

		// 反例：正常提交路径不得凭空造错误（修复不得把成功路径变成报错）
		const ok = makeFormCtx(function () { return { env_id: 'prod' }; });
		return ok.validation.call(ok.ctx).then(function () {
			check('反例 正常提交路径不构造 bricks.Error（未把成功路径变报错）',
				ok.errors.length === 0, 'errors=' + ok.errors.length);
			check('反例 正常提交路径仍派发 submit 事件',
				ok.dispatched.indexOf('submit') >= 0, JSON.stringify(ok.dispatched));
			finish();
		});
	}).catch(function (e) {
		check('validation 用例自身执行未抛异常', false, e && e.stack);
		finish();
	});
}

function finish() {
	console.log('----');
	console.log('CASES=' + total + ' PASS=' + (total - failed) + ' FAIL=' + failed);
	console.log('RC=' + (failed === 0 ? 0 : 1));
	process.exitCode = failed === 0 ? 0 : 1;
}