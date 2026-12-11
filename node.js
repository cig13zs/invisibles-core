'use strict';
// Node entry: the detection engine plus the file-level checker.
const core = require('./index.js');
const { checkText, failed } = require('./lib/check.js');
const { modeFor } = require('./lib/files.js');

module.exports = Object.assign({}, core, { checkText, failed, modeFor });
