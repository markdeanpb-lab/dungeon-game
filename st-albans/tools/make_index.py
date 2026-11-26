#!/usr/bin/env python3
"""Wrap app.html (artifact body) into a standalone index.html with a full document skeleton."""
import os
root = os.path.join(os.path.dirname(__file__), '..')
body = open(os.path.join(root, 'app.html'), encoding='utf-8').read()
head_end = body.index('<canvas')
html = ('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
        + body[:head_end] + '</head>\n<body>\n' + body[head_end:] + '</body>\n</html>\n')
open(os.path.join(root, 'index.html'), 'w', encoding='utf-8').write(html)
print('wrote index.html')
