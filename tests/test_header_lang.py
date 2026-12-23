# -*- coding:utf-8 -*-
"""BUG-FOMS-479 / CR016-8：bricks/bricks/header.tmpl 的 `<html lang>` 随 html_lang 输出。

覆盖：
  1. html_lang='zh' → `<html lang="zh">`
  2. html_lang='en' → `<html lang="en">`
  3. 未注入 html_lang（旧调用方 / 未升级 ahserver）→ 默认 `<html lang="zh">`
"""

import os

from jinja2 import Environment, FileSystemLoader

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BRICKS_DIR = os.path.join(ROOT, 'bricks')


def _render(ns):
	env = Environment(loader=FileSystemLoader(BRICKS_DIR))
	tmpl = env.get_template('header.tmpl')
	g = {
		'entire_url': lambda u: 'http://test' + u,
		'cssfiles': lambda: [],
		'jsfiles': lambda: [],
	}
	g.update(ns)
	return tmpl.render(**g)


def test_header_lang_zh():
	out = _render({'html_lang': 'zh'})
	assert '<html lang="zh">' in out
	assert '<html lang="en">' not in out


def test_header_lang_en():
	out = _render({'html_lang': 'en'})
	assert '<html lang="en">' in out
	assert '<html lang="zh">' not in out


def test_header_lang_defaults_to_zh_when_missing():
	out = _render({})
	assert '<html lang="zh">' in out
